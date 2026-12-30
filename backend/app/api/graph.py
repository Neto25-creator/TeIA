"""Rota do grafo de conhecimento (GET /api/graph)."""

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import enforce_read_rate_limit, get_optional_current_user
from app.db.database import get_db
from app.schemas.graph import GraphResponse
from app.services.firebase_auth import AuthenticatedUser
from app.services.graph_service import build_graph

router = APIRouter(tags=["graph"])


@router.get("/graph", response_model=GraphResponse, dependencies=[Depends(enforce_read_rate_limit)])
def get_graph(
    include_resolved: bool = Query(default=False, description="Inclui conexões resolvidas por contexto."),
    db: Session = Depends(get_db),
    current_user: AuthenticatedUser | None = Depends(get_optional_current_user),
) -> GraphResponse:
    owner_uid = current_user.uid if current_user is not None else None
    return build_graph(db, include_resolved=include_resolved, owner_uid=owner_uid)
