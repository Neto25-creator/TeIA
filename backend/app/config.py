"""Configurações centrais validadas via Pydantic Settings."""

from functools import lru_cache
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

_BACKEND_DIR = Path(__file__).resolve().parents[1]
_REPO_ROOT = _BACKEND_DIR.parent


def normalize_sqlalchemy_url(url: str) -> str:
    """Converte URLs PostgreSQL padrão (Neon/Render) para o driver psycopg v3."""
    clean = url.strip()
    if clean.startswith("postgres://"):
        return "postgresql+psycopg://" + clean[len("postgres://") :]
    if clean.startswith("postgresql://"):
        return "postgresql+psycopg://" + clean[len("postgresql://") :]
    return clean


class Settings(BaseSettings):
    """Configurações da aplicação carregadas do ambiente / .env / .env.local."""

    model_config = SettingsConfigDict(
        env_file=(
            _REPO_ROOT / ".env.local",
            _REPO_ROOT / ".env",
            _BACKEND_DIR / ".env",
        ),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "Trama API"
    app_version: str = "0.1.0"
    app_env: str = Field(default="development")

    database_url: str = Field(default="sqlite:///./data.db")
    database_url_unpooled: str = Field(default="")
    frontend_url: str = Field(default="http://localhost:5173")
    auto_seed_demo: bool = Field(default=False)

    # Autenticação via Firebase Auth (apenas o Project ID público; sem JSON de chave privada)
    firebase_project_id: str = Field(default="")
    require_auth_outside_demo: bool = Field(default=True)

    # Chave simétrica (Fernet) para criptografar em repouso as API keys BYOK salvas na conta do usuário
    byok_encryption_key: str = Field(default="")

    # Configurações de provedores de IA (chaves sempre via env ou BYOK efêmero em RAM)
    gemini_api_key: str = Field(default="")
    gemini_embedding_model: str = Field(default="gemini-embedding-001")
    gemini_generation_model: str = Field(default="gemini-3.5-flash-lite")
    openai_generation_model: str = Field(default="gpt-4o-mini")
    openai_embedding_model: str = Field(default="text-embedding-3-small")
    claude_generation_model: str = Field(default="claude-3-5-haiku-latest")
    deepseek_generation_model: str = Field(default="deepseek-chat")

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

    # Metadados injetados automaticamente pela Vercel em produção/preview
    vercel: str = Field(default="")
    vercel_url: str = Field(default="")
    vercel_branch_url: str = Field(default="")
    vercel_project_production_url: str = Field(default="")

    # Worker asyncio em segundo plano (cadência e retry/backoff)
    enable_worker: bool = Field(default=True)
    worker_poll_interval_seconds: float = Field(default=1.0, gt=0)
    worker_min_call_interval_seconds: float = Field(default=2.0, ge=0)
    worker_max_attempts: int = Field(default=3, ge=1)
    sse_heartbeat_seconds: float = Field(default=15.0, gt=0)

    @property
    def sqlalchemy_database_url(self) -> str:
        return normalize_sqlalchemy_url(self.database_url)

    @property
    def alembic_database_url(self) -> str:
        if not self.database_url.startswith("sqlite") and self.database_url_unpooled.strip():
            return normalize_sqlalchemy_url(self.database_url_unpooled)
        return self.sqlalchemy_database_url

    @property
    def is_vercel(self) -> bool:
        return bool(self.vercel.strip())

    @property
    def cors_origins(self) -> list[str]:
        origins = [
            origin.strip()
            for origin in self.frontend_url.split(",")
            if origin.strip()
        ]
        for host in (
            self.vercel_url,
            self.vercel_branch_url,
            self.vercel_project_production_url,
        ):
            clean = host.strip().removeprefix("https://").removeprefix("http://").rstrip("/")
            if clean:
                origin = f"https://{clean}"
                if origin not in origins:
                    origins.append(origin)
        if self.app_env == "development":
            for local in ("http://localhost:5173", "http://127.0.0.1:5173"):
                if local not in origins:
                    origins.append(local)
        return origins


@lru_cache
def get_settings() -> Settings:
    return Settings()
