"""Testes de consulta RAG fiel (POST /api/query) e stream SSE (GET /api/events)."""

import asyncio

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session, sessionmaker

from app.ai.schemas import RagAnswerOutput, RagConflictContext, RagContextNote
from app.config import Settings
from app.db.database import get_db
from app.main import create_app
from app.worker.event_bus import EventBus
from tests.mocks import MockAiProvider


def test_rag_query_refuses_without_calling_llm_when_no_context_matches(
    db_session: Session,
    session_factory: sessionmaker[Session],
) -> None:
    # Vetor ortogonal aos embeddings do Demo Seed (8 dims com valor só na última coordenada oposta)
    mock_ai = MockAiProvider(
        embed_fn=lambda _text, _task: [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, -1.0]
    )
    app = create_app(
        settings=Settings(app_env="test", auto_seed_demo=False, enable_worker=False),
        bootstrap_db=False,
        ai_provider=mock_ai,
        session_factory=session_factory,
        start_worker=False,
    )
    app.dependency_overrides[get_db] = lambda: db_session

    with TestClient(app) as test_client:
        test_client.post("/api/demo/reset")

        resp = test_client.post(
            "/api/query",
            json={"question": "Qual a receita de bolo de cenoura que eu anotei?"},
        )
        assert resp.status_code == 200
        body = resp.json()
        assert body["found_context"] is False
        assert body["cited_notes"] == []
        assert "Não encontrei registros suficientes" in body["answer"]
        # Trava anti-alucinação: embedding chamado 1 vez, LLM generativo chamado 0 vezes!
        assert mock_ai.embed_calls == 1
        assert mock_ai.query_calls == 0


def test_rag_query_uses_graph_expansion_surfaces_conflicts_and_filters_hallucinated_citations(
    db_session: Session,
    session_factory: sessionmaker[Session],
) -> None:
    # Vetor alinhado ao grupo "Arquitetura & Dados" (ORM) no seed_demo.py
    def orm_embed(_text: str, _task: str) -> list[float]:
        return [0.92, 0.37, 0.10, 0.05, 0.08, 0.02, 0.04, 0.10]

    def fake_answer(
        _q: str,
        notes: list[RagContextNote],
        conflicts: list[RagConflictContext],
    ) -> RagAnswerOutput:
        # Simula modelo citando 2 notas reais + 1 ID inventado para validar filtro anti-alucinação
        return RagAnswerOutput(
            resposta="Você tem duas posições opostas registradas sobre o uso de ORM.",
            notas_citadas=[notes[0].id, notes[1].id, "id-alucinado-inexistente"],
            alertas_de_conflito=[conflicts[0].justification] if conflicts else [],
        )

    mock_ai = MockAiProvider(embed_fn=orm_embed, answer_fn=fake_answer)
    app = create_app(
        settings=Settings(app_env="test", auto_seed_demo=False, enable_worker=False),
        bootstrap_db=False,
        ai_provider=mock_ai,
        session_factory=session_factory,
        start_worker=False,
    )
    app.dependency_overrides[get_db] = lambda: db_session

    with TestClient(app) as test_client:
        test_client.post("/api/demo/reset")

        resp = test_client.post(
            "/api/query",
            json={"question": "O que eu já anotei sobre usar ORM em produção?"},
            headers={"X-Gemini-Api-Key": "byok-test-key"},
        )
        assert resp.status_code == 200
        body = resp.json()
        assert body["found_context"] is True
        assert body["max_similarity"] >= 0.90
        assert mock_ai.query_calls == 1
        assert mock_ai.last_api_key_override == "byok-test-key"

        # Apenas IDs válidos permanecem; 'id-alucinado-inexistente' foi filtrado
        cited_ids = [n["id"] for n in body["cited_notes"]]
        assert len(cited_ids) == 2
        assert "id-alucinado-inexistente" not in cited_ids

        # Contradição real sobre ORM foi incluída automaticamente pelo grafo
        assert len(body["related_conflicts"]) >= 1
        assert len(body["conflict_alerts"]) >= 1
        assert "ORM" in body["conflict_alerts"][0]

        # Validação do limite de 500 caracteres na pergunta (Plano 06)
        too_long = test_client.post("/api/query", json={"question": "x" * 501})
        assert too_long.status_code == 422


@pytest.mark.asyncio
async def test_sse_event_bus_and_events_endpoint_stream() -> None:
    from app.api.events import sse_event_stream, stream_events

    bus = EventBus()
    disconnected = False

    async def is_disconnected() -> bool:
        return disconnected

    stream = sse_event_stream(
        bus,
        is_disconnected=is_disconnected,
        heartbeat_seconds=0.2,
    )

    first_chunk = await asyncio.wait_for(anext(stream), timeout=1.0)
    assert "event: connected" in first_chunk
    assert '"status": "ok"' in first_chunk

    # Publica evento ao vivo enquanto o stream está inscrito
    async def publish_soon() -> None:
        await asyncio.sleep(0.02)
        bus.publish("note.processed", {"note_id": "abc-123", "connections_created": 2})

    publisher = asyncio.create_task(publish_soon())
    second_chunk = await asyncio.wait_for(anext(stream), timeout=1.0)
    await publisher

    assert "event: note.processed" in second_chunk
    assert '"note_id": "abc-123"' in second_chunk

    disconnected = True
    with pytest.raises(StopAsyncIteration):
        await asyncio.wait_for(anext(stream), timeout=1.0)

    # Verifica cabeçalhos SSE da resposta HTTP do endpoint
    class _FakeRequest:
        async def is_disconnected(self) -> bool:
            return True

    response = await stream_events(
        request=_FakeRequest(),  # type: ignore[arg-type]
        event_bus=bus,
        settings=Settings(app_env="test"),
    )
    assert response.media_type == "text/event-stream"
    assert response.headers["Cache-Control"] == "no-cache"
    assert response.headers["X-Accel-Buffering"] == "no"
