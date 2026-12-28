"""Rotas de validação, resolução e remoção de conexões (/api/connections)."""

from fastapi import APIRouter, Depends, Response, status
from sqlalchemy.orm import Session

from app.db.database import get_db
from app.schemas.connections import ConnectionRead, ConnectionUpdate
from app.services import connection_service

router = APIRouter(prefix="/connections", tags=["connections"])


@router.patch("/{connection_id}", response_model=ConnectionRead)
def update_connection(
    connection_id: str,
    payload: ConnectionUpdate,
    db: Session = Depends(get_db),
) -> ConnectionRead:
    return connection_service.update_connection(db, connection_id, payload)


@router.delete("/{connection_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_connection(
    connection_id: str,
    db: Session = Depends(get_db),
) -> Response:
    connection_service.delete_connection(db, connection_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
