"""Configurações centrais validadas via Pydantic Settings."""

from functools import lru_cache

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Configurações da aplicação carregadas do ambiente / .env."""

    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "Mapa Mental Vivo API"
    app_version: str = "0.1.0"
    app_env: str = Field(default="development")

    database_url: str = Field(default="sqlite:///./data.db")
    frontend_url: str = Field(default="http://localhost:5173")
    auto_seed_demo: bool = Field(default=True)

    # Configurações Gemini (utilizadas a partir do Marco 2; mantidas em env sem segredos no código)
    gemini_api_key: str = Field(default="")
    gemini_embedding_model: str = Field(default="gemini-embedding-001")
    gemini_generation_model: str = Field(default="gemini-3.5-flash-lite")

    # Limites de validação e extração segura de links (Plano 06)
    link_timeout_seconds: float = Field(default=8.0, gt=0)
    link_max_bytes: int = Field(default=2 * 1024 * 1024, gt=0)
    link_max_redirects: int = Field(default=3, ge=0)
    min_meaningful_content_chars: int = Field(default=20, ge=1)
    max_note_content_chars: int = Field(default=10_000, ge=100)
    max_note_title_chars: int = Field(default=160, ge=10)
    max_query_chars: int = Field(default=500, ge=10)

    # Segurança, Rate Limit e Auto-manutenção do Demo (Plano 06)
    rate_limit_enabled: bool = Field(default=True)
    demo_cleanup_enabled: bool = Field(default=False)
    demo_note_ttl_hours: int = Field(default=24, ge=1)

    # Worker asyncio em segundo plano (cadência e retry/backoff)
    enable_worker: bool = Field(default=True)
    worker_poll_interval_seconds: float = Field(default=1.0, gt=0)
    worker_min_call_interval_seconds: float = Field(default=2.0, ge=0)
    worker_max_attempts: int = Field(default=3, ge=1)
    sse_heartbeat_seconds: float = Field(default=15.0, gt=0)

    @property
    def cors_origins(self) -> list[str]:
        origins = [
            origin.strip()
            for origin in self.frontend_url.split(",")
            if origin.strip()
        ]
        if self.app_env == "development":
            for local in ("http://localhost:5173", "http://127.0.0.1:5173"):
                if local not in origins:
                    origins.append(local)
        return origins


@lru_cache
def get_settings() -> Settings:
    return Settings()
