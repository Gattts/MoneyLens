"""fatura da compra: a fatura em que o banco cobrou a compra, quando não foi a da data

Toda compra começa sem fatura escolhida, e a fatura continua vindo da data, como antes. Não há tabela nova: as
alteradas já têm a proteção do Supabase (RLS sem políticas e sem acesso das roles da API pública).

Revision ID: 0013
Revises: 0012
Create Date: 2026-12-18
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0013"
down_revision: str | None = "0012"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("transactions") as batch:
        # A fatura em que o banco cobrou, quando não é a da data; nula: a fatura vem da data.
        batch.add_column(sa.Column("invoice_month", sa.Date(), nullable=True))
        # A importação que escolheu essa fatura: desfazê-la devolve a compra à fatura da data.
        batch.add_column(sa.Column("invoice_import_id", sa.Integer(), nullable=True))
        batch.create_foreign_key(
            op.f("fk_transactions_invoice_import_id_invoice_imports"),
            "invoice_imports",
            ["invoice_import_id"],
            ["id"],
            ondelete="SET NULL",
        )
        batch.create_check_constraint(
            op.f("ck_transactions_invoice_only_on_card"), "invoice_month IS NULL OR card_id IS NOT NULL"
        )
        batch.create_check_constraint(
            op.f("ck_transactions_invoice_import_has_month"),
            "invoice_import_id IS NULL OR invoice_month IS NOT NULL",
        )
    with op.batch_alter_table("invoice_lines") as batch:
        # A compra lançada à mão que a linha da fatura parece repetir (possível duplicado).
        batch.add_column(sa.Column("duplicate_of_id", sa.Integer(), nullable=True))
        batch.create_foreign_key(
            op.f("fk_invoice_lines_duplicate_of_id_transactions"),
            "transactions",
            ["duplicate_of_id"],
            ["id"],
            ondelete="SET NULL",
        )


def downgrade() -> None:
    with op.batch_alter_table("invoice_lines") as batch:
        batch.drop_constraint(op.f("fk_invoice_lines_duplicate_of_id_transactions"), type_="foreignkey")
        batch.drop_column("duplicate_of_id")
    with op.batch_alter_table("transactions") as batch:
        batch.drop_constraint(op.f("ck_transactions_invoice_import_has_month"), type_="check")
        batch.drop_constraint(op.f("ck_transactions_invoice_only_on_card"), type_="check")
        batch.drop_constraint(op.f("fk_transactions_invoice_import_id_invoice_imports"), type_="foreignkey")
        batch.drop_column("invoice_import_id")
        batch.drop_column("invoice_month")
