"""Adiciona archived e decision_history_json em notes para escolha de caminho em contradições.

Revision ID: 0003_note_archive_decisions
Revises: 0002_add_owner_uid
Create Date: 2026-12-30 08:40:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0003_note_archive_decisions"
down_revision: str | Sequence[str] | None = "0002_add_owner_uid"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("notes") as batch_op:
        batch_op.add_column(
            sa.Column(
                "archived",
                sa.Boolean(),
                nullable=False,
                server_default=sa.false(),
            )
        )
        batch_op.add_column(
            sa.Column(
                "decision_history_json",
                sa.JSON(),
                nullable=False,
                server_default=sa.text("'[]'"),
            )
        )
    op.create_index("ix_notes_archived", "notes", ["archived"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_notes_archived", table_name="notes")
    with op.batch_alter_table("notes") as batch_op:
        batch_op.drop_column("decision_history_json")
        batch_op.drop_column("archived")
