"""Agrupador das rotas da API sob o prefixo /api."""

from fastapi import APIRouter

from app.api import (
    connections,
    demo,
    events,
    export,
    graph,
    health,
    notes,
    query,
    settings,
    workspace,
)

api_router = APIRouter(prefix="/api")
api_router.include_router(health.router)
api_router.include_router(graph.router)
api_router.include_router(notes.router)
api_router.include_router(connections.router)
api_router.include_router(query.router)
api_router.include_router(events.router)
api_router.include_router(export.router)
api_router.include_router(demo.router)
api_router.include_router(settings.router)
api_router.include_router(workspace.router)
