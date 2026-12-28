"""Testes do extrator de links (F03) e blindagem anti-SSRF (Plano 06 Seção 3A)."""

import httpx
import pytest
from fastapi.testclient import TestClient

from app.api.deps import get_link_extractor
from app.config import Settings
from app.services.link_extractor import (
    LinkExtractionError,
    LinkExtractor,
    SSRFBlockedError,
    validate_url_ssrf,
)


@pytest.mark.parametrize(
    "blocked_url",
    [
        "file:///etc/passwd",
        "ftp://example.com/arquivo.txt",
        "gopher://127.0.0.1:70/",
        "javascript:alert(1)",
        "http://user:pass@example.com/segredo",
        "http://localhost/admin",
        "http://sub.localhost:8000/",
        "http://service.local/api",
        "http://metadata.google.internal/computeMetadata/v1/",
        "http://127.0.0.1/status",
        "http://127.10.20.30/",
        "http://10.0.0.1/internal",
        "http://172.16.0.1/internal",
        "http://192.168.1.10/router",
        "http://169.254.169.254/latest/meta-data/",
        "http://100.64.0.1/cgnat",
        "http://0.0.0.0/",
        "http://[::1]/",
        "http://[fc00::1]/",
        "http://[fe80::1]/",
        "http://[::ffff:127.0.0.1]/",
    ],
)
def test_ssrf_blocks_disallowed_protocols_hosts_and_private_ips(blocked_url: str) -> None:
    with pytest.raises(SSRFBlockedError):
        validate_url_ssrf(blocked_url)


def test_ssrf_blocks_dns_resolving_to_private_or_metadata_ip() -> None:
    def malicious_dns(_host: str, _port: int) -> list[str]:
        return ["93.184.216.34", "169.254.169.254"]

    with pytest.raises(SSRFBlockedError):
        validate_url_ssrf("https://evil-rebind.example/article", dns_resolver=malicious_dns)


@pytest.mark.asyncio
async def test_ssrf_blocks_redirect_to_internal_address() -> None:
    def fake_dns(host: str, _port: int) -> list[str]:
        if host == "public.example":
            return ["93.184.216.34"]
        return ["127.0.0.1"]

    def handler(request: httpx.Request) -> httpx.Response:
        if str(request.url) == "https://public.example/start":
            return httpx.Response(
                302,
                headers={"Location": "http://169.254.169.254/latest/meta-data/"},
            )
        raise AssertionError("Requisição interna nunca deveria ser executada!")

    extractor = LinkExtractor(
        dns_resolver=fake_dns,
        transport=httpx.MockTransport(handler),
    )

    with pytest.raises(SSRFBlockedError):
        await extractor.extract("https://public.example/start")


@pytest.mark.asyncio
async def test_link_extractor_enforces_max_redirects_and_max_bytes() -> None:
    def public_dns(_host: str, _port: int) -> list[str]:
        return ["93.184.216.34"]

    # Excesso de redirecionamentos (> 3)
    def redirect_loop(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(302, headers={"Location": "https://public.example/next"})

    extractor_redirects = LinkExtractor(
        settings=Settings(link_max_redirects=2),
        dns_resolver=public_dns,
        transport=httpx.MockTransport(redirect_loop),
    )
    with pytest.raises(LinkExtractionError, match="redirecionamentos"):
        await extractor_redirects.extract("https://public.example/start")

    # Excesso de tamanho (> link_max_bytes)
    def huge_response(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            headers={"Content-Type": "text/plain"},
            content=b"x" * 2048,
        )

    extractor_size = LinkExtractor(
        settings=Settings(link_max_bytes=1024),
        dns_resolver=public_dns,
        transport=httpx.MockTransport(huge_response),
    )
    with pytest.raises(LinkExtractionError, match="limite máximo"):
        await extractor_size.extract("https://public.example/huge")


def test_post_note_link_endpoint_extracts_public_page_and_blocks_ssrf(
    client: TestClient,
) -> None:
    def public_dns(host: str, _port: int) -> list[str]:
        assert host == "artigos.example"
        return ["93.184.216.34"]

    html_article = """
    <html>
      <head><title>Guia de Busca Vetorial</title></head>
      <body>
        <article>
          <h1>Guia de Busca Vetorial</h1>
          <p>Usar similaridade de cosseno em memória com NumPy permite filtrar milhares de notas em milissegundos.</p>
          <p>Essa abordagem economiza chamadas de LLM e mantém a arquitetura enxuta para projetos de portfólio.</p>
        </article>
      </body>
    </html>
    """

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/blocked":
            return httpx.Response(403, text="Forbidden")
        return httpx.Response(
            200,
            headers={"Content-Type": "text/html; charset=utf-8"},
            text=html_article,
        )

    mock_extractor = LinkExtractor(
        dns_resolver=public_dns,
        transport=httpx.MockTransport(handler),
    )
    client.app.dependency_overrides[get_link_extractor] = lambda: mock_extractor

    # 1) URL pública válida -> extrai conteúdo e enfileira nota
    ok_resp = client.post(
        "/api/notes",
        json={"source_type": "link", "source_url": "https://artigos.example/vetores"},
    )
    assert ok_resp.status_code == 201
    ok_data = ok_resp.json()
    assert ok_data["title"] == "Guia de Busca Vetorial"
    assert "similaridade de cosseno" in ok_data["content"].lower()
    assert ok_data["status"] == "pending"

    # 2) Página pública que retorna 403 -> salva a nota com a URL e aviso para complementação manual (F03)
    blocked_site_resp = client.post(
        "/api/notes",
        json={"source_type": "link", "source_url": "https://artigos.example/blocked"},
    )
    assert blocked_site_resp.status_code == 201
    blocked_site_data = blocked_site_resp.json()
    assert blocked_site_data["source_url"] == "https://artigos.example/blocked"
    assert blocked_site_data["status"] == "failed"
    assert blocked_site_data["error_message"] is not None

    # 3) Tentativa de SSRF via API -> bloqueada com 400 Bad Request
    ssrf_resp = client.post(
        "/api/notes",
        json={"source_type": "link", "source_url": "http://169.254.169.254/latest/meta-data/"},
    )
    assert ssrf_resp.status_code == 400
    assert "anti-SSRF" in ssrf_resp.json()["detail"]

    ssrf_local = client.post(
        "/api/notes",
        json={"source_type": "link", "source_url": "http://127.0.0.1:8000/api/health"},
    )
    assert ssrf_local.status_code == 400
