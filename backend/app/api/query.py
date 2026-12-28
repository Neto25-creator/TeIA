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
from app.api.deps import enforce_query_rate_limit, get_ai_provider
from app.db.database import get_db
from app.schemas.query import QueryRequest, QueryResponse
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
    x_gemini_api_key: str | None = Header(default=None, alias="X-Gemini-Api-Key"),
) -> QueryResponse:
    api_key_override = x_gemini_api_key.strip() if x_gemini_api_key else None
    try:
        return await answer_memory_query(
            db,
            payload.question,
            ai_provider=ai_provider,
            api_key_override=api_key_override,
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
