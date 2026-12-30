"""Fixtures compartilhadas para os testes do backend (SQLite em memória isolado)."""

from collections.abc import Generator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session, sessionmaker

from app.config import Settings
from app.db.database import Base, create_db_engine, get_db
from app.main import create_app


@pytest.fixture()
def session_factory() -> Generator[sessionmaker[Session], None, None]:
    engine = create_db_engine("sqlite:///:memory:")
    Base.metadata.create_all(bind=engine)
    factory = sessionmaker(
        bind=engine,
        autoflush=False,
        autocommit=False,
        expire_on_commit=False,
    )
    try:
        yield factory
    finally:
        engine.dispose()


@pytest.fixture()
def db_session(session_factory: sessionmaker[Session]) -> Generator[Session, None, None]:
    session = session_factory()
    try:
        yield session
    finally:
        session.close()


@pytest.fixture()
def client(
    db_session: Session,
    session_factory: sessionmaker[Session],
) -> Generator[TestClient, None, None]:
    test_settings = Settings(
        app_env="test",
        database_url="sqlite:///:memory:",
        auto_seed_demo=False,
        enable_worker=False,
        rate_limit_enabled=False,
        require_auth_outside_demo=False,
    )
    app = create_app(
        settings=test_settings,
        bootstrap_db=False,
        session_factory=session_factory,
        start_worker=False,
    )

    def _override_get_db() -> Generator[Session, None, None]:
        yield db_session

    app.dependency_overrides[get_db] = _override_get_db

    with TestClient(app) as test_client:
        yield test_client

    app.dependency_overrides.clear()
