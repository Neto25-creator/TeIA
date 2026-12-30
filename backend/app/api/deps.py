"""Dependências compartilhadas entre rotas FastAPI."""

from fastapi import Depends, Header, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.ai.multi_provider import MultiAiProvider
from app.ai.provider import AiProvider
from app.config import Settings, get_settings
from app.db.database import get_db
from app.services import ai_settings_service
from app.services.firebase_auth import (
    AuthenticatedUser,
    FirebaseAuthError,
    FirebaseTokenVerifier,
)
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
    return MultiAiProvider(settings=get_app_settings(request))


def extract_byok_credentials(
    x_ai_provider: str | None,
    x_ai_api_key: str | None,
    x_gemini_api_key: str | None,
) -> tuple[str | None, str | None]:
    """Resolve (provider, api_key) BYOK aceitando X-AI-Provider/X-AI-Api-Key e legado X-Gemini-Api-Key."""
    clean_ai_key = (x_ai_api_key or "").strip() or None
    clean_gemini_key = (x_gemini_api_key or "").strip() or None
    clean_provider = (x_ai_provider or "").strip().lower() or None

    if clean_ai_key:
        return clean_provider or "gemini", clean_ai_key
    if clean_gemini_key:
        return "gemini", clean_gemini_key
    return None, None


def resolve_effective_byok_credentials(
    db: Session,
    *,
    current_user: AuthenticatedUser | None,
    settings: Settings,
    x_ai_provider: str | None,
    x_ai_api_key: str | None,
    x_gemini_api_key: str | None,
) -> tuple[str | None, str | None]:
    """Resolve (provider, api_key) priorizando cabeçalho explícito e depois a chave salva na conta."""
    provider_override, api_key_override = extract_byok_credentials(
        x_ai_provider, x_ai_api_key, x_gemini_api_key
    )
    if api_key_override:
        return provider_override, api_key_override
    if current_user is not None:
        return ai_settings_service.resolve_saved_user_credentials(
            db,
            owner_uid=current_user.uid,
            settings=settings,
        )
    return None, None


def get_event_bus(request: Request) -> EventBus:
    bus = getattr(request.app.state, "event_bus", None)
    if bus is None:
        bus = EventBus()
        request.app.state.event_bus = bus
    return bus


def get_background_worker(request: Request) -> BackgroundWorker | None:
    return getattr(request.app.state, "worker", None)


def get_token_verifier(request: Request) -> FirebaseTokenVerifier:
    verifier = getattr(request.app.state, "token_verifier", None)
    if isinstance(verifier, FirebaseTokenVerifier):
        return verifier
    verifier = FirebaseTokenVerifier(get_app_settings(request).firebase_project_id)
    request.app.state.token_verifier = verifier
    return verifier


def get_optional_current_user(
    request: Request,
    authorization: str | None = Header(default=None, alias="Authorization"),
) -> AuthenticatedUser | None:
    """Valida Authorization: Bearer <Firebase ID Token> quando enviado; retorna None se anônimo."""
    if not authorization or not authorization.strip():
        return None

    scheme, _, token = authorization.strip().partition(" ")
    if scheme.lower() != "bearer" or not token.strip():
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Cabeçalho Authorization inválido. Use 'Bearer <token>'.",
        )

    verifier = get_token_verifier(request)
    try:
        return verifier.verify_id_token(token)
    except FirebaseAuthError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=str(exc),
        ) from exc


def require_current_user(
    current_user: AuthenticatedUser | None = Depends(get_optional_current_user),
) -> AuthenticatedUser:
    """Exige token Firebase válido (401 se anônimo)."""
    if current_user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Faça login com sua conta Google para gerenciar a chave de IA salva na conta.",
        )
    return current_user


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
    db: Session = Depends(get_db),
    current_user: AuthenticatedUser | None = Depends(get_optional_current_user),
    x_ai_api_key: str | None = Header(default=None, alias="X-AI-Api-Key"),
    x_gemini_api_key: str | None = Header(default=None, alias="X-Gemini-Api-Key"),
) -> None:
    limiter = get_rate_limiter(request)
    ip = extract_client_ip(request)
    has_header_byok = bool((x_ai_api_key and x_ai_api_key.strip()) or (x_gemini_api_key and x_gemini_api_key.strip()))
    has_account_byok = current_user is not None and ai_settings_service.has_saved_user_key(db, current_user.uid)
    if has_header_byok or has_account_byok:
        limiter.check(f"byok:{ip}", BYOK_ANTIFLOOD_RULES)
    else:
        limiter.check(f"notes_write:{ip}", NOTES_WRITE_SERVER_RULES)


def enforce_query_rate_limit(
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthenticatedUser | None = Depends(get_optional_current_user),
    x_ai_api_key: str | None = Header(default=None, alias="X-AI-Api-Key"),
    x_gemini_api_key: str | None = Header(default=None, alias="X-Gemini-Api-Key"),
) -> None:
    limiter = get_rate_limiter(request)
    ip = extract_client_ip(request)
    has_header_byok = bool((x_ai_api_key and x_ai_api_key.strip()) or (x_gemini_api_key and x_gemini_api_key.strip()))
    has_account_byok = current_user is not None and ai_settings_service.has_saved_user_key(db, current_user.uid)
    if has_header_byok or has_account_byok:
        limiter.check(f"byok:{ip}", BYOK_ANTIFLOOD_RULES)
    else:
        limiter.check(f"query:{ip}", QUERY_SERVER_RULES)


def enforce_demo_reset_rate_limit(request: Request) -> None:
    limiter = get_rate_limiter(request)
    ip = extract_client_ip(request)
    limiter.check(f"demo_reset:{ip}", DEMO_RESET_RULES)
