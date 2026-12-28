"""Rota de exportação portátil da base (GET /api/export)."""

from typing import Literal

from fastapi import APIRouter, Depends, Query
from fastapi.responses import PlainTextResponse
from sqlalchemy.orm import Session

from app.api.deps import get_app_settings
from app.config import Settings
from app.db.database import get_db
from app.schemas.common import ExportJsonResponse
from app.services.export_service import build_export_json, build_export_markdown

router = APIRouter(tags=["export"])


@router.get("/export", response_model=ExportJsonResponse)
def export_knowledge(
    format: Literal["json", "markdown"] = Query(default="json"),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_app_settings),
) -> ExportJsonResponse | PlainTextResponse:
    if format == "markdown":
        markdown = build_export_markdown(db)
        return PlainTextResponse(
            content=markdown,
            media_type="text/markdown; charset=utf-8",
            headers={"Content-Disposition": 'attachment; filename="mapa-mental-vivo.md"'},
        )
    return build_export_json(db, settings=settings)
