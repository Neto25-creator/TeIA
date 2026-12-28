"""Testes de integração do pipeline de análise e Worker asyncio com MockAiProvider."""

from datetime import UTC, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from app.ai.provider import AiQuotaExhaustedError, AiRateLimitError
from app.ai.schemas import CandidateNoteInput, NoteAnalysisOutput, NotePromptInput, RelationSuggestion
from app.config import Settings
from app.db.models import (
    Connection,
    ConnectionType,
    JobStatus,
    Note,
    NoteStatus,
    ProcessingJob,
    utc_now,
)
from app.worker.event_bus import EventBus
from app.worker.processor import BackgroundWorker
from tests.mocks import MockAiProvider


@pytest.mark.asyncio
async def test_full_note_lifecycle_contradiction_rejection_and_cached_reprocess(
    client: TestClient,
    db_session: Session,
    session_factory: sessionmaker[Session],
) -> None:
    def fake_embed(text: str, _task_type: str) -> list[float]:
        # Vetores próximos (~0.85 cosine) mas abaixo de 0.94 (não duplicata)
        if "nunca" in text.lower():
            return [0.95, 0.31, 0.0, 0.0]
        return [0.65, 0.76, 0.0, 0.0]

    def fake_analyze(
        note: NotePromptInput,
        candidates: list[CandidateNoteInput],
    ) -> NoteAnalysisOutput:
        relacoes: list[RelationSuggestion] = []
        if candidates:
            relacoes.append(
                RelationSuggestion(
                    nota_alvo_id=candidates[0].id,
                    tipo="contradicao",
                    confianca=0.91,
                    justificativa=(
                        "A nota antiga proíbe usar ORM em serviços críticos; "
                        "a nota nova recomenda adotar ORM como padrão."
                    ),
                )
            )
        return NoteAnalysisOutput(
            titulo_sugerido="Decisão sobre ORM",
            resumo="Registro sobre uso de ORM no backend.",
            conceitos=["ORM", "SQLAlchemy", "Postgres"],
            tema_principal="Arquitetura & Dados",
            relacoes=relacoes,
        )

    mock_ai = MockAiProvider(embed_fn=fake_embed, analyze_fn=fake_analyze)
    bus = EventBus()
    settings = Settings(app_env="test", enable_worker=False)
    worker = BackgroundWorker(
        session_factory=session_factory,
        ai_provider=mock_ai,
        event_bus=bus,
        settings=settings,
    )

    async with bus.subscribe() as sse_queue:
        # 1) Cria Nota A e processa via worker
        resp_a = client.post(
            "/api/notes",
            json={
                "content": "Nunca devemos usar ORM em serviços críticos por causa do risco de consultas lentas."
            },
        )
        assert resp_a.status_code == 201
        note_a_id = resp_a.json()["id"]

        assert await worker.process_next_job() is True

        # 2) Cria Nota B contradizendo Nota A e processa via worker
        resp_b = client.post(
            "/api/notes",
            json={
                "title": "Adotar ORM como padrão",
                "content": "Decidimos adotar SQLAlchemy ORM como padrão nos serviços principais para manter portabilidade.",
            },
        )
        assert resp_b.status_code == 201
        note_b_id = resp_b.json()["id"]

        assert await worker.process_next_job() is True
        assert mock_ai.embed_calls == 2
        assert mock_ai.analyze_calls == 2

        # Confirma eventos SSE emitidos
        events = []
        while not sse_queue.empty():
            events.append(sse_queue.get_nowait())
        processed_events = [e for e in events if e.event == "note.processed"]
        assert len(processed_events) == 2
        assert processed_events[-1].data["contradictions_created"] == 1

    # Confirma Nota A recebeu título sugerido, conceitos normalizados e status ready
    detail_a = client.get(f"/api/notes/{note_a_id}").json()
    assert detail_a["status"] == "ready"
    assert detail_a["title"] == "Decisão sobre ORM"
    assert detail_a["concepts"] == ["orm", "sqlalchemy", "postgresql"]

    # Confirma Nota B preservou título manual escolhido pelo usuário e tem contradição ativa
    detail_b = client.get(f"/api/notes/{note_b_id}").json()
    assert detail_b["title"] == "Adotar ORM como padrão"
    assert detail_b["open_contradictions_count"] == 1
    conn_id = detail_b["connections"][0]["id"]
    assert detail_b["connections"][0]["type"] == ConnectionType.CONTRADICTION.value

    # 3) Usuário remove a ligação -> grava em rejected_pairs (F10)
    assert client.delete(f"/api/connections/{conn_id}").status_code == 204

    # 4) Reprocessa Nota B -> deve reaproveitar embedding em cache e NÃO recriar par rejeitado
    assert client.post(f"/api/notes/{note_b_id}/reprocess").status_code == 200
    assert await worker.process_next_job() is True

    # Embedding em cache reaproveitado: embed_calls continua 2!
    assert mock_ai.embed_calls == 2
    assert mock_ai.analyze_calls == 3
    assert mock_ai.last_candidates_seen == []

    db_session.expire_all()
    remaining_conns = db_session.scalars(select(Connection)).all()
    assert remaining_conns == []


