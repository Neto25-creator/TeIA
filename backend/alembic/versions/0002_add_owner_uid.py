"""Adiciona coluna owner_uid para isolamento por usuário autenticado (Firebase Auth).

Revision ID: 0002_add_owner_uid
Revises: 0001_initial_schema
Create Date: 2026-12-29 14:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0002_add_owner_uid"
down_revision: str | Sequence[str] | None = "0001_initial_schema"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_TABLES = ("notes", "connections", "rejected_pairs", "processing_jobs")


def upgrade() -> None:
    for table in _TABLES:
        with op.batch_alter_table(table) as batch_op:
            batch_op.add_column(sa.Column("owner_uid", sa.String(length=128), nullable=True))
        op.create_index(f"ix_{table}_owner_uid", table, ["owner_uid"], unique=False)


def downgrade() -> None:
    for table in reversed(_TABLES):
        op.drop_index(f"ix_{table}_owner_uid", table_name=table)
        with op.batch_alter_table(table) as batch_op:
            batch_op.drop_column("owner_uid")
