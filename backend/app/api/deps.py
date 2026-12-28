"""Dependências compartilhadas entre rotas FastAPI."""

from fastapi import Header, Request

from app.ai.provider import AiProvider, GeminiProvider
from app.config import Settings, get_settings
from app.services.link_extractor import LinkExtractor
from app.services.rate_limit import (
    BYOK_ANTIFLOOD_RULES,
    DEMO_RESET_RULES,
    NOTES_WRITE_SERVER_RULES,
    QUERY_SERVER_RULES,
    READ_ROUTES_RULES,
    InMemoryRateLimiter,
    extract_client_ip,
)
from app.worker.event_bus import EventBus
from app.worker.processor import BackgroundWorker


def get_app_settings(request: Request) -> Settings:
    settings = getattr(request.app.state, "settings", None)
    return settings if isinstance(settings, Settings) else get_settings()


def get_link_extractor(request: Request) -> LinkExtractor:
    return LinkExtractor(settings=get_app_settings(request))


def get_ai_provider(request: Request) -> AiProvider:
    provider = getattr(request.app.state, "ai_provider", None)
    if provider is not None:
        return provider
    return GeminiProvider(settings=get_app_settings(request))


def get_event_bus(request: Request) -> EventBus:
    bus = getattr(request.app.state, "event_bus", None)
    if bus is None:
        bus = EventBus()
        request.app.state.event_bus = bus
    return bus


def get_background_worker(request: Request) -> BackgroundWorker | None:
    return getattr(request.app.state, "worker", None)


def get_rate_limiter(request: Request) -> InMemoryRateLimiter:
    limiter = getattr(request.app.state, "rate_limiter", None)
    if limiter is None:
        limiter = InMemoryRateLimiter(enabled=get_app_settings(request).rate_limit_enabled)
        request.app.state.rate_limiter = limiter
    return limiter


def enforce_read_rate_limit(request: Request) -> None:
    limiter = get_rate_limiter(request)
    ip = extract_client_ip(request)
    limiter.check(f"read:{ip}", READ_ROUTES_RULES)


def enforce_note_write_rate_limit(
    request: Request,
    x_gemini_api_key: str | None = Header(default=None, alias="X-Gemini-Api-Key"),
) -> None:
    limiter = get_rate_limiter(request)
    ip = extract_client_ip(request)
    if x_gemini_api_key and x_gemini_api_key.strip():
        limiter.check(f"byok:{ip}", BYOK_ANTIFLOOD_RULES)
    else:
        limiter.check(f"notes_write:{ip}", NOTES_WRITE_SERVER_RULES)


def enforce_query_rate_limit(
    request: Request,
    x_gemini_api_key: str | None = Header(default=None, alias="X-Gemini-Api-Key"),
) -> None:
    limiter = get_rate_limiter(request)
    ip = extract_client_ip(request)
    if x_gemini_api_key and x_gemini_api_key.strip():
        limiter.check(f"byok:{ip}", BYOK_ANTIFLOOD_RULES)
    else:
        limiter.check(f"query:{ip}", QUERY_SERVER_RULES)


def enforce_demo_reset_rate_limit(request: Request) -> None:
    limiter = get_rate_limiter(request)
    ip = extract_client_ip(request)
    limiter.check(f"demo_reset:{ip}", DEMO_RESET_RULES)
