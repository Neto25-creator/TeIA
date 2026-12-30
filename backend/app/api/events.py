"""Rota de eventos em tempo real via Server-Sent Events (GET /api/events)."""

from __future__ import annotations

import asyncio
import time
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
    max_duration_seconds: float | None = None,
) -> AsyncIterator[str]:
    """Gera eventos formatados no protocolo SSE com heartbeat periódico e fechamento seguro."""
    yield "retry: 1500\n\n" + SSEEvent(event="connected", data={"status": "ok"}).format()

    started_at = time.monotonic()
    last_emit = started_at
    poll_slice = max(0.05, min(1.0, heartbeat_seconds))

    async with event_bus.subscribe() as queue:
        while not event_bus.is_closed:
            if await is_disconnected():
                break
            now = time.monotonic()
            if max_duration_seconds is not None and (now - started_at) >= max_duration_seconds:
                break
            try:
                message = await asyncio.wait_for(
                    queue.get(),
                    timeout=poll_slice,
                )
                if message is None:
                    break
                last_emit = time.monotonic()
                yield message.format()
            except TimeoutError:
                now = time.monotonic()
                if (now - last_emit) >= heartbeat_seconds:
                    last_emit = now
                    yield ": keepalive\n\n"
            except asyncio.CancelledError:
                break


@router.get("/events")
async def stream_events(
    request: Request,
    event_bus: EventBus = Depends(get_event_bus),
    settings: Settings = Depends(get_app_settings),
) -> StreamingResponse:
    # Em desenvolvimento e na Vercel (serverless), recicla conexões SSE a cada 25s
    # (EventSource reconecta automaticamente via retry: 1500) evitando timeout/deadlock.
    max_duration = 25.0 if (settings.app_env == "development" or settings.is_vercel) else None
    return StreamingResponse(
        sse_event_stream(
            event_bus,
            is_disconnected=request.is_disconnected,
            heartbeat_seconds=settings.sse_heartbeat_seconds,
            max_duration_seconds=max_duration,
        ),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
