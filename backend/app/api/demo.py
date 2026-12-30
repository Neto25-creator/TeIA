"""Rota de reset do Modo Demonstração (POST /api/demo/reset)."""

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import (
    enforce_demo_reset_rate_limit,
    get_event_bus,
    get_optional_current_user,
)
from app.db.database import get_db
from app.db.seed_demo import seed_demo_data
from app.schemas.common import DemoResetResponse
from app.services.firebase_auth import AuthenticatedUser
from app.worker.event_bus import EventBus

router = APIRouter(prefix="/demo", tags=["demo"])


@router.post(
    "/reset",
    response_model=DemoResetResponse,
    dependencies=[Depends(enforce_demo_reset_rate_limit)],
)
def reset_demo(
    db: Session = Depends(get_db),
    event_bus: EventBus = Depends(get_event_bus),
    current_user: AuthenticatedUser | None = Depends(get_optional_current_user),
) -> DemoResetResponse:
    owner_uid = current_user.uid if current_user is not None else None
    summary = seed_demo_data(db, reset=True, owner_uid=owner_uid)
    event_bus.publish("demo.reset", summary)
    return DemoResetResponse(status="reset", **summary)
