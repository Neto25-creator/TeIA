"""Rota para limpar completamente o grafo e começar do zero (POST /api/workspace/clear)."""

from fastapi import APIRouter, Depends
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.api.deps import (
    enforce_demo_reset_rate_limit,
    get_event_bus,
    get_optional_current_user,
)
from app.db.database import get_db
from app.db.models import Connection, Note, ProcessingJob, RejectedPair, owner_filter
from app.schemas.common import WorkspaceClearResponse
from app.services.firebase_auth import AuthenticatedUser
from app.worker.event_bus import EventBus

router = APIRouter(prefix="/workspace", tags=["workspace"])


@router.post(
    "/clear",
    response_model=WorkspaceClearResponse,
    dependencies=[Depends(enforce_demo_reset_rate_limit)],
)
def clear_workspace(
    db: Session = Depends(get_db),
    event_bus: EventBus = Depends(get_event_bus),
    current_user: AuthenticatedUser | None = Depends(get_optional_current_user),
) -> WorkspaceClearResponse:
    owner_uid = current_user.uid if current_user is not None else None
    notes_deleted = (
        db.scalar(
            select(func.count()).select_from(Note).where(owner_filter(Note.owner_uid, owner_uid))
        )
        or 0
    )
    db.execute(delete(ProcessingJob).where(owner_filter(ProcessingJob.owner_uid, owner_uid)))
    db.execute(delete(RejectedPair).where(owner_filter(RejectedPair.owner_uid, owner_uid)))
    db.execute(delete(Connection).where(owner_filter(Connection.owner_uid, owner_uid)))
    db.execute(delete(Note).where(owner_filter(Note.owner_uid, owner_uid)))
    db.commit()
    event_bus.publish("workspace.cleared", {"notes_deleted": int(notes_deleted)})
    return WorkspaceClearResponse(status="cleared", notes_deleted=int(notes_deleted))
