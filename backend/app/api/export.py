"""Rota de exportação portátil da base (GET /api/export)."""

from typing import Literal

from fastapi import APIRouter, Depends, Query
from fastapi.responses import PlainTextResponse
from sqlalchemy.orm import Session

from app.api.deps import get_app_settings, get_optional_current_user
from app.config import Settings
from app.db.database import get_db
from app.schemas.common import ExportJsonResponse
from app.services.export_service import build_export_json, build_export_markdown
from app.services.firebase_auth import AuthenticatedUser

router = APIRouter(tags=["export"])


@router.get("/export", response_model=ExportJsonResponse)
def export_knowledge(
    format: Literal["json", "markdown"] = Query(default="json"),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_app_settings),
    current_user: AuthenticatedUser | None = Depends(get_optional_current_user),
) -> ExportJsonResponse | PlainTextResponse:
    owner_uid = current_user.uid if current_user is not None else None
    if format == "markdown":
        markdown = build_export_markdown(db, owner_uid=owner_uid)
        return PlainTextResponse(
            content=markdown,
            media_type="text/markdown; charset=utf-8",
            headers={"Content-Disposition": 'attachment; filename="trama.md"'},
        )
    return build_export_json(db, settings=settings, owner_uid=owner_uid)
