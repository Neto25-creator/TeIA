"""Serviço de gestão de notas (CRUD, extração de links F03 e enfileiramento atômico)."""

from __future__ import annotations

from urllib.parse import urlparse

from fastapi import HTTPException, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.config import Settings
from app.db.models import (
    Connection,
    ConnectionOrigin,
    ConnectionStatus,
    ConnectionType,
    JobStatus,
    Note,
    NoteStatus,
    ProcessingJob,
    SourceType,
    owner_filter,
    utc_now,
)
from app.schemas.notes import (
    DecisionRecord,
    NoteConnectionPeer,
    NoteCreate,
    NoteDetail,
    NoteRead,
    NoteUpdate,
)
from app.services.link_extractor import (
    LinkExtractionError,
    LinkExtractor,
    SSRFBlockedError,
    validate_url_ssrf,
)


def note_to_read(note: Note) -> NoteRead:
    """Converte modelo ORM Note para o contrato público NoteRead."""
    raw_decisions = list(note.decision_history_json or [])
    decisions = [DecisionRecord.model_validate(item) for item in raw_decisions]
    return NoteRead(
        id=note.id,
        title=note.title,
        content=note.content,
        summary=note.summary,
        source_type=SourceType(note.source_type),
        source_url=note.source_url,
        code_language=note.code_language,
        primary_theme=note.primary_theme,
        concepts=list(note.concepts_json or []),
        status=NoteStatus(note.status),
        error_message=note.error_message,
        is_demo=note.is_demo,
        archived=bool(note.archived),
        decisions=decisions,
        created_at=note.created_at,
        updated_at=note.updated_at,
    )


def _derive_provisional_title(content: str, source_url: str | None = None, max_len: int = 80) -> str:
    """Gera título provisório legível quando o usuário não informa um título."""
    first_line = ""
    for line in content.splitlines():
        cleaned = line.strip().lstrip("#").strip()
        if cleaned:
            first_line = cleaned
            break

    if first_line:
        if len(first_line) <= max_len:
            return first_line
        return first_line[: max_len - 1].rstrip() + "…"

    if source_url:
        parsed = urlparse(source_url)
        host = parsed.hostname or source_url
        path = parsed.path.strip("/")
        candidate = f"{host}/{path}" if path else host
        return candidate[:max_len]

    return "Nota sem título"


def has_active_demo(db: Session, *, owner_uid: str | None = None) -> bool:
    """Retorna True se o workspace do owner_uid (ou anônimo) possui notas do Modo Demo ativas."""
    count = (
        db.scalar(
            select(func.count())
            .select_from(Note)
            .where(
                owner_filter(Note.owner_uid, owner_uid),
                Note.is_demo.is_(True),
                Note.archived.is_(False),
            )
        )
        or 0
    )
    return count > 0


def _get_owned_note(db: Session, note_id: str, *, owner_uid: str | None = None) -> Note:
    note = db.scalar(
        select(Note).where(Note.id == note_id, owner_filter(Note.owner_uid, owner_uid))
    )
    if note is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Nota não encontrada.")
    return note


