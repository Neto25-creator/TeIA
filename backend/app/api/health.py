"""Rota de health check (GET /api/health)."""

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_app_settings
from app.config import Settings
from app.db.database import get_db
from app.db.models import Connection, ConnectionStatus, ConnectionType, Note
from app.schemas.common import HealthResponse

router = APIRouter(tags=["health"])


@router.get("/health", response_model=HealthResponse)
def health_check(
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_app_settings),
) -> HealthResponse:
    notes_count = db.scalar(select(func.count()).select_from(Note)) or 0
    open_conflicts = (
        db.scalar(
            select(func.count())
            .select_from(Connection)
            .where(
                Connection.type == ConnectionType.CONTRADICTION.value,
                Connection.status == ConnectionStatus.ACTIVE.value,
            )
        )
        or 0
    )
    demo_notes = db.scalar(select(func.count()).select_from(Note).where(Note.is_demo.is_(True))) or 0

    return HealthResponse(
        status="ok",
        database="ok",
        version=settings.app_version,
        notes_count=notes_count,
        open_conflicts=open_conflicts,
        demo_active=demo_notes > 0,
    )
