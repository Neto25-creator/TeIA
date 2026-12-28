"""Rota de eventos em tempo real via Server-Sent Events (GET /api/events)."""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator, Awaitable, Callable

from fastapi import APIRouter, Depends, Request
from fastapi.responses import StreamingResponse

from app.api.deps import get_app_settings, get_event_bus
from app.config import Settings
from app.worker.event_bus import EventBus, SSEEvent

router = APIRouter(tags=["events"])


async def sse_event_stream(
    event_bus: EventBus,
    *,
    is_disconnected: Callable[[], Awaitable[bool]],
    heartbeat_seconds: float,
) -> AsyncIterator[str]:
    """Gera eventos formatados no protocolo SSE com heartbeat periódico."""
    yield SSEEvent(event="connected", data={"status": "ok"}).format()

    async with event_bus.subscribe() as queue:
        while not event_bus.is_closed:
            if await is_disconnected():
                break
            try:
                message = await asyncio.wait_for(
                    queue.get(),
                    timeout=heartbeat_seconds,
                )
                if message is None:
                    break
                yield message.format()
            except TimeoutError:
                yield ": keepalive\n\n"
            except asyncio.CancelledError:
                break


@router.get("/events")
async def stream_events(
    request: Request,
    event_bus: EventBus = Depends(get_event_bus),
    settings: Settings = Depends(get_app_settings),
) -> StreamingResponse:
    return StreamingResponse(
        sse_event_stream(
            event_bus,
            is_disconnected=request.is_disconnected,
            heartbeat_seconds=settings.sse_heartbeat_seconds,
        ),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
