"""Rota de health check (GET /api/health)."""

from fastapi import APIRouter, Depends, Request
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_app_settings, get_optional_current_user, get_rate_limiter
from app.config import Settings
from app.db.database import get_db
from app.db.models import Connection, ConnectionStatus, ConnectionType, Note, owner_filter
from app.schemas.common import HealthResponse
from app.services.firebase_auth import AuthenticatedUser
from app.services.rate_limit import (
    NOTES_WRITE_SERVER_RULES,
    QUERY_SERVER_RULES,
    extract_client_ip,
)

router = APIRouter(tags=["health"])


@router.get("/health", response_model=HealthResponse)
def health_check(
    request: Request,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_app_settings),
    current_user: AuthenticatedUser | None = Depends(get_optional_current_user),
) -> HealthResponse:
    owner_uid = current_user.uid if current_user is not None else None
    note_scope = owner_filter(Note.owner_uid, owner_uid)
    conn_scope = owner_filter(Connection.owner_uid, owner_uid)

    active_note_ids = set(
        db.scalars(select(Note.id).where(note_scope, Note.archived.is_(False))).all()
    )
    notes_count = len(active_note_ids)
    open_conflict_rows = db.scalars(
        select(Connection).where(
            conn_scope,
            Connection.type == ConnectionType.CONTRADICTION.value,
            Connection.status == ConnectionStatus.ACTIVE.value,
        )
    ).all()
    open_conflicts = sum(
        1
        for conn in open_conflict_rows
        if conn.source_note_id in active_note_ids and conn.target_note_id in active_note_ids
    )
    demo_notes = (
        db.scalar(
            select(func.count())
            .select_from(Note)
            .where(note_scope, Note.is_demo.is_(True), Note.archived.is_(False))
        )
        or 0
    )

    limiter = get_rate_limiter(request)
    ip = extract_client_ip(request)
    daily_notes_rule = NOTES_WRITE_SERVER_RULES[-1]
    daily_query_rule = QUERY_SERVER_RULES[-1]

    return HealthResponse(
        status="ok",
        database="ok",
        version=settings.app_version,
        notes_count=notes_count,
        open_conflicts=open_conflicts,
        demo_active=demo_notes > 0,
        free_notes_limit=daily_notes_rule.max_requests,
        free_notes_remaining=limiter.remaining(f"notes_write:{ip}", daily_notes_rule),
        free_queries_limit=daily_query_rule.max_requests,
        free_queries_remaining=limiter.remaining(f"query:{ip}", daily_query_rule),
    )
