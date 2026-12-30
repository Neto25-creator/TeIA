"""Testes da configuração multi-serviço na Vercel e execução serverless do backend."""

from __future__ import annotations

import json
from collections.abc import Generator
from pathlib import Path

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session, sessionmaker

from app.ai.provider import AiProvider
from app.ai.schemas import (
    CandidateNoteInput,
    ConflictAdviceOutput,
    ConflictOptionInput,
    NoteAnalysisOutput,
    NotePromptInput,
    ProjectContextNoteInput,
    RagAnswerOutput,
    RagConflictContext,
    RagContextNote,
)
from app.config import Settings
from app.db.database import get_db
from app.main import create_app


class _StubVercelAiProvider(AiProvider):
    async def embed_text(
        self,
        text: str,
        *,
        task_type: str = "RETRIEVAL_DOCUMENT",
        api_key_override: str | None = None,
        provider_override: str | None = None,
    ) -> list[float]:
        return [0.5, 0.5, 0.5, 0.5]

    async def analyze_note(
        self,
        note: NotePromptInput,
        candidates: list[CandidateNoteInput],
        *,
        api_key_override: str | None = None,
        provider_override: str | None = None,
    ) -> NoteAnalysisOutput:
        return NoteAnalysisOutput(
            titulo_sugerido=note.title or "Nota processada na Vercel",
            resumo="Resumo gerado imediatamente no modo serverless.",
            conceitos=["vercel", "serverless"],
            tema_principal="Infraestrutura",
            relacoes=[],
        )

    async def answer_query(
        self,
        question: str,
        context_notes: list[RagContextNote],
        conflicts: list[RagConflictContext],
        *,
        api_key_override: str | None = None,
        provider_override: str | None = None,
    ) -> RagAnswerOutput:
        return RagAnswerOutput(
            resposta="Sem contexto suficiente.",
            notas_citadas=[],
            alertas_de_conflito=[],
        )

    async def advise_conflict(
        self,
        option_a: ConflictOptionInput,
        option_b: ConflictOptionInput,
        conflict_justification: str,
        project_notes: list[ProjectContextNoteInput],
        *,
        api_key_override: str | None = None,
        provider_override: str | None = None,
    ) -> ConflictAdviceOutput:
        return ConflictAdviceOutput(
            opcao_recomendada="A",
            justificativa="Opção A é mais coerente.",
            pontos_de_atencao="",
            notas_de_apoio=[],
        )


def test_root_vercel_json_valid_multi_service_layout() -> None:
    repo_root = Path(__file__).resolve().parents[2]
    vercel_file = repo_root / "vercel.json"
    assert vercel_file.exists(), "vercel.json deve existir na raiz do repositório"

    data = json.loads(vercel_file.read_text(encoding="utf-8"))
    services = data.get("services", {})
    assert "trama-api" in services
    assert "frontend" in services
    assert services["trama-api"]["root"] == "backend"
    assert services["trama-api"]["framework"] == "fastapi"
    assert services["trama-api"]["entrypoint"] == "app.main:app"
    assert services["frontend"]["root"] == "frontend"
    assert services["frontend"]["framework"] == "vite"
    assert services["frontend"]["rewrites"] == [{"source": "/(.*)", "destination": "/index.html"}]

    # Em services mode, chaves de build não podem ficar no topo
    for forbidden_top_key in (
        "functions",
        "installCommand",
        "buildCommand",
        "devCommand",
        "ignoreCommand",
        "outputDirectory",
        "framework",
    ):
        assert forbidden_top_key not in data

    rewrites = data.get("rewrites", [])
    assert len(rewrites) == 2
    assert rewrites[0] == {"source": "/api/(.*)", "destination": {"service": "trama-api"}}
    assert rewrites[1] == {"source": "/(.*)", "destination": {"service": "frontend"}}


def test_vercel_settings_detects_env_and_cors_origins() -> None:
    s = Settings(
        app_env="production",
        frontend_url="https://trama.example.com",
        vercel="1",
        vercel_url="trama-git-main.vercel.app",
        vercel_project_production_url="trama.vercel.app",
    )
    assert s.is_vercel is True
    assert "https://trama.example.com" in s.cors_origins
    assert "https://trama-git-main.vercel.app" in s.cors_origins
    assert "https://trama.vercel.app" in s.cors_origins


def test_vercel_serverless_processes_note_immediately_without_worker_loop(
    db_session: Session,
    session_factory: sessionmaker[Session],
) -> None:
    vercel_settings = Settings(
        app_env="production",
        database_url="sqlite:///:memory:",
        auto_seed_demo=False,
        enable_worker=True,
        vercel="1",
        rate_limit_enabled=False,
        require_auth_outside_demo=False,
    )
    app = create_app(
        settings=vercel_settings,
        bootstrap_db=False,
        ai_provider=_StubVercelAiProvider(),
        session_factory=session_factory,
    )

    def _override_get_db() -> Generator[Session, None, None]:
        yield db_session

    app.dependency_overrides[get_db] = _override_get_db

    with TestClient(app) as test_client:
        # Lifespan não deve iniciar o loop infinito em ambiente Vercel serverless
        assert app.state.worker._task is None

        resp = test_client.post(
            "/api/notes",
            json={
                "source_type": "text",
                "title": "Deploy na Vercel",
                "content": "Validando o processamento imediato de notas em ambiente serverless da Vercel.",
            },
        )
        assert resp.status_code == 201
        body = resp.json()
        assert body["status"] == "ready"
        assert body["primary_theme"] == "Infraestrutura"
        assert body["summary"] == "Resumo gerado imediatamente no modo serverless."

    app.dependency_overrides.clear()
