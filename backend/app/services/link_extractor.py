"""Extrator de links externos (F03) com defesa rigorosa contra SSRF (Plano 06)."""

from __future__ import annotations

import asyncio
import ipaddress
import re
import socket
from collections.abc import Callable
from dataclasses import dataclass
from html import unescape
from urllib.parse import urljoin, urlparse

import httpx
import trafilatura

from app.config import Settings, get_settings

_ALLOWED_SCHEMES = frozenset({"http", "https"})
_BLOCKED_HOSTNAMES = frozenset({"localhost", "metadata", "metadata.google.internal", "metadata.goog"})
_BLOCKED_HOSTNAME_SUFFIXES = (".localhost", ".local", ".internal", ".home.arpa")
_CGNAT_NETWORK = ipaddress.ip_network("100.64.0.0/10")
_METADATA_IPV4 = ipaddress.ip_address("169.254.169.254")
_ALLOWED_CONTENT_TYPE_PREFIXES = (
    "text/",
    "application/xhtml+xml",
    "application/xml",
    "application/json",
)
_TITLE_RE = re.compile(r"<title[^>]*>(.*?)</title>", re.IGNORECASE | re.DOTALL)
_TAG_RE = re.compile(r"<[^>]+>")
_WHITESPACE_RE = re.compile(r"\s+")

DNSResolver = Callable[[str, int], list[str]]


class SSRFBlockedError(ValueError):
    """Levantada quando uma URL viola as regras de proteção anti-SSRF."""


class LinkExtractionError(Exception):
    """Levantada quando uma página pública válida não pôde ser lida/extraída."""


@dataclass(slots=True)
class ExtractedLinkContent:
    """Resultado da extração segura de um link externo."""

    url: str
    final_url: str
    title: str | None
    text: str


def _is_forbidden_ip(ip_str: str) -> bool:
    """Retorna True se o IP for privado, local, loopback, link-local, metadados ou não global."""
    ip = ipaddress.ip_address(ip_str)
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped

    if ip == _METADATA_IPV4:
        return True
    if isinstance(ip, ipaddress.IPv4Address) and ip in _CGNAT_NETWORK:
        return True

    return (
        ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_multicast
        or ip.is_reserved
        or ip.is_unspecified
        or not ip.is_global
    )


def default_dns_resolver(hostname: str, port: int) -> list[str]:
    """Resolve todos os endereços IPv4/IPv6 associados ao hostname."""
    infos = socket.getaddrinfo(hostname, port, type=socket.SOCK_STREAM)
    ips: list[str] = []
    for info in infos:
        sockaddr = info[4]
        if sockaddr:
            ip_str = str(sockaddr[0])
            if ip_str not in ips:
                ips.append(ip_str)
    return ips


def validate_url_ssrf(
    raw_url: str,
    *,
    dns_resolver: DNSResolver | None = None,
) -> str:
    """Valida protocolo, hostname, DNS e endereços IP contra ataques SSRF.

    Retorna a URL normalizada quando segura; levanta SSRFBlockedError se proibida.
    """
    url = raw_url.strip()
    if not url:
        raise SSRFBlockedError("URL vazia não é permitida.")

    parsed = urlparse(url)
    scheme = parsed.scheme.lower()
    if scheme not in _ALLOWED_SCHEMES:
        raise SSRFBlockedError(f"Protocolo '{scheme or 'ausente'}' bloqueado; use apenas http:// ou https://.")

    if parsed.username or parsed.password:
        raise SSRFBlockedError("URLs com credenciais embutidas são bloqueadas por segurança.")

    hostname = (parsed.hostname or "").strip().lower().rstrip(".")
    if not hostname:
        raise SSRFBlockedError("URL inválida: hostname ausente.")

    try:
        port = parsed.port or (443 if scheme == "https" else 80)
    except ValueError as exc:
        raise SSRFBlockedError("URL inválida: porta fora do intervalo permitido.") from exc

    if hostname in _BLOCKED_HOSTNAMES or any(hostname.endswith(sfx) for sfx in _BLOCKED_HOSTNAME_SUFFIXES):
        raise SSRFBlockedError(f"Destino interno/reservado bloqueado: '{hostname}'.")

    # Checa literal IP diretamente antes do DNS
    try:
        literal_ip = ipaddress.ip_address(hostname)
    except ValueError:
        literal_ip = None

    if literal_ip is not None:
        if _is_forbidden_ip(str(literal_ip)):
            raise SSRFBlockedError(f"IP privado, local ou de metadados bloqueado: '{literal_ip}'.")
        return url

    resolver = dns_resolver or default_dns_resolver
    try:
        resolved_ips = resolver(hostname, port)
    except OSError as exc:
        raise LinkExtractionError(f"Não foi possível resolver o domínio '{hostname}'.") from exc

    if not resolved_ips:
        raise LinkExtractionError(f"Nenhum endereço IP encontrado para '{hostname}'.")

    for ip_str in resolved_ips:
        try:
            forbidden = _is_forbidden_ip(ip_str)
        except ValueError as exc:
            raise SSRFBlockedError(f"Endereço IP inválido retornado pelo DNS: '{ip_str}'.") from exc
        if forbidden:
            raise SSRFBlockedError(
                f"Destino '{hostname}' resolveu para IP privado, local ou de metadados ({ip_str})."
            )

    return url


