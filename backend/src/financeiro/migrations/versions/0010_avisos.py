"""avisos: lembretes de vencimento e detecções de cobrança, um por chave e usuário

A tabela recebe a mesma proteção da 0002/0003/0006/0007/0008 no Supabase (RLS sem políticas e sem acesso das roles
da API pública).

Revision ID: 0010
Revises: 0009
Create Date: 2026-11-17
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0010"
down_revision: str | None = "0009"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

PUBLIC_API_ROLES = ("anon", "authenticated")
TABLES = ("notices",)
NOTICE_KINDS = (
    "invoice_due_soon",
    "invoice_due_today",
    "invoice_overdue",
    "recurring_due_soon",
    "recurring_due_today",
    "recurring_overdue",
    "duplicate_charge",
    "price_increase",
    "new_recurring",
)
CLOSING_REASONS = ("resolved", "expired", "dismissed")


def upgrade() -> None:
    kinds = ", ".join(f"'{kind}'" for kind in NOTICE_KINDS)
    reasons = ", ".join(f"'{reason}'" for reason in CLOSING_REASONS)
    op.create_table(
        "notices",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("kind", sa.String(length=24), nullable=False),
        sa.Column("key", sa.String(length=200), nullable=False),
        sa.Column("data", sa.JSON(), nullable=False),
        sa.Column("read_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("closed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("closed_reason", sa.String(length=16), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("(CURRENT_TIMESTAMP)"),
            nullable=False,
        ),
        sa.CheckConstraint(f"kind IN ({kinds})", name=op.f("ck_notices_notice_kind")),
        sa.CheckConstraint(f"closed_reason IN ({reasons})", name=op.f("ck_notices_notice_closing")),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name=op.f("fk_notices_user_id_users"), ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_notices")),
        sa.UniqueConstraint("user_id", "key", name=op.f("uq_notices_user_id_key")),
    )
    op.create_index(op.f("ix_notices_user_id"), "notices", ["user_id"])
    _protect_on_supabase()


def _protect_on_supabase() -> None:
    if op.get_bind().dialect.name != "postgresql":
        return
    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        for role in PUBLIC_API_ROLES:
            exists = f"SELECT FROM pg_roles WHERE rolname = '{role}'"  # nosec B608 - constantes deste arquivo
            op.execute(
                f"DO $$ BEGIN IF EXISTS ({exists}) THEN REVOKE ALL ON {table} FROM {role}; END IF; END $$"
            )


def downgrade() -> None:
    op.drop_index(op.f("ix_notices_user_id"), table_name="notices")
    op.drop_table("notices")
