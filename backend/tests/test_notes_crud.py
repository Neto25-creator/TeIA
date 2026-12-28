"""Testes de CRUD de notas, enfileiramento atômico, notas curtas e exclusão em cascata."""

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import (
    Connection,
    ConnectionOrigin,
    ConnectionStatus,
    ConnectionType,
    JobStatus,
    Note,
    ProcessingJob,
    RejectedPair,
)


def test_create_text_note_enqueues_job_and_derives_title(
    client: TestClient,
    db_session: Session,
) -> None:
    resp = client.post(
        "/api/notes",
        json={
            "content": "Decisão de arquitetura: usar SQLite local com SQLAlchemy 2.0 para portabilidade.",
            "source_type": "text",
        },
    )
    assert resp.status_code == 201
    data = resp.json()
    assert data["status"] == "pending"
    assert data["source_type"] == "text"
    assert data["title"].startswith("Decisão de arquitetura:")

    jobs = db_session.scalars(select(ProcessingJob).where(ProcessingJob.note_id == data["id"])).all()
    assert len(jobs) == 1
    assert jobs[0].status == JobStatus.PENDING.value


def test_create_code_note_and_short_content_behavior(
    client: TestClient,
    db_session: Session,
) -> None:
    code_resp = client.post(
        "/api/notes",
        json={
            "title": "Função cosine",
            "content": "def cosine(a, b):\n    return float((a @ b) / (norm(a) * norm(b)))",
            "source_type": "code",
            "code_language": "Python",
        },
    )
    assert code_resp.status_code == 201
    code_data = code_resp.json()
    assert code_data["source_type"] == "code"
    assert code_data["code_language"] == "python"
    assert code_data["status"] == "pending"

    # Nota curta (< 20 caracteres): salva como short_content sem enfileirar job
    short_resp = client.post(
        "/api/notes",
        json={"content": "ver depois", "source_type": "text"},
    )
    assert short_resp.status_code == 201
    short_data = short_resp.json()
    assert short_data["status"] == "short_content"

    short_jobs = db_session.scalars(
        select(ProcessingJob).where(ProcessingJob.note_id == short_data["id"])
    ).all()
    assert short_jobs == []


def test_get_list_update_and_reprocess_note(
    client: TestClient,
    db_session: Session,
) -> None:
    created = client.post(
        "/api/notes",
        json={
            "title": "Nota inicial",
            "content": "Texto inicial com detalhes suficientes para entrar na fila de processamento.",
            "source_type": "text",
        },
    ).json()
    note_id = created["id"]

    # Simula que a nota já foi processada e tem embedding em cache
    db_note = db_session.get(Note, note_id)
    assert db_note is not None
    db_note.status = "ready"
    db_note.embedding_json = [0.1, 0.2, 0.3]
    db_session.commit()

    # GET detalhe
    detail = client.get(f"/api/notes/{note_id}")
    assert detail.status_code == 200
    assert detail.json()["id"] == note_id
    assert detail.json()["connections"] == []

    # PATCH apenas do título não limpa embedding nem cria job extra
    patch_title = client.patch(f"/api/notes/{note_id}", json={"title": "Título revisado"})
    assert patch_title.status_code == 200
    assert patch_title.json()["title"] == "Título revisado"
    assert patch_title.json()["status"] == "ready"
    db_session.refresh(db_note)
    assert db_note.embedding_json == [0.1, 0.2, 0.3]

    # PATCH do conteúdo limpa embedding e agenda novo job
    patch_content = client.patch(
        f"/api/notes/{note_id}",
        json={"content": "Conteúdo atualizado que exige reavaliação completa das conexões da nota."},
    )
    assert patch_content.status_code == 200
    assert patch_content.json()["status"] == "pending"
    db_session.refresh(db_note)
    assert db_note.embedding_json is None

    jobs = db_session.scalars(select(ProcessingJob).where(ProcessingJob.note_id == note_id)).all()
    assert len(jobs) == 2

    # Reprocessamento manual (F12) cria mais um job
    reproc = client.post(f"/api/notes/{note_id}/reprocess")
    assert reproc.status_code == 200
    assert reproc.json()["status"] == "pending"
    jobs_after = db_session.scalars(
        select(ProcessingJob).where(ProcessingJob.note_id == note_id)
    ).all()
    assert len(jobs_after) == 3

    # Listagem com filtro textual
    listed = client.get("/api/notes", params={"q": "reavaliação"})
    assert listed.status_code == 200
    assert len(listed.json()) == 1
    assert listed.json()[0]["id"] == note_id


def test_delete_note_cascades_connections_jobs_and_rejected_pairs(
    client: TestClient,
    db_session: Session,
) -> None:
    n1 = client.post(
        "/api/notes",
        json={"content": "Primeira nota com conteúdo suficiente para criar relações."},
    ).json()
    n2 = client.post(
        "/api/notes",
        json={"content": "Segunda nota relacionada para validar exclusão em cascata."},
    ).json()

    conn = Connection(
        source_note_id=n1["id"],
        target_note_id=n2["id"],
        type=ConnectionType.COMPLEMENT.value,
        confidence=0.88,
        justification="Complemento de teste.",
        origin=ConnectionOrigin.AI.value,
        status=ConnectionStatus.ACTIVE.value,
    )
    a, b = RejectedPair.normalized_ids(n1["id"], n2["id"])
    rej = RejectedPair(note_a_id=a, note_b_id=b)
    db_session.add_all([conn, rej])
    db_session.commit()

    del_resp = client.delete(f"/api/notes/{n1['id']}")
    assert del_resp.status_code == 204

    assert client.get(f"/api/notes/{n1['id']}").status_code == 404
    assert db_session.scalars(select(Connection)).all() == []
    assert db_session.scalars(select(RejectedPair)).all() == []
    remaining_jobs = db_session.scalars(
        select(ProcessingJob).where(ProcessingJob.note_id == n1["id"])
    ).all()
    assert remaining_jobs == []
