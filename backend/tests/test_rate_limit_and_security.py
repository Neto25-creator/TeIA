"""Testes de Rate Limit por IP, BYOK efêmero e auto-manutenção 24h do Demo (Plano 06)."""

from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from app.config import Settings
from app.db.database import get_db
from app.db.models import Note, NoteStatus, SourceType, utc_now
from app.db.seed_demo import cleanup_stale_demo_notes, seed_demo_data
from app.main import create_app
from tests.mocks import MockAiProvider


def test_rate_limit_blocks_server_key_excess_and_allows_byok(
    db_session: Session,
    session_factory: sessionmaker[Session],
) -> None:
    mock_ai = MockAiProvider()
    app = create_app(
        settings=Settings(
            app_env="production",
            auto_seed_demo=False,
            enable_worker=False,
            rate_limit_enabled=True,
            require_auth_outside_demo=False,
        ),
        bootstrap_db=False,
        ai_provider=mock_ai,
        session_factory=session_factory,
        start_worker=False,
    )
    app.dependency_overrides[get_db] = lambda: db_session

    with TestClient(app) as test_client:
        # Limite de notas sem BYOK: máx. 2/min -> 3ª retorna 429 com Retry-After e dica BYOK
        r1 = test_client.post(
            "/api/notes",
            json={"content": "Primeira nota com texto suficiente para passar no filtro mínimo."},
        )
        r2 = test_client.post(
            "/api/notes",
            json={"content": "Segunda nota com texto suficiente para passar no filtro mínimo."},
        )
        r3 = test_client.post(
            "/api/notes",
            json={"content": "Terceira nota dentro do mesmo minuto sem chave própria."},
        )
        assert r1.status_code == 201
        assert r2.status_code == 201
        assert r3.status_code == 429
        assert "Retry-After" in r3.headers
        assert "BYOK" in r3.json()["detail"]

        # Com BYOK (X-Gemini-Api-Key), a criação funciona (limite 20/min anti-flood)
        r_byok = test_client.post(
            "/api/notes",
            json={"content": "Nota enviada com chave própria BYOK sem trava diária do servidor."},
            headers={"X-Gemini-Api-Key": "byok-key-123"},
        )
        assert r_byok.status_code == 201

        # Reset do demo: máx. 2 por hora -> 3ª retorna 429
        assert test_client.post("/api/demo/reset").status_code == 200
        assert test_client.post("/api/demo/reset").status_code == 200
        reset_3 = test_client.post("/api/demo/reset")
        assert reset_3.status_code == 429


def test_rate_limit_on_query_route_and_byok_bypass(
    db_session: Session,
    session_factory: sessionmaker[Session],
) -> None:
    mock_ai = MockAiProvider(embed_fn=lambda _t, _k: [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, -1.0])
    app = create_app(
        settings=Settings(
            app_env="production",
            auto_seed_demo=False,
            enable_worker=False,
            rate_limit_enabled=True,
            require_auth_outside_demo=False,
        ),
        bootstrap_db=False,
        ai_provider=mock_ai,
        session_factory=session_factory,
        start_worker=False,
    )
    app.dependency_overrides[get_db] = lambda: db_session

    with TestClient(app) as test_client:
        # 10 consultas diárias permitidas sem BYOK
        for _ in range(10):
            resp = test_client.post("/api/query", json={"question": "O que anotei sobre ORM?"})
            assert resp.status_code == 200

        # 11ª consulta sem BYOK retorna 429
        blocked = test_client.post("/api/query", json={"question": "Mais uma pergunta sem BYOK?"})
        assert blocked.status_code == 429

        # Com BYOK continua liberada
        allowed = test_client.post(
            "/api/query",
            json={"question": "Pergunta usando minha chave própria?"},
            headers={"X-Gemini-Api-Key": "byok-query-key"},
        )
        assert allowed.status_code == 200


@pytest.mark.asyncio
async def test_ephemeral_byok_key_reaches_worker_and_is_cleared_after_processing(
    db_session: Session,
    session_factory: sessionmaker[Session],
) -> None:
    mock_ai = MockAiProvider()
    app = create_app(
        settings=Settings(
            app_env="test",
            auto_seed_demo=False,
            enable_worker=False,
            rate_limit_enabled=False,
            require_auth_outside_demo=False,
        ),
        bootstrap_db=False,
        ai_provider=mock_ai,
        session_factory=session_factory,
        start_worker=False,
    )
    app.dependency_overrides[get_db] = lambda: db_session

    with TestClient(app) as test_client:
        resp = test_client.post(
            "/api/notes",
            json={"content": "Nota processada com chave BYOK efêmera apenas em memória RAM."},
            headers={"X-Gemini-Api-Key": "ephemeral-secret-key"},
        )
        assert resp.status_code == 201
        note_id = resp.json()["id"]

    worker = app.state.worker
    assert await worker.process_next_job() is True
    assert mock_ai.last_api_key_override == "ephemeral-secret-key"
    # Chave foi removida da memória imediatamente após o job concluir
    assert note_id not in worker._ephemeral_api_keys


def test_cleanup_stale_demo_notes_removes_only_old_non_demo_notes(db_session: Session) -> None:
    seed_demo_data(db_session, reset=True)
    now = utc_now()

    old_temp = Note(
        title="Nota temporária antiga",
        content="Nota criada por visitante há mais de 24 horas que deve ser limpa.",
        source_type=SourceType.TEXT.value,
        status=NoteStatus.READY.value,
        is_demo=False,
        created_at=now - timedelta(hours=30),
        updated_at=now - timedelta(hours=30),
    )
    recent_temp = Note(
        title="Nota temporária recente",
        content="Nota criada agora há pouco que deve permanecer ativa no demo.",
        source_type=SourceType.TEXT.value,
        status=NoteStatus.READY.value,
        is_demo=False,
        created_at=now - timedelta(hours=2),
        updated_at=now - timedelta(hours=2),
    )
    db_session.add_all([old_temp, recent_temp])
    db_session.commit()

    removed = cleanup_stale_demo_notes(db_session, max_age_hours=24)
    assert removed == 1

    remaining_titles = {n.title for n in db_session.scalars(select(Note)).all()}
    assert "Nota temporária antiga" not in remaining_titles
    assert "Nota temporária recente" in remaining_titles
    # Todas as 15 notas curadas do Demo permanecem intactas
    assert len(remaining_titles) == 16
