"""Schema inicial: notes, connections, rejected_pairs e processing_jobs.

Revision ID: 0001_initial_schema
Revises:
Create Date: 2026-12-28 10:50:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0001_initial_schema"
down_revision: str | Sequence[str] | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "notes",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("title", sa.String(length=160), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("summary", sa.Text(), nullable=True),
        sa.Column("source_type", sa.String(length=16), nullable=False),
        sa.Column("source_url", sa.String(length=2048), nullable=True),
        sa.Column("code_language", sa.String(length=64), nullable=True),
        sa.Column("primary_theme", sa.String(length=100), nullable=True),
        sa.Column("concepts_json", sa.JSON(), nullable=False),
        sa.Column("embedding_json", sa.JSON(), nullable=True),
        sa.Column("status", sa.String(length=24), nullable=False),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("is_demo", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_notes_is_demo", "notes", ["is_demo"], unique=False)
    op.create_index("ix_notes_primary_theme", "notes", ["primary_theme"], unique=False)
    op.create_index("ix_notes_status", "notes", ["status"], unique=False)

    op.create_table(
        "connections",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("source_note_id", sa.String(length=36), nullable=False),
        sa.Column("target_note_id", sa.String(length=36), nullable=False),
        sa.Column("type", sa.String(length=24), nullable=False),
        sa.Column("confidence", sa.Float(), nullable=False),
        sa.Column("justification", sa.Text(), nullable=False),
        sa.Column("origin", sa.String(length=16), nullable=False),
        sa.Column("status", sa.String(length=32), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("source_note_id <> target_note_id", name="ck_connections_no_self_loop"),
        sa.CheckConstraint("confidence >= 0.0 AND confidence <= 1.0", name="ck_connections_confidence_range"),
        sa.ForeignKeyConstraint(["source_note_id"], ["notes.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["target_note_id"], ["notes.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("source_note_id", "target_note_id", "type", name="uq_connections_pair_type"),
    )
    op.create_index("ix_connections_source_note_id", "connections", ["source_note_id"], unique=False)
    op.create_index("ix_connections_status", "connections", ["status"], unique=False)
    op.create_index("ix_connections_target_note_id", "connections", ["target_note_id"], unique=False)
    op.create_index("ix_connections_type", "connections", ["type"], unique=False)

    op.create_table(
        "rejected_pairs",
        sa.Column("note_a_id", sa.String(length=36), nullable=False),
        sa.Column("note_b_id", sa.String(length=36), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("note_a_id < note_b_id", name="ck_rejected_pairs_ordered"),
        sa.ForeignKeyConstraint(["note_a_id"], ["notes.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["note_b_id"], ["notes.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("note_a_id", "note_b_id"),
    )

    op.create_table(
        "processing_jobs",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("note_id", sa.String(length=36), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("attempts", sa.Integer(), nullable=False),
        sa.Column("next_run_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("last_error", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["note_id"], ["notes.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_processing_jobs_next_run_at", "processing_jobs", ["next_run_at"], unique=False)
    op.create_index("ix_processing_jobs_note_id", "processing_jobs", ["note_id"], unique=False)
    op.create_index("ix_processing_jobs_status", "processing_jobs", ["status"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_processing_jobs_status", table_name="processing_jobs")
    op.drop_index("ix_processing_jobs_note_id", table_name="processing_jobs")
    op.drop_index("ix_processing_jobs_next_run_at", table_name="processing_jobs")
    op.drop_table("processing_jobs")
    op.drop_table("rejected_pairs")
    op.drop_index("ix_connections_type", table_name="connections")
    op.drop_index("ix_connections_target_note_id", table_name="connections")
    op.drop_index("ix_connections_status", table_name="connections")
    op.drop_index("ix_connections_source_note_id", table_name="connections")
    op.drop_table("connections")
    op.drop_index("ix_notes_status", table_name="notes")
    op.drop_index("ix_notes_primary_theme", table_name="notes")
    op.drop_index("ix_notes_is_demo", table_name="notes")
    op.drop_table("notes")
