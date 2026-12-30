"""Configuração do engine SQLAlchemy 2.0, sessão e suporte a SQLite/PostgreSQL."""

from collections.abc import Generator
from typing import Any

from sqlalchemy import Engine, create_engine, event
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.config import get_settings, normalize_sqlalchemy_url


class Base(DeclarativeBase):
    """Base declarativa de todos os modelos ORM."""


def _enable_sqlite_foreign_keys(dbapi_connection: Any, _connection_record: Any) -> None:
    cursor = dbapi_connection.cursor()
    cursor.execute("PRAGMA foreign_keys=ON")
    cursor.close()


def create_db_engine(database_url: str) -> Engine:
    """Cria engine compatível com SQLite local e PostgreSQL (Neon) na nuvem."""
    normalized_url = normalize_sqlalchemy_url(database_url)
    is_sqlite = normalized_url.startswith("sqlite")
    kwargs: dict[str, Any] = {}

    if is_sqlite:
        kwargs["connect_args"] = {"check_same_thread": False}
        if normalized_url in ("sqlite://", "sqlite:///:memory:"):
            kwargs["poolclass"] = StaticPool
    else:
        kwargs["pool_pre_ping"] = True
        kwargs["pool_recycle"] = 240

    db_engine = create_engine(normalized_url, **kwargs)
    if is_sqlite:
        event.listen(db_engine, "connect", _enable_sqlite_foreign_keys)
    return db_engine


settings = get_settings()
engine = create_db_engine(settings.sqlalchemy_database_url)
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)


def init_db(db_engine: Engine | None = None) -> None:
    """Cria todas as tabelas registradas em Base.metadata."""
    from app.db import models as _models  # noqa: F401

    target_engine = db_engine or engine
    Base.metadata.create_all(bind=target_engine)


def get_db() -> Generator[Session, None, None]:
    """Dependência FastAPI que entrega e encerra uma sessão de banco por requisição."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