@pytest.mark.asyncio
async def test_worker_retries_429_with_exponential_backoff_without_data_loss(
    client: TestClient,
    session_factory: sessionmaker[Session],
) -> None:
    mock_ai = MockAiProvider(
        embed_errors=[
            AiRateLimitError("429 Too Many Requests (tentativa 1)"),
            AiRateLimitError("429 Too Many Requests (tentativa 2)"),
        ]
    )
    bus = EventBus()
    settings = Settings(app_env="test", worker_max_attempts=3, enable_worker=False)
    worker = BackgroundWorker(
        session_factory=session_factory,
        ai_provider=mock_ai,
        event_bus=bus,
        settings=settings,
        backoff_schedule=(5, 15, 45),
    )

    note_id = client.post(
        "/api/notes",
        json={"content": "Nota importante que não pode ser perdida mesmo com erro 429 da API."},
    ).json()["id"]

    async with bus.subscribe() as sse_queue:
        # Tentativa 1 -> 429 -> backoff 5s
        assert await worker.process_next_job() is True
        with session_factory() as check_db:
            job = check_db.scalar(select(ProcessingJob).where(ProcessingJob.note_id == note_id))
            note = check_db.get(Note, note_id)
            assert job is not None and note is not None
            assert job.status == JobStatus.PENDING.value
            assert job.attempts == 1
            assert note.status == NoteStatus.PENDING.value
            next_run = (
                job.next_run_at.replace(tzinfo=UTC)
                if job.next_run_at.tzinfo is None
                else job.next_run_at
            )
            assert next_run > utc_now()

            # Job ainda não está vencido -> worker não deve pegá-lo antes da hora
            assert await worker.process_next_job() is False

            # Simula passagem do tempo de backoff
            job.next_run_at = utc_now() - timedelta(seconds=1)
            check_db.commit()

        # Tentativa 2 -> 429 -> backoff 15s
        assert await worker.process_next_job() is True
        with session_factory() as check_db:
            job = check_db.scalar(select(ProcessingJob).where(ProcessingJob.note_id == note_id))
            assert job is not None
            assert job.status == JobStatus.PENDING.value
            assert job.attempts == 2
            job.next_run_at = utc_now() - timedelta(seconds=1)
            check_db.commit()

        # Tentativa 3 -> sucesso!
        assert await worker.process_next_job() is True
        with session_factory() as check_db:
            job = check_db.scalar(select(ProcessingJob).where(ProcessingJob.note_id == note_id))
            note = check_db.get(Note, note_id)
            assert job is not None and note is not None
            assert job.status == JobStatus.DONE.value
            assert note.status == NoteStatus.READY.value

        event_names = []
        while not sse_queue.empty():
            event_names.append(sse_queue.get_nowait().event)
        assert event_names.count("note.retrying") == 2
        assert "note.processed" in event_names


@pytest.mark.asyncio
async def test_worker_pauses_gracefully_on_daily_quota_and_recovers_running_jobs(
    client: TestClient,
    session_factory: sessionmaker[Session],
) -> None:
    mock_ai = MockAiProvider(embed_errors=[AiQuotaExhaustedError("Cota diária esgotada")])
    bus = EventBus()
    settings = Settings(app_env="test", enable_worker=False)
    worker = BackgroundWorker(
        session_factory=session_factory,
        ai_provider=mock_ai,
        event_bus=bus,
        settings=settings,
        quota_pause_seconds=300,
    )

    note_id = client.post(
        "/api/notes",
        json={"content": "Nota salva durante pausa de cota diária para validar resiliência."},
    ).json()["id"]

    # 1) Pausa graciosa em cota diária
    assert await worker.process_next_job() is True
    with session_factory() as check_db:
        job = check_db.scalar(select(ProcessingJob).where(ProcessingJob.note_id == note_id))
        note = check_db.get(Note, note_id)
        assert job is not None and note is not None
        assert job.status == JobStatus.PENDING.value
        assert job.attempts == 0
        assert note.status == NoteStatus.PENDING.value

        # 2) Simula servidor interrompido com job preso em 'running'
        job.status = JobStatus.RUNNING.value
        note.status = NoteStatus.PROCESSING.value
        check_db.commit()

    recovered = worker.recover_interrupted_jobs()
    assert recovered == 1

    with session_factory() as check_db:
        job = check_db.scalar(select(ProcessingJob).where(ProcessingJob.note_id == note_id))
        note = check_db.get(Note, note_id)
        assert job is not None and note is not None
        assert job.status == JobStatus.PENDING.value
        assert note.status == NoteStatus.PENDING.value
