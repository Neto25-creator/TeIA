"""Rotas de CRUD e reprocessamento de notas (/api/notes)."""

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Response, status
from sqlalchemy.orm import Session

from app.api.deps import (
    enforce_note_write_rate_limit,
    enforce_read_rate_limit,
    get_app_settings,
    get_background_worker,
    get_link_extractor,
    get_optional_current_user,
    resolve_effective_byok_credentials,
)
from app.config import Settings
from app.db.database import get_db
from app.db.models import Note, NoteStatus, SourceType
from app.schemas.notes import NoteCreate, NoteDetail, NoteRead, NoteUpdate
from app.services import note_service
from app.services.firebase_auth import AuthenticatedUser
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
    current_user: AuthenticatedUser | None = Depends(get_optional_current_user),
) -> list[NoteRead]:
    owner_uid = current_user.uid if current_user is not None else None
    return note_service.list_notes(
        db,
        owner_uid=owner_uid,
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
    current_user: AuthenticatedUser | None = Depends(get_optional_current_user),
    x_ai_provider: str | None = Header(default=None, alias="X-AI-Provider"),
    x_ai_api_key: str | None = Header(default=None, alias="X-AI-Api-Key"),
    x_gemini_api_key: str | None = Header(default=None, alias="X-Gemini-Api-Key"),
) -> NoteRead:
    owner_uid = current_user.uid if current_user is not None else None
    is_demo_write = False
    if owner_uid is None:
        if note_service.has_active_demo(db, owner_uid=None):
            is_demo_write = True
        elif settings.require_auth_outside_demo:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Faça login com sua conta Google para criar e salvar ideias no seu grafo.",
            )

    created = await note_service.create_note(
        db,
        payload,
        link_extractor=link_extractor,
        settings=settings,
        owner_uid=owner_uid,
        is_demo=is_demo_write,
    )
    if worker is not None and created.status == NoteStatus.PENDING:
        provider_override, api_key_override = resolve_effective_byok_credentials(
            db,
            current_user=current_user,
            settings=settings,
            x_ai_provider=x_ai_provider,
            x_ai_api_key=x_ai_api_key,
            x_gemini_api_key=x_gemini_api_key,
        )
        worker.set_ephemeral_api_key(created.id, api_key_override, provider_override)
        if settings.is_vercel:
            await worker.process_note_immediately(created.id)
            db.expire_all()
            refreshed = db.get(Note, created.id)
            if refreshed is not None:
                return note_service.note_to_read(refreshed)
        else:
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
    current_user: AuthenticatedUser | None = Depends(get_optional_current_user),
) -> NoteDetail:
    owner_uid = current_user.uid if current_user is not None else None
    return note_service.get_note_detail(db, note_id, owner_uid=owner_uid)


@router.patch("/{note_id}", response_model=NoteRead)
async def update_note(
    note_id: str,
    payload: NoteUpdate,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_app_settings),
    worker: BackgroundWorker | None = Depends(get_background_worker),
    current_user: AuthenticatedUser | None = Depends(get_optional_current_user),
    x_ai_provider: str | None = Header(default=None, alias="X-AI-Provider"),
    x_ai_api_key: str | None = Header(default=None, alias="X-AI-Api-Key"),
    x_gemini_api_key: str | None = Header(default=None, alias="X-Gemini-Api-Key"),
) -> NoteRead:
    owner_uid = current_user.uid if current_user is not None else None
    updated = note_service.update_note(db, note_id, payload, settings=settings, owner_uid=owner_uid)
    if worker is not None and updated.status == NoteStatus.PENDING:
        provider_override, api_key_override = resolve_effective_byok_credentials(
            db,
            current_user=current_user,
            settings=settings,
            x_ai_provider=x_ai_provider,
            x_ai_api_key=x_ai_api_key,
            x_gemini_api_key=x_gemini_api_key,
        )
        worker.set_ephemeral_api_key(updated.id, api_key_override, provider_override)
        if settings.is_vercel:
            await worker.process_note_immediately(updated.id)
            db.expire_all()
            refreshed = db.get(Note, updated.id)
            if refreshed is not None:
                return note_service.note_to_read(refreshed)
        else:
            worker.notify()
    return updated


@router.delete("/{note_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_note(
    note_id: str,
    db: Session = Depends(get_db),
    current_user: AuthenticatedUser | None = Depends(get_optional_current_user),
) -> Response:
    owner_uid = current_user.uid if current_user is not None else None
    note_service.delete_note(db, note_id, owner_uid=owner_uid)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/{note_id}/reprocess",
    response_model=NoteRead,
    dependencies=[Depends(enforce_note_write_rate_limit)],
)
async def reprocess_note(
    note_id: str,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_app_settings),
    worker: BackgroundWorker | None = Depends(get_background_worker),
    current_user: AuthenticatedUser | None = Depends(get_optional_current_user),
    x_ai_provider: str | None = Header(default=None, alias="X-AI-Provider"),
    x_ai_api_key: str | None = Header(default=None, alias="X-AI-Api-Key"),
    x_gemini_api_key: str | None = Header(default=None, alias="X-Gemini-Api-Key"),
) -> NoteRead:
    owner_uid = current_user.uid if current_user is not None else None
    reprocessed = note_service.reprocess_note(db, note_id, settings=settings, owner_uid=owner_uid)
    if worker is not None and reprocessed.status == NoteStatus.PENDING:
        provider_override, api_key_override = resolve_effective_byok_credentials(
            db,
            current_user=current_user,
            settings=settings,
            x_ai_provider=x_ai_provider,
            x_ai_api_key=x_ai_api_key,
            x_gemini_api_key=x_gemini_api_key,
        )
        worker.set_ephemeral_api_key(reprocessed.id, api_key_override, provider_override)
        if settings.is_vercel:
            await worker.process_note_immediately(reprocessed.id)
            db.expire_all()
            refreshed = db.get(Note, reprocessed.id)
            if refreshed is not None:
                return note_service.note_to_read(refreshed)
        else:
            worker.notify()
    return reprocessed
