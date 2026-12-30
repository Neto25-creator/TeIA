"""Testes do seed curado do Modo Demo (F16), exportação (F17) e migrações Alembic."""

from pathlib import Path

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import inspect, select
from sqlalchemy.orm import Session

from app.db.database import create_db_engine
from app.db.models import ConnectionStatus, ConnectionType, Note, SourceType


def test_demo_seed_reset_creates_curated_graph_with_two_contradictions(
    client: TestClient,
    db_session: Session,
) -> None:
    # Adiciona uma nota temporária antes do reset para validar limpeza total
    client.post(
        "/api/notes",
        json={"content": "Nota temporária que deve ser apagada quando o demo for restaurado."},
    )

    resp = client.post("/api/demo/reset")
    assert resp.status_code == 200
    payload = resp.json()
    assert payload["status"] == "reset"
    assert payload["notes_created"] == 15
    assert payload["connections_created"] >= 12
    assert payload["contradictions_count"] == 2

    notes = db_session.scalars(select(Note)).all()
    assert len(notes) == 15
    source_types = {n.source_type for n in notes}
    assert source_types == {SourceType.TEXT.value, SourceType.CODE.value, SourceType.LINK.value}
    assert all(n.is_demo for n in notes)
    assert all(n.embedding_json and len(n.embedding_json) > 0 for n in notes)

    # Filtro de notas envolvidas em contradição deve retornar as 4 notas das 2 contradições
    conflicted = client.get("/api/notes", params={"has_contradiction": True})
    assert conflicted.status_code == 200
    assert len(conflicted.json()) == 4

    # Detalhe de uma nota em contradição inclui peer e contador
    first_conflict_note_id = conflicted.json()[0]["id"]
    detail = client.get(f"/api/notes/{first_conflict_note_id}").json()
    assert detail["open_contradictions_count"] == 1
    assert any(
        c["type"] == ConnectionType.CONTRADICTION.value and c["status"] == ConnectionStatus.ACTIVE.value
        for c in detail["connections"]
    )


def test_workspace_clear_empties_graph_and_default_settings_start_clean(
    client: TestClient,
) -> None:
    from app.config import Settings

    assert Settings(_env_file=None).auto_seed_demo is False

    client.post("/api/demo/reset")
    assert client.get("/api/health").json()["notes_count"] == 15

    cleared = client.post("/api/workspace/clear")
    assert cleared.status_code == 200
    assert cleared.json() == {"status": "cleared", "notes_deleted": 15}

    health = client.get("/api/health").json()
    assert health["notes_count"] == 0
    assert health["demo_active"] is False
    assert health["free_notes_limit"] == 5
    assert health["free_queries_limit"] == 10


def test_export_json_and_markdown(client: TestClient) -> None:
    client.post("/api/demo/reset")

    json_resp = client.get("/api/export", params={"format": "json"})
    assert json_resp.status_code == 200
    data = json_resp.json()
    assert data["notes_count"] == 15
    assert data["connections_count"] >= 12
    assert len(data["notes"]) == 15
    assert len(data["connections"]) == data["connections_count"]

    md_resp = client.get("/api/export", params={"format": "markdown"})
    assert md_resp.status_code == 200
    assert "text/markdown" in md_resp.headers["content-type"]
    assert "# Trama — Exportação da Base de Conhecimento" in md_resp.text
    assert "## Conexões e Contradições" in md_resp.text
    assert "SQLAlchemy 2.0" in md_resp.text


def test_alembic_upgrade_and_downgrade_on_sqlite(tmp_path: Path, monkeypatch) -> None:
    db_file = tmp_path / "alembic_test.db"
    db_url = f"sqlite:///{db_file.as_posix()}"
    monkeypatch.setenv("DATABASE_URL", db_url)

    # Limpa cache de Settings para o env.py do Alembic enxergar o banco temporário
    from app.config import get_settings

    get_settings.cache_clear()
    try:
        backend_dir = Path(__file__).resolve().parents[1]
        alembic_cfg = Config(str(backend_dir / "alembic.ini"))
        alembic_cfg.set_main_option("script_location", str(backend_dir / "alembic"))
        alembic_cfg.set_main_option("sqlalchemy.url", db_url)

        command.upgrade(alembic_cfg, "head")
        engine = create_db_engine(db_url)
        tables = set(inspect(engine).get_table_names())
        assert {"notes", "connections", "rejected_pairs", "processing_jobs"}.issubset(tables)
        engine.dispose()

        command.downgrade(alembic_cfg, "base")
        engine = create_db_engine(db_url)
        tables_after = set(inspect(engine).get_table_names())
        assert not {"notes", "connections", "rejected_pairs", "processing_jobs"} & tables_after
        engine.dispose()
    finally:
        get_settings.cache_clear()
