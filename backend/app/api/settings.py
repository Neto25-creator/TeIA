"""Rotas autenticadas para salvar/consultar/remover a API key BYOK da conta (/api/settings/ai)."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Response, status
from sqlalchemy.orm import Session

from app.api.deps import enforce_read_rate_limit, get_app_settings, require_current_user
from app.config import Settings
from app.db.database import get_db
from app.schemas.settings import UserAiSettingsRead, UserAiSettingsUpdate
from app.services import ai_settings_service
from app.services.firebase_auth import AuthenticatedUser

router = APIRouter(prefix="/settings", tags=["settings"])


@router.get(
    "/ai",
    response_model=UserAiSettingsRead,
    dependencies=[Depends(enforce_read_rate_limit)],
)
def get_ai_settings(
    db: Session = Depends(get_db),
    current_user: AuthenticatedUser = Depends(require_current_user),
) -> UserAiSettingsRead:
    return ai_settings_service.get_user_ai_setting(db, current_user.uid)


@router.put("/ai", response_model=UserAiSettingsRead)
def save_ai_settings(
    payload: UserAiSettingsUpdate,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_app_settings),
    current_user: AuthenticatedUser = Depends(require_current_user),
) -> UserAiSettingsRead:
    return ai_settings_service.upsert_user_ai_setting(
        db,
        owner_uid=current_user.uid,
        provider=payload.provider,
        api_key=payload.api_key,
        settings=settings,
    )


@router.delete("/ai", status_code=status.HTTP_204_NO_CONTENT)
def delete_ai_settings(
    db: Session = Depends(get_db),
    current_user: AuthenticatedUser = Depends(require_current_user),
) -> Response:
    ai_settings_service.delete_user_ai_setting(db, current_user.uid)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
