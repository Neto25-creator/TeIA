"""Rotas de validação, resolução, parecer da IA e remoção de conexões (/api/connections)."""

from fastapi import APIRouter, Depends, Header, HTTPException, Response, status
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
from app.schemas.connections import ConflictAdviceResponse, ConnectionRead, ConnectionUpdate
from app.services import connection_service
from app.services.firebase_auth import AuthenticatedUser

router = APIRouter(prefix="/connections", tags=["connections"])


@router.patch("/{connection_id}", response_model=ConnectionRead)
def update_connection(
    connection_id: str,
    payload: ConnectionUpdate,
    db: Session = Depends(get_db),
    current_user: AuthenticatedUser | None = Depends(get_optional_current_user),
) -> ConnectionRead:
    owner_uid = current_user.uid if current_user is not None else None
    return connection_service.update_connection(db, connection_id, payload, owner_uid=owner_uid)


@router.delete("/{connection_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_connection(
    connection_id: str,
    db: Session = Depends(get_db),
    current_user: AuthenticatedUser | None = Depends(get_optional_current_user),
) -> Response:
    owner_uid = current_user.uid if current_user is not None else None
    connection_service.delete_connection(db, connection_id, owner_uid=owner_uid)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/{connection_id}/advise",
    response_model=ConflictAdviceResponse,
    dependencies=[Depends(enforce_query_rate_limit)],
)
async def advise_conflict_route(
    connection_id: str,
    db: Session = Depends(get_db),
    ai_provider: AiProvider = Depends(get_ai_provider),
    settings: Settings = Depends(get_app_settings),
    current_user: AuthenticatedUser | None = Depends(get_optional_current_user),
    x_ai_provider: str | None = Header(default=None, alias="X-AI-Provider"),
    x_ai_api_key: str | None = Header(default=None, alias="X-AI-Api-Key"),
    x_gemini_api_key: str | None = Header(default=None, alias="X-Gemini-Api-Key"),
) -> ConflictAdviceResponse:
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
        return await connection_service.advise_conflict(
            db,
            connection_id,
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
