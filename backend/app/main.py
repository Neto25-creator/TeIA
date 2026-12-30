"""Ponto de entrada da aplicação FastAPI — Trama."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session, sessionmaker

from app.ai.multi_provider import MultiAiProvider
from app.ai.provider import AiProvider
from app.api.router import api_router
from app.config import Settings, get_settings
from app.db.database import SessionLocal, init_db
from app.db.seed_demo import seed_demo_data
from app.services.firebase_auth import FirebaseTokenVerifier
from app.services.rate_limit import InMemoryRateLimiter
from app.worker.event_bus import EventBus
from app.worker.processor import BackgroundWorker


def create_app(
    settings: Settings | None = None,
    *,
    bootstrap_db: bool = True,
    ai_provider: AiProvider | None = None,
    event_bus: EventBus | None = None,
    session_factory: sessionmaker[Session] | None = None,
    start_worker: bool | None = None,
    token_verifier: FirebaseTokenVerifier | None = None,
) -> FastAPI:
    """Factory da aplicação FastAPI com lifespan, Worker asyncio, SSE, CORS e headers de segurança."""
    app_settings = settings or get_settings()
    app_event_bus = event_bus or EventBus()
    app_ai_provider = ai_provider or MultiAiProvider(settings=app_settings)
    app_session_factory = session_factory or SessionLocal
    app_token_verifier = token_verifier or FirebaseTokenVerifier(app_settings.firebase_project_id)
    should_start_worker = (
        (app_settings.enable_worker and not app_settings.is_vercel)
        if start_worker is None
        else start_worker
    )

    worker = BackgroundWorker(
        session_factory=app_session_factory,
        ai_provider=app_ai_provider,
        event_bus=app_event_bus,
        settings=app_settings,
    )

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        if bootstrap_db:
            init_db()
            if app_settings.auto_seed_demo:
                with app_session_factory() as db:
                    seed_demo_data(db, reset=False)
        if should_start_worker:
            worker.start()
        try:
            yield
        finally:
            app_event_bus.close()
            if should_start_worker:
                await worker.stop()

    application = FastAPI(
        title=app_settings.app_name,
        version=app_settings.app_version,
        description="API do Trama — memória viva e autoorganizável com IA.",
        lifespan=lifespan,
    )

    application.state.settings = app_settings
    application.state.event_bus = app_event_bus
    application.state.ai_provider = app_ai_provider
    application.state.worker = worker
    application.state.token_verifier = app_token_verifier
    application.state.rate_limiter = InMemoryRateLimiter(enabled=app_settings.rate_limit_enabled)

    application.add_middleware(
        CORSMiddleware,
        allow_origins=app_settings.cors_origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=[
            "Authorization",
            "Content-Type",
            "Accept",
            "X-Gemini-Api-Key",
            "X-AI-Provider",
            "X-AI-Api-Key",
        ],
    )

    @application.middleware("http")
    async def add_security_headers(request: Request, call_next) -> Response:
        response: Response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "no-referrer")
        return response

    application.include_router(api_router)
    return application


app = create_app()