async def create_note(
    db: Session,
    payload: NoteCreate,
    *,
    link_extractor: LinkExtractor,
    settings: Settings,
    owner_uid: str | None = None,
    is_demo: bool = False,
) -> NoteRead:
    """Cria uma nota (texto, código ou link) e enfileira processamento na mesma transação."""
    content = (payload.content or "").strip()
    title = payload.title
    source_url = payload.source_url
    error_message: str | None = None
    link_failed_without_manual_content = False

    if payload.source_type == SourceType.LINK:
        assert source_url is not None
        try:
            extracted = await link_extractor.extract(source_url)
            source_url = extracted.final_url
            if not title and extracted.title:
                title = extracted.title
            if content:
                combined = f"{content}\n\n---\nConteúdo extraído de {source_url}:\n{extracted.text}"
                content = combined[: settings.max_note_content_chars]
            else:
                content = extracted.text[: settings.max_note_content_chars]
        except SSRFBlockedError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"URL bloqueada por proteção anti-SSRF: {exc}",
            ) from exc
        except LinkExtractionError as exc:
            # Conforme F03: falha externa não impede salvar a nota; registra aviso para edição manual.
            error_message = (
                f"Não foi possível ler o conteúdo automaticamente ({exc}). "
                "A URL foi salva e você pode complementar o texto manualmente."
            )
            if not content:
                content = f"Link salvo para complementação manual: {source_url}"
                link_failed_without_manual_content = True

    final_title = (title or _derive_provisional_title(content, source_url))[: settings.max_note_title_chars]

    should_enqueue = False
    if link_failed_without_manual_content:
        note_status = NoteStatus.FAILED
    elif len(content.strip()) < settings.min_meaningful_content_chars:
        note_status = NoteStatus.SHORT_CONTENT
    else:
        note_status = NoteStatus.PENDING
        should_enqueue = True

    now = utc_now()
    note = Note(
        owner_uid=owner_uid,
        title=final_title,
        content=content,
        summary=None,
        source_type=payload.source_type.value,
        source_url=source_url,
        code_language=payload.code_language if payload.source_type == SourceType.CODE else None,
        primary_theme=None,
        concepts_json=[],
        embedding_json=None,
        status=note_status.value,
        error_message=error_message,
        is_demo=is_demo,
        created_at=now,
        updated_at=now,
    )
    db.add(note)
    db.flush()

    if should_enqueue:
        job = ProcessingJob(
            owner_uid=owner_uid,
            note_id=note.id,
            status=JobStatus.PENDING.value,
            attempts=0,
            next_run_at=now,
            created_at=now,
            updated_at=now,
        )
        db.add(job)

    db.commit()
    db.refresh(note)
    return note_to_read(note)


def list_notes(
    db: Session,
    *,
    owner_uid: str | None = None,
    source_type: SourceType | None = None,
    theme: str | None = None,
    has_contradiction: bool | None = None,
    q: str | None = None,
) -> list[NoteRead]:
    """Lista notas ativas do usuário com filtros combináveis (F14)."""
    stmt = (
        select(Note)
        .where(owner_filter(Note.owner_uid, owner_uid), Note.archived.is_(False))
        .order_by(Note.created_at.desc())
    )

    if source_type is not None:
        stmt = stmt.where(Note.source_type == source_type.value)
    if theme:
        stmt = stmt.where(Note.primary_theme == theme)
    if q and q.strip():
        pattern = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                Note.title.ilike(pattern),
                Note.content.ilike(pattern),
                Note.summary.ilike(pattern),
            )
        )

    notes = list(db.scalars(stmt).all())

    if has_contradiction is not None:
        contradiction_rows = db.scalars(
            select(Connection).where(
                owner_filter(Connection.owner_uid, owner_uid),
                Connection.type == ConnectionType.CONTRADICTION.value,
                Connection.status == ConnectionStatus.ACTIVE.value,
            )
        ).all()
        conflicted_ids: set[str] = set()
        for conn in contradiction_rows:
            conflicted_ids.add(conn.source_note_id)
            conflicted_ids.add(conn.target_note_id)

        if has_contradiction:
            notes = [n for n in notes if n.id in conflicted_ids]
        else:
            notes = [n for n in notes if n.id not in conflicted_ids]

    return [note_to_read(n) for n in notes]


