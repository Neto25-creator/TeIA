"""Rota de consulta RAG à própria memória (POST /api/query — F15)."""

from fastapi import APIRouter, Depends, Header, HTTPException, status
from sqlalchemy.orm import Session

from app.ai.provider import (
    AiConfigurationError,
    AiProvider,
    AiProviderError,
    AiQuotaExhaustedError,
    AiRateLimitError,
)
from app.api.deps import (
    enforce_query_rate_limit,
    get_ai_provider,
    get_app_settings,
    get_optional_current_user,
    resolve_effective_byok_credentials,
)
from app.config import Settings
from app.db.database import get_db
from app.schemas.query import QueryRequest, QueryResponse
from app.services.firebase_auth import AuthenticatedUser
from app.services.query_service import answer_memory_query

router = APIRouter(tags=["query"])


@router.post(
    "/query",
    response_model=QueryResponse,
    dependencies=[Depends(enforce_query_rate_limit)],
)
async def query_memory(
    payload: QueryRequest,
    db: Session = Depends(get_db),
    ai_provider: AiProvider = Depends(get_ai_provider),
    settings: Settings = Depends(get_app_settings),
    current_user: AuthenticatedUser | None = Depends(get_optional_current_user),
    x_ai_provider: str | None = Header(default=None, alias="X-AI-Provider"),
    x_ai_api_key: str | None = Header(default=None, alias="X-AI-Api-Key"),
    x_gemini_api_key: str | None = Header(default=None, alias="X-Gemini-Api-Key"),
) -> QueryResponse:
    provider_override, api_key_override = resolve_effective_byok_credentials(
        db,
        current_user=current_user,
        settings=settings,
        x_ai_provider=x_ai_provider,
        x_ai_api_key=x_ai_api_key,
        x_gemini_api_key=x_gemini_api_key,
    )
    owner_uid = current_user.uid if current_user is not None else None
    try:
        return await answer_memory_query(
            db,
            payload.question,
            ai_provider=ai_provider,
            owner_uid=owner_uid,
            api_key_override=api_key_override,
            provider_override=provider_override,
        )
    except AiConfigurationError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc
    except (AiRateLimitError, AiQuotaExhaustedError) as exc:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=str(exc),
        ) from exc
    except AiProviderError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(exc),
        ) from exc
