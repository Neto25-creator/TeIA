"""Rotas de CRUD e reprocessamento de notas (/api/notes)."""

from fastapi import APIRouter, Depends, Header, Query, Response, status
from sqlalchemy.orm import Session

from app.api.deps import (
    enforce_note_write_rate_limit,
    enforce_read_rate_limit,
    get_app_settings,
    get_background_worker,
    get_link_extractor,
)
from app.config import Settings
from app.db.database import get_db
from app.db.models import NoteStatus, SourceType
from app.schemas.notes import NoteCreate, NoteDetail, NoteRead, NoteUpdate
from app.services import note_service
from app.services.link_extractor import LinkExtractor
from app.worker.processor import BackgroundWorker

router = APIRouter(prefix="/notes", tags=["notes"])


@router.get("", response_model=list[NoteRead], dependencies=[Depends(enforce_read_rate_limit)])
def list_notes(
    source_type: SourceType | None = Query(default=None),
    theme: str | None = Query(default=None),
    has_contradiction: bool | None = Query(default=None),
    q: str | None = Query(default=None, max_length=200),
    db: Session = Depends(get_db),
) -> list[NoteRead]:
    return note_service.list_notes(
        db,
        source_type=source_type,
        theme=theme,
        has_contradiction=has_contradiction,
        q=q,
    )


@router.post(
    "",
    response_model=NoteRead,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(enforce_note_write_rate_limit)],
)
async def create_note(
    payload: NoteCreate,
    db: Session = Depends(get_db),
    link_extractor: LinkExtractor = Depends(get_link_extractor),
    settings: Settings = Depends(get_app_settings),
    worker: BackgroundWorker | None = Depends(get_background_worker),
    x_gemini_api_key: str | None = Header(default=None, alias="X-Gemini-Api-Key"),
) -> NoteRead:
    created = await note_service.create_note(
        db,
        payload,
        link_extractor=link_extractor,
        settings=settings,
    )
    if worker is not None and created.status == NoteStatus.PENDING:
        worker.set_ephemeral_api_key(created.id, x_gemini_api_key)
        worker.notify()
    return created


@router.get(
    "/{note_id}",
    response_model=NoteDetail,
    dependencies=[Depends(enforce_read_rate_limit)],
)
def get_note(
    note_id: str,
    db: Session = Depends(get_db),
) -> NoteDetail:
    return note_service.get_note_detail(db, note_id)


@router.patch("/{note_id}", response_model=NoteRead)
def update_note(
    note_id: str,
    payload: NoteUpdate,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_app_settings),
    worker: BackgroundWorker | None = Depends(get_background_worker),
    x_gemini_api_key: str | None = Header(default=None, alias="X-Gemini-Api-Key"),
) -> NoteRead:
    updated = note_service.update_note(db, note_id, payload, settings=settings)
    if worker is not None and updated.status == NoteStatus.PENDING:
        worker.set_ephemeral_api_key(updated.id, x_gemini_api_key)
        worker.notify()
    return updated


@router.delete("/{note_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_note(
    note_id: str,
    db: Session = Depends(get_db),
) -> Response:
    note_service.delete_note(db, note_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/{note_id}/reprocess",
    response_model=NoteRead,
    dependencies=[Depends(enforce_note_write_rate_limit)],
)
def reprocess_note(
    note_id: str,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_app_settings),
    worker: BackgroundWorker | None = Depends(get_background_worker),
    x_gemini_api_key: str | None = Header(default=None, alias="X-Gemini-Api-Key"),
) -> NoteRead:
    reprocessed = note_service.reprocess_note(db, note_id, settings=settings)
    if worker is not None and reprocessed.status == NoteStatus.PENDING:
        worker.set_ephemeral_api_key(reprocessed.id, x_gemini_api_key)
        worker.notify()
    return reprocessed
