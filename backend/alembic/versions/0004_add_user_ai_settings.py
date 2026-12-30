"""Cria tabela user_ai_settings para salvar API key BYOK criptografada por conta.

Revision ID: 0004_user_ai_settings
Revises: 0003_note_archive_decisions
Create Date: 2026-12-30
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0004_user_ai_settings"
down_revision: str | None = "0003_note_archive_decisions"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if "user_ai_settings" not in inspector.get_table_names():
        op.create_table(
            "user_ai_settings",
            sa.Column("owner_uid", sa.String(length=128), nullable=False),
            sa.Column("provider", sa.String(length=32), nullable=False),
            sa.Column("encrypted_api_key", sa.Text(), nullable=False),
            sa.Column("key_hint", sa.String(length=32), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
            sa.PrimaryKeyConstraint("owner_uid"),
        )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if "user_ai_settings" in inspector.get_table_names():
        op.drop_table("user_ai_settings")
