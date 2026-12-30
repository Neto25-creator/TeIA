"""Rate limiter leve em memória por IP (Plano 06 Seção 2 — sem exigir Redis)."""

from __future__ import annotations

import time
from collections import deque
from dataclasses import dataclass
from threading import Lock

from fastapi import HTTPException, Request, status


@dataclass(frozen=True, slots=True)
class RateLimitRule:
    """Regra de janela deslizante (máx. requisições em window_seconds)."""

    max_requests: int
    window_seconds: int
    label: str


class InMemoryRateLimiter:
    """Controle de taxa por chave (IP + escopo) com janela deslizante em memória."""

    def __init__(self, *, enabled: bool = True) -> None:
        self.enabled = enabled
        self._buckets: dict[str, deque[float]] = {}
        self._lock = Lock()

    def reset(self) -> None:
        with self._lock:
            self._buckets.clear()

    def check(self, key: str, rules: tuple[RateLimitRule, ...]) -> None:
        """Verifica todas as regras de uma vez; só consome cota se todas forem satisfeitas."""
        if not self.enabled:
            return

        now = time.monotonic()
        with self._lock:
            # 1) Primeiro valida todas as janelas sem registrar o hit se alguma estourar
            for rule in rules:
                bucket_key = f"{key}:{rule.window_seconds}"
                bucket = self._buckets.get(bucket_key)
                if bucket is None:
                    continue
                cutoff = now - rule.window_seconds
                while bucket and bucket[0] <= cutoff:
                    bucket.popleft()
                if len(bucket) >= rule.max_requests:
                    retry_after = max(1, int(rule.window_seconds - (now - bucket[0])))
                    raise HTTPException(
                        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                        detail=(
                            f"Limite gratuito atingido ({rule.label}). "
                            "Aguarde ou conecte sua própria chave BYOK (Gemini, ChatGPT, Claude ou DeepSeek) nas opções."
                        ),
                        headers={"Retry-After": str(retry_after)},
                    )

            # 2) Todas as regras passaram -> registra o timestamp em cada janela
            for rule in rules:
                bucket_key = f"{key}:{rule.window_seconds}"
                bucket = self._buckets.setdefault(bucket_key, deque())
                bucket.append(now)

    def remaining(self, key: str, rule: RateLimitRule) -> int:
        """Retorna quantas requisições ainda restam na janela especificada (sem consumir cota)."""
        if not self.enabled:
            return rule.max_requests
        now = time.monotonic()
        with self._lock:
            bucket_key = f"{key}:{rule.window_seconds}"
            bucket = self._buckets.get(bucket_key)
            if bucket is None:
                return rule.max_requests
            cutoff = now - rule.window_seconds
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            return max(0, rule.max_requests - len(bucket))


# Regras exatas definidas no Plano 06 Seção 2
NOTES_WRITE_SERVER_RULES: tuple[RateLimitRule, ...] = (
    RateLimitRule(max_requests=2, window_seconds=60, label="máx. 2 notas por minuto"),
    RateLimitRule(max_requests=5, window_seconds=86_400, label="máx. 5 notas por dia"),
)

QUERY_SERVER_RULES: tuple[RateLimitRule, ...] = (
    RateLimitRule(max_requests=10, window_seconds=86_400, label="máx. 10 consultas por dia"),
)

BYOK_ANTIFLOOD_RULES: tuple[RateLimitRule, ...] = (
    RateLimitRule(max_requests=20, window_seconds=60, label="máx. 20 requisições por minuto (BYOK)"),
)

READ_ROUTES_RULES: tuple[RateLimitRule, ...] = (
    RateLimitRule(max_requests=120, window_seconds=60, label="máx. 120 leituras por minuto"),
)

DEMO_RESET_RULES: tuple[RateLimitRule, ...] = (
    RateLimitRule(max_requests=2, window_seconds=3600, label="máx. 2 resets do demo por hora"),
)


def extract_client_ip(request: Request) -> str:
    """Extrai o IP real do cliente (suportando X-Forwarded-For em proxies como Render/Vercel)."""
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        first_ip = forwarded.split(",")[0].strip()
        if first_ip:
            return first_ip
    if request.client and request.client.host:
        return request.client.host
    return "unknown"
