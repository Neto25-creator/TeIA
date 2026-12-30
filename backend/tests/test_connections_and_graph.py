"""Testes de conexões (F10, F11) e montagem do grafo (GET /api/graph)."""

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import ConnectionType, RejectedPair


def test_graph_structure_and_connection_curation_flows(
    client: TestClient,
    db_session: Session,
) -> None:
    reset_resp = client.post("/api/demo/reset")
    assert reset_resp.status_code == 200

    graph_resp = client.get("/api/graph")
    assert graph_resp.status_code == 200
    graph = graph_resp.json()

    assert graph["stats"]["total_notes"] == 15
    assert graph["stats"]["open_conflicts"] == 2
    assert graph["stats"]["is_demo_active"] is True
    assert len(graph["nodes"]) == 15
    assert len(graph["themes"]) >= 3
    assert graph["conflicts"]["open_count"] == 2

    # 1) Confirmar uma ligação sugerida pela IA (F10)
    normal_edge = next(e for e in graph["edges"] if e["type"] == ConnectionType.COMPLEMENT.value)
    confirm_resp = client.patch(f"/api/connections/{normal_edge['id']}", json={"confirm": True})
    assert confirm_resp.status_code == 200
    assert confirm_resp.json()["origin"] == "user"

    # 2) Resolver Contradição #1 como "Mudei de ideia" -> vira Evolução (F11)
    conflict_1_id, conflict_2_id = graph["conflicts"]["open_connection_ids"]
    evo_resp = client.patch(
        f"/api/connections/{conflict_1_id}",
        json={"resolution": "resolved_evolution"},
    )
    assert evo_resp.status_code == 200
    assert evo_resp.json()["type"] == "evolution"
    assert evo_resp.json()["status"] == "resolved_evolution"
    assert evo_resp.json()["origin"] == "user"

    # 3) Resolver Contradição #2 como "Falso alerta" -> dismissed + grava em rejected_pairs
    dismiss_resp = client.patch(
        f"/api/connections/{conflict_2_id}",
        json={"resolution": "dismissed"},
    )
    assert dismiss_resp.status_code == 200
    assert dismiss_resp.json()["status"] == "dismissed"

    graph_after = client.get("/api/graph").json()
    assert graph_after["conflicts"]["open_count"] == 0
    assert graph_after["conflicts"]["resolved_count"] == 1
    assert len(db_session.scalars(select(RejectedPair)).all()) == 1

    # 4) Deletar uma ligação grava par normalizado em rejected_pairs (F10)
    del_resp = client.delete(f"/api/connections/{normal_edge['id']}")
    assert del_resp.status_code == 204

    note_a, note_b = RejectedPair.normalized_ids(
        normal_edge["source_note_id"],
        normal_edge["target_note_id"],
    )
    assert db_session.get(RejectedPair, (note_a, note_b)) is not None


def test_conflict_resolution_with_chosen_note_archives_other_and_records_decision(
    client: TestClient,
) -> None:
    assert client.post("/api/demo/reset").status_code == 200
    graph = client.get("/api/graph").json()
    conflict_id = graph["conflicts"]["open_connection_ids"][0]
    conflict = next(e for e in graph["edges"] if e["id"] == conflict_id)

    chosen_id = conflict["target_note_id"]
    discarded_id = conflict["source_note_id"]

    resp = client.patch(
        f"/api/connections/{conflict_id}",
        json={"resolution": "resolved_evolution", "chosen_note_id": chosen_id},
    )
    assert resp.status_code == 200
    assert resp.json()["status"] == "resolved_evolution"

    # Card não escolhido some do grafo e da lista ativa
    graph_after = client.get("/api/graph").json()
    node_ids_after = {n["id"] for n in graph_after["nodes"]}
    assert chosen_id in node_ids_after
    assert discarded_id not in node_ids_after
    assert graph_after["stats"]["total_notes"] == 14
    assert graph_after["conflicts"]["open_count"] == 1

    # Card escolhido registra a contradição de onde veio como decisão
    chosen_detail = client.get(f"/api/notes/{chosen_id}").json()
    assert len(chosen_detail["decisions"]) == 1
    decision = chosen_detail["decisions"][0]
    assert decision["discarded_note_id"] == discarded_id
    assert decision["justification"] == conflict["justification"]
    assert decision["discarded_title"]

    # Escolher um ID que não pertence ao conflito retorna 400
    second_conflict_id = graph["conflicts"]["open_connection_ids"][1]
    bad = client.patch(
        f"/api/connections/{second_conflict_id}",
        json={"resolution": "resolved_evolution", "chosen_note_id": "id-inexistente"},
    )
    assert bad.status_code == 400


def test_conflict_advise_returns_structured_ai_recommendation(
    db_session: Session,
    session_factory,
) -> None:
    from app.config import Settings
    from app.db.database import get_db
    from app.main import create_app
    from tests.mocks import MockAiProvider

    mock_ai = MockAiProvider()
    app = create_app(
        settings=Settings(
            app_env="test",
            database_url="sqlite:///:memory:",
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

    with TestClient(app) as local_client:
        assert local_client.post("/api/demo/reset").status_code == 200
        graph = local_client.get("/api/graph").json()
        conflict_id = graph["conflicts"]["open_connection_ids"][0]
        conflict = next(e for e in graph["edges"] if e["id"] == conflict_id)

        advise_resp = local_client.post(f"/api/connections/{conflict_id}/advise")
        assert advise_resp.status_code == 200
        data = advise_resp.json()
        assert data["connection_id"] == conflict_id
        assert data["recommended_option"] == "B"
        assert data["recommended_note_id"] == conflict["target_note_id"]
        assert "Opção B" in data["reasoning"]
        assert len(data["supporting_notes"]) == 2
        assert all(n["id"] not in (conflict["source_note_id"], conflict["target_note_id"]) for n in data["supporting_notes"])

    app.dependency_overrides.clear()
