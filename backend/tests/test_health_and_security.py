"""Testes de saúde, cabeçalhos de segurança HTTP e limites de payload."""

from fastapi.testclient import TestClient


def test_health_endpoint_and_security_headers(client: TestClient) -> None:
    response = client.get("/api/health")
    assert response.status_code == 200

    body = response.json()
    assert body["status"] == "ok"
    assert body["database"] == "ok"
    assert body["notes_count"] == 0
    assert body["open_conflicts"] == 0
    assert body["demo_active"] is False

    # Hardening HTTP conforme Plano 06 Seção 3C
    assert response.headers.get("X-Content-Type-Options") == "nosniff"
    assert response.headers.get("X-Frame-Options") == "DENY"
    assert response.headers.get("Referrer-Policy") == "no-referrer"


def test_payload_limits_reject_oversized_content_and_title(client: TestClient) -> None:
    oversized_content = client.post(
        "/api/notes",
        json={"content": "a" * 10_001, "source_type": "text"},
    )
    assert oversized_content.status_code == 422

    oversized_title = client.post(
        "/api/notes",
        json={
            "title": "t" * 161,
            "content": "Conteúdo válido com mais de vinte caracteres para teste.",
            "source_type": "text",
        },
    )
    assert oversized_title.status_code == 422
