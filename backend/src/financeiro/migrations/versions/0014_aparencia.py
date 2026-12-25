"""aparência: a paleta e o modo (claro, escuro ou automático) que cada pessoa escolhe

As contas que já existem ficam com o padrão: Cobre e petróleo, no automático. Não há tabela nova: `users` já tem a
proteção do Supabase (RLS sem políticas e sem acesso das roles da API pública).

Revision ID: 0014
Revises: 0013
Create Date: 2026-12-22
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0014"
down_revision: str | None = "0013"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("users") as batch:
        batch.add_column(sa.Column("palette", sa.String(16), nullable=False, server_default="cobre"))
        batch.add_column(sa.Column("theme_mode", sa.String(8), nullable=False, server_default="auto"))
        batch.create_check_constraint(op.f("ck_users_palette"), "palette IN ('cobre', 'lente', 'pb')")
        batch.create_check_constraint(
            op.f("ck_users_theme_mode"), "theme_mode IN ('claro', 'escuro', 'auto')"
        )


def downgrade() -> None:
    with op.batch_alter_table("users") as batch:
        batch.drop_constraint(op.f("ck_users_theme_mode"), type_="check")
        batch.drop_constraint(op.f("ck_users_palette"), type_="check")
        batch.drop_column("theme_mode")
        batch.drop_column("palette")
