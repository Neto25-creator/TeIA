"""Worker assíncrono que consome processing_jobs com cadência, backoff e recuperação."""

from __future__ import annotations

import asyncio
import contextlib
import logging
from datetime import timedelta

from sqlalchemy import select, update
from sqlalchemy.orm import Session, sessionmaker

from app.ai.provider import (
    AiConfigurationError,
    AiProvider,
    AiProviderError,
    AiQuotaExhaustedError,
    AiRateLimitError,
)
from app.config import Settings
from app.db.models import JobStatus, Note, NoteStatus, ProcessingJob, utc_now
from app.db.seed_demo import cleanup_stale_demo_notes
from app.services.analysis_service import process_note_pipeline
from app.worker.event_bus import EventBus

logger = logging.getLogger(__name__)

DEFAULT_BACKOFF_SCHEDULE: tuple[int, ...] = (5, 15, 45)


class BackgroundWorker:
    """Consome a tabela processing_jobs em segundo plano no lifespan do FastAPI."""

    def __init__(
        self,
        *,
        session_factory: sessionmaker[Session],
        ai_provider: AiProvider,
        event_bus: EventBus,
        settings: Settings,
        backoff_schedule: tuple[int, ...] = DEFAULT_BACKOFF_SCHEDULE,
        quota_pause_seconds: int = 300,
    ) -> None:
        self.session_factory = session_factory
        self.ai_provider = ai_provider
        self.event_bus = event_bus
        self.settings = settings
        self.backoff_schedule = backoff_schedule
        self.quota_pause_seconds = quota_pause_seconds

        self._stop_event = asyncio.Event()
        self._wakeup_event = asyncio.Event()
        self._task: asyncio.Task[None] | None = None
        # Chaves BYOK efêmeras apenas em memória (nunca persistidas no banco nem escritas em logs)
        self._ephemeral_api_keys: dict[str, str] = {}
        self._ephemeral_providers: dict[str, str] = {}

    def set_ephemeral_api_key(
        self,
        note_id: str,
        api_key: str | None,
        provider: str | None = None,
    ) -> None:
        """Associa temporariamente (provedor, chave BYOK) em RAM para o processamento de uma nota."""
        clean = (api_key or "").strip()
        clean_provider = (provider or "").strip().lower() or None
        if clean:
            self._ephemeral_api_keys[note_id] = clean
            if clean_provider:
                self._ephemeral_providers[note_id] = clean_provider
            else:
                self._ephemeral_providers.pop(note_id, None)

    def notify(self) -> None:
        """Acorda o worker imediatamente quando um novo job entra na fila."""
        self._wakeup_event.set()

    def recover_interrupted_jobs(self) -> int:
        """Retoma jobs que ficaram em 'running' caso o servidor tenha reiniciado."""
        now = utc_now()
        with self.session_factory() as db:
            result = db.execute(
                update(ProcessingJob)
                .where(ProcessingJob.status == JobStatus.RUNNING.value)
                .values(status=JobStatus.PENDING.value, next_run_at=now, updated_at=now)
            )
            db.execute(
                update(Note)
                .where(Note.status == NoteStatus.PROCESSING.value)
                .values(status=NoteStatus.PENDING.value, updated_at=now)
            )
            db.commit()
            return int(result.rowcount or 0)

    def _claim_next_job(self, note_id: str | None = None) -> tuple[str, str] | None:
        """Seleciona o próximo job elegível (pending e next_run_at <= agora) de forma segura."""
        now = utc_now()
        with self.session_factory() as db:
            stmt = select(ProcessingJob).where(
                ProcessingJob.status == JobStatus.PENDING.value,
                ProcessingJob.next_run_at <= now,
            )
            if note_id is not None:
                stmt = stmt.where(ProcessingJob.note_id == note_id)
            job = db.scalar(
                stmt.order_by(ProcessingJob.next_run_at.asc(), ProcessingJob.created_at.asc()).limit(1)
            )
            if job is None:
                return None

            note = db.get(Note, job.note_id)
            if note is None:
                job.status = JobStatus.DONE.value
                job.updated_at = now
                db.commit()
                return None

            job.status = JobStatus.RUNNING.value
            job.updated_at = now
            note.status = NoteStatus.PROCESSING.value
            note.updated_at = now
            db.commit()
            return job.id, note.id

    async def process_note_immediately(self, note_id: str) -> bool:
        """Processa imediatamente o job pendente de uma nota (usado em execução serverless na Vercel)."""
        return await self.process_next_job(note_id=note_id)

    async def process_next_job(self, note_id: str | None = None) -> bool:
        """Processa 1 job pendente se existir. Retorna True se algum job foi processado."""
        claimed = self._claim_next_job(note_id=note_id)
        if claimed is None:
            return False

        job_id, note_id = claimed
        self.event_bus.publish("note.processing", {"note_id": note_id})
        api_key_override = self._ephemeral_api_keys.get(note_id)
        provider_override = self._ephemeral_providers.get(note_id)

        try:
            with self.session_factory() as db:
                result = await process_note_pipeline(
                    db,
                    note_id,
                    ai_provider=self.ai_provider,
                    settings=self.settings,
                    api_key_override=api_key_override,
                    provider_override=provider_override,
                )
                job = db.get(ProcessingJob, job_id)
                if job is not None:
                    job.status = JobStatus.DONE.value
                    job.last_error = None
                    job.updated_at = utc_now()
                    db.commit()

            self._ephemeral_api_keys.pop(note_id, None)
            self._ephemeral_providers.pop(note_id, None)
            self.event_bus.publish(
                "note.processed",
                {
                    "note_id": result.note_id,
                    "status": result.status.value,
                    "connections_created": result.connections_created,
                    "contradictions_created": result.contradictions_created,
                    "duplicate_note_ids": result.duplicate_note_ids,
                },
            )
            return True

        except AiRateLimitError as exc:
            self._handle_retryable_failure(job_id, note_id, str(exc))
            return True

        except AiQuotaExhaustedError as exc:
            self._handle_quota_pause(job_id, note_id, str(exc))
            return True

        except (AiConfigurationError, AiProviderError, Exception) as exc:
            self._ephemeral_api_keys.pop(note_id, None)
            self._ephemeral_providers.pop(note_id, None)
            logger.warning("Falha ao processar nota %s: %s", note_id, type(exc).__name__)
            self._handle_terminal_failure(job_id, note_id, str(exc))
            return True

    def _handle_retryable_failure(self, job_id: str, note_id: str, error_msg: str) -> None:
        """Agenda nova tentativa com backoff exponencial (5s -> 15s -> 45s) sem perder a nota."""
        now = utc_now()
        with self.session_factory() as db:
            job = db.get(ProcessingJob, job_id)
            note = db.get(Note, note_id)
            if job is None:
                return

            job.attempts += 1
            job.last_error = error_msg
            job.updated_at = now

            if job.attempts < self.settings.worker_max_attempts:
                schedule_idx = min(job.attempts - 1, len(self.backoff_schedule) - 1)
                delay_seconds = self.backoff_schedule[schedule_idx]
                job.status = JobStatus.PENDING.value
                job.next_run_at = now + timedelta(seconds=delay_seconds)
                if note is not None:
                    note.status = NoteStatus.PENDING.value
                    note.error_message = (
                        f"Limite temporário da IA. Nova tentativa automática em {delay_seconds}s "
                        f"({job.attempts}/{self.settings.worker_max_attempts})."
                    )
                    note.updated_at = now
                db.commit()
                self.event_bus.publish(
                    "note.retrying",
                    {
                        "note_id": note_id,
                        "attempts": job.attempts,
                        "retry_in_seconds": delay_seconds,
                    },
                )
            else:
                job.status = JobStatus.FAILED.value
                if note is not None:
                    note.status = NoteStatus.FAILED.value
                    note.error_message = error_msg
                    note.updated_at = now
                db.commit()
                self.event_bus.publish(
                    "note.failed",
                    {"note_id": note_id, "error": error_msg},
                )

    def _handle_quota_pause(self, job_id: str, note_id: str, error_msg: str) -> None:
        """Pausa graciosamente a fila quando a cota diária esgotar mantendo a nota salva."""
        now = utc_now()
        with self.session_factory() as db:
            job = db.get(ProcessingJob, job_id)
            note = db.get(Note, note_id)
            if job is not None:
                job.status = JobStatus.PENDING.value
                job.next_run_at = now + timedelta(seconds=self.quota_pause_seconds)
                job.last_error = error_msg
                job.updated_at = now
            if note is not None:
                note.status = NoteStatus.PENDING.value
                note.error_message = (
                    "Cota gratuita diária da IA pausada temporariamente. "
                    "Sua nota está salva e será retomada automaticamente."
                )
                note.updated_at = now
            db.commit()

        self.event_bus.publish(
            "worker.paused",
            {
                "note_id": note_id,
                "reason": error_msg,
                "resume_in_seconds": self.quota_pause_seconds,
            },
        )

    def _handle_terminal_failure(self, job_id: str, note_id: str, error_msg: str) -> None:
        now = utc_now()
        with self.session_factory() as db:
            job = db.get(ProcessingJob, job_id)
            note = db.get(Note, note_id)
            if job is not None:
                job.attempts += 1
                job.status = JobStatus.FAILED.value
                job.last_error = error_msg
                job.updated_at = now
            if note is not None:
                note.status = NoteStatus.FAILED.value
                note.error_message = error_msg
                note.updated_at = now
            db.commit()

        self.event_bus.publish(
            "note.failed",
            {"note_id": note_id, "error": error_msg},
        )

    async def _run_loop(self) -> None:
        while not self._stop_event.is_set():
            try:
                processed = await self.process_next_job()
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.exception("Erro inesperado no loop do worker: %s", type(exc).__name__)
                processed = False

            wait_seconds = (
                self.settings.worker_min_call_interval_seconds
                if processed
                else self.settings.worker_poll_interval_seconds
            )
            self._wakeup_event.clear()

            wait_task = asyncio.create_task(self._wakeup_event.wait())
            stop_task = asyncio.create_task(self._stop_event.wait())
            try:
                await asyncio.wait(
                    {wait_task, stop_task},
                    timeout=wait_seconds,
                    return_when=asyncio.FIRST_COMPLETED,
                )
            finally:
                for pending in (wait_task, stop_task):
                    if not pending.done():
                        pending.cancel()
                        with contextlib.suppress(asyncio.CancelledError):
                            await pending

    def start(self) -> None:
        if self._task is not None and not self._task.done():
            return
        self.recover_interrupted_jobs()
        if self.settings.demo_cleanup_enabled:
            with self.session_factory() as db:
                cleanup_stale_demo_notes(db, max_age_hours=self.settings.demo_note_ttl_hours)
        self._stop_event.clear()
        self._task = asyncio.create_task(self._run_loop(), name="trama-worker")

    async def stop(self) -> None:
        self._stop_event.set()
        self._wakeup_event.set()
        if self._task is not None:
            self._task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._task
            self._task = None