def _extract_html_title(html: str) -> str | None:
    match = _TITLE_RE.search(html)
    if not match:
        return None
    title = _WHITESPACE_RE.sub(" ", unescape(match.group(1))).strip()
    return title[:160] if title else None


def _extract_readable_text(html: str, url: str) -> tuple[str | None, str]:
    """Extrai título e conteúdo principal usando trafilatura com fallback leve."""
    title: str | None = None
    try:
        metadata = trafilatura.extract_metadata(html, default_url=url)
        if metadata and metadata.title:
            title = _WHITESPACE_RE.sub(" ", str(metadata.title)).strip()[:160]
    except Exception:
        title = None

    if not title:
        title = _extract_html_title(html)

    extracted = trafilatura.extract(
        html,
        url=url,
        include_comments=False,
        include_tables=True,
        favor_precision=True,
    )

    if extracted and extracted.strip():
        return title, extracted.strip()

    # Fallback para páginas HTML minimalistas (ou plain text)
    cleaned = _TAG_RE.sub(" ", html)
    cleaned = _WHITESPACE_RE.sub(" ", unescape(cleaned)).strip()
    return title, cleaned


class LinkExtractor:
    """Extrai conteúdo principal de URLs públicas com proteção anti-SSRF completa."""

    def __init__(
        self,
        *,
        settings: Settings | None = None,
        dns_resolver: DNSResolver | None = None,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self.settings = settings or get_settings()
        self.dns_resolver = dns_resolver
        self.transport = transport

    async def extract(self, url: str) -> ExtractedLinkContent:
        """Valida SSRF, segue até N redirecionamentos revalidando cada salto e extrai o texto."""
        current_url = await asyncio.to_thread(
            validate_url_ssrf,
            url,
            dns_resolver=self.dns_resolver,
        )

        headers = {
            "User-Agent": "TramaBot/0.1 (+https://github.com/Neto25-creator/mapa-mental)",
            "Accept": "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.1",
        }
        timeout = httpx.Timeout(self.settings.link_timeout_seconds)

        async with httpx.AsyncClient(
            timeout=timeout,
            follow_redirects=False,
            headers=headers,
            transport=self.transport,
        ) as client:
            for redirect_count in range(self.settings.link_max_redirects + 1):
                try:
                    async with client.stream("GET", current_url) as response:
                        if response.is_redirect:
                            location = response.headers.get("location")
                            if not location:
                                raise LinkExtractionError("Redirecionamento sem cabeçalho Location.")
                            if redirect_count >= self.settings.link_max_redirects:
                                raise LinkExtractionError(
                                    f"Número máximo de redirecionamentos ({self.settings.link_max_redirects}) excedido."
                                )
                            next_url = urljoin(current_url, location)
                            current_url = await asyncio.to_thread(
                                validate_url_ssrf,
                                next_url,
                                dns_resolver=self.dns_resolver,
                            )
                            continue

                        if response.status_code >= 400:
                            raise LinkExtractionError(
                                f"A página retornou HTTP {response.status_code} e bloqueou leitura automática."
                            )

                        content_type = response.headers.get("content-type", "").split(";")[0].strip().lower()
                        if content_type and not any(
                            content_type.startswith(prefix) for prefix in _ALLOWED_CONTENT_TYPE_PREFIXES
                        ):
                            raise LinkExtractionError(
                                f"Tipo de conteúdo '{content_type}' não suportado para extração de texto."
                            )

                        content_length = response.headers.get("content-length")
                        if content_length and content_length.isdigit():
                            if int(content_length) > self.settings.link_max_bytes:
                                raise LinkExtractionError(
                                    f"Página excede o limite máximo de {self.settings.link_max_bytes // (1024 * 1024)} MB."
                                )

                        chunks: list[bytes] = []
                        total_bytes = 0
                        async for chunk in response.aiter_bytes():
                            total_bytes += len(chunk)
                            if total_bytes > self.settings.link_max_bytes:
                                raise LinkExtractionError(
                                    f"Conteúdo excedeu o limite máximo de {self.settings.link_max_bytes // (1024 * 1024)} MB."
                                )
                            chunks.append(chunk)

                        raw_bytes = b"".join(chunks)
                        encoding = response.encoding or "utf-8"
                        decoded = raw_bytes.decode(encoding, errors="replace")

                        if content_type == "text/plain":
                            title, text = None, decoded.strip()
                        else:
                            title, text = _extract_readable_text(decoded, current_url)

                        if not text:
                            raise LinkExtractionError(
                                "Não foi possível extrair texto legível da página informada."
                            )

                        max_chars = self.settings.max_note_content_chars
                        return ExtractedLinkContent(
                            url=url.strip(),
                            final_url=current_url,
                            title=title,
                            text=text[:max_chars],
                        )
                except (SSRFBlockedError, LinkExtractionError):
                    raise
                except httpx.TimeoutException as exc:
                    raise LinkExtractionError(
                        f"Tempo limite ({self.settings.link_timeout_seconds:.0f}s) excedido ao ler a página."
                    ) from exc
                except httpx.HTTPError as exc:
                    raise LinkExtractionError(f"Falha de rede ao acessar a página: {exc}") from exc

        raise LinkExtractionError("Não foi possível concluir a leitura da página.")
