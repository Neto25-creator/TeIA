"""Event Bus assíncrono em memória para entrega de eventos via Server-Sent Events (SSE)."""

from __future__ import annotations

import asyncio
import json
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass
from typing import Any


@dataclass(slots=True)
class SSEEvent:
    """Evento estruturado transmitido pelo canal SSE."""

    event: str
    data: dict[str, Any]

    def format(self) -> str:
        payload = json.dumps(self.data, ensure_ascii=False)
        return f"event: {self.event}\ndata: {payload}\n\n"


class EventBus:
    """Barramento pub/sub leve baseado em asyncio.Queue por cliente conectado."""

    def __init__(self, *, max_queue_size: int = 100) -> None:
        self._subscribers: set[asyncio.Queue[SSEEvent | None]] = set()
        self._max_queue_size = max_queue_size
        self._closed = False

    @property
    def subscriber_count(self) -> int:
        return len(self._subscribers)

    @property
    def is_closed(self) -> bool:
        return self._closed

    def close(self) -> None:
        """Encerra todas as assinaturas SSE ativas (evita travar shutdown/reload do Uvicorn)."""
        self._closed = True
        for queue in list(self._subscribers):
            try:
                queue.put_nowait(None)
            except asyncio.QueueFull:
                try:
                    queue.get_nowait()
                    queue.put_nowait(None)
                except asyncio.QueueEmpty:
                    pass

    def publish(self, event: str, data: dict[str, Any]) -> None:
        """Publica um evento para todos os clientes SSE conectados sem bloquear."""
        if self._closed:
            return
        message = SSEEvent(event=event, data=data)
        for queue in list(self._subscribers):
            if queue.full():
                try:
                    queue.get_nowait()
                except asyncio.QueueEmpty:
                    pass
            try:
                queue.put_nowait(message)
            except asyncio.QueueFull:
                pass

    @asynccontextmanager
    async def subscribe(self) -> AsyncIterator[asyncio.Queue[SSEEvent | None]]:
        queue: asyncio.Queue[SSEEvent | None] = asyncio.Queue(maxsize=self._max_queue_size)
        self._subscribers.add(queue)
        try:
            yield queue
        finally:
            self._subscribers.discard(queue)