def get_note_detail(
    db: Session,
    note_id: str,
    *,
    owner_uid: str | None = None,
) -> NoteDetail:
    """Retorna os detalhes completos de uma nota + conexões diretas."""
    note = _get_owned_note(db, note_id, owner_uid=owner_uid)

    conns = list(
        db.scalars(
            select(Connection)
            .where(
                owner_filter(Connection.owner_uid, owner_uid),
                or_(
                    Connection.source_note_id == note_id,
                    Connection.target_note_id == note_id,
                ),
                Connection.status != ConnectionStatus.DISMISSED.value,
            )
            .order_by(Connection.confidence.desc())
        ).all()
    )

    peer_ids = {
        conn.target_note_id if conn.source_note_id == note_id else conn.source_note_id
        for conn in conns
    }
    peers_by_id: dict[str, Note] = {}
    if peer_ids:
        peer_notes = db.scalars(
            select(Note).where(
                Note.id.in_(peer_ids),
                owner_filter(Note.owner_uid, owner_uid),
                Note.archived.is_(False),
            )
        ).all()
        peers_by_id = {p.id: p for p in peer_notes}

    connection_peers: list[NoteConnectionPeer] = []
    open_contradictions_count = 0

    for conn in conns:
        is_outgoing = conn.source_note_id == note_id
        peer_id = conn.target_note_id if is_outgoing else conn.source_note_id
        peer = peers_by_id.get(peer_id)
        if peer is None:
            continue

        if (
            conn.type == ConnectionType.CONTRADICTION.value
            and conn.status == ConnectionStatus.ACTIVE.value
        ):
            open_contradictions_count += 1

        connection_peers.append(
            NoteConnectionPeer(
                id=conn.id,
                type=ConnectionType(conn.type),
                confidence=conn.confidence,
                justification=conn.justification,
                origin=ConnectionOrigin(conn.origin),
                status=ConnectionStatus(conn.status),
                direction="outgoing" if is_outgoing else "incoming",
                peer_note_id=peer.id,
                peer_note_title=peer.title,
                peer_note_summary=peer.summary,
                peer_note_theme=peer.primary_theme,
                created_at=conn.created_at,
            )
        )

    base = note_to_read(note)
    return NoteDetail(
        **base.model_dump(),
        connections=connection_peers,
        open_contradictions_count=open_contradictions_count,
    )


def update_note(
    db: Session,
    note_id: str,
    payload: NoteUpdate,
    *,
    settings: Settings,
    owner_uid: str | None = None,
) -> NoteRead:
    """Edita uma nota e agenda reanálise quando o conteúdo mudar (F04)."""
    note = _get_owned_note(db, note_id, owner_uid=owner_uid)

    if payload.source_url is not None and payload.source_url != note.source_url:
        try:
            validate_url_ssrf(payload.source_url)
        except SSRFBlockedError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"URL bloqueada por proteção anti-SSRF: {exc}",
            ) from exc
        except LinkExtractionError:
            # Permite atualizar URL mesmo sem DNS acessível neste momento, desde que protocolo/host sejam válidos
            pass
        note.source_url = payload.source_url

    if payload.title is not None:
        note.title = payload.title[: settings.max_note_title_chars]

    if payload.code_language is not None:
        note.code_language = payload.code_language

    content_changed = payload.content is not None and payload.content != note.content
    now = utc_now()

    if content_changed and payload.content is not None:
        note.content = payload.content
        note.embedding_json = None
        note.error_message = None

        if len(payload.content.strip()) < settings.min_meaningful_content_chars:
            note.status = NoteStatus.SHORT_CONTENT.value
        else:
            note.status = NoteStatus.PENDING.value
            db.add(
                ProcessingJob(
                    owner_uid=note.owner_uid,
                    note_id=note.id,
                    status=JobStatus.PENDING.value,
                    attempts=0,
                    next_run_at=now,
                    created_at=now,
                    updated_at=now,
                )
            )

    note.updated_at = now
    db.commit()
    db.refresh(note)
    return note_to_read(note)


def delete_note(db: Session, note_id: str, *, owner_uid: str | None = None) -> None:
    """Exclui uma nota e remove conexões/jobs/pares associados em cascata (F04)."""
    note = _get_owned_note(db, note_id, owner_uid=owner_uid)

    db.delete(note)
    db.commit()


def reprocess_note(
    db: Session,
    note_id: str,
    *,
    settings: Settings,
    owner_uid: str | None = None,
) -> NoteRead:
    """Reenfileira manualmente uma nota para análise (F12)."""
    note = _get_owned_note(db, note_id, owner_uid=owner_uid)

    now = utc_now()
    note.error_message = None

    if len(note.content.strip()) < settings.min_meaningful_content_chars:
        note.status = NoteStatus.SHORT_CONTENT.value
    else:
        note.status = NoteStatus.PENDING.value
        db.add(
            ProcessingJob(
                owner_uid=note.owner_uid,
                note_id=note.id,
                status=JobStatus.PENDING.value,
                attempts=0,
                next_run_at=now,
                created_at=now,
                updated_at=now,
            )
        )

    note.updated_at = now
    db.commit()
    db.refresh(note)
    return note_to_read(note)
