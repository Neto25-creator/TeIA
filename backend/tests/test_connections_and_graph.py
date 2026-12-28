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
