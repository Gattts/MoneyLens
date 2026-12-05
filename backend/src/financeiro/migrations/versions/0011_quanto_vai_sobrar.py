"""quanto vai sobrar: saldo em conta, cartão de outra pessoa, os avisos de sobra e o vínculo da linha do extrato
com o pagamento à mão

A tabela nova recebe a mesma proteção das anteriores no Supabase (RLS sem políticas e sem acesso das roles da API
pública).

Revision ID: 0011
Revises: 0010
Create Date: 2026-12-01
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0011"
down_revision: str | None = "0010"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

PUBLIC_API_ROLES = ("anon", "authenticated")
TABLES = ("account_balances",)
OLD_NOTICE_KINDS = (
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
LEFTOVER_KINDS = ("leftover_short", "leftover_low")


def _kinds_check(kinds: Sequence[str]) -> str:
    return "kind IN ({})".format(", ".join(f"'{kind}'" for kind in kinds))


def upgrade() -> None:
    op.create_table(
        "account_balances",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("amount_cents", sa.BigInteger(), nullable=False),
        sa.Column("as_of", sa.Date(), nullable=False),
        sa.Column("last_transaction_id", sa.Integer(), nullable=False),
        sa.Column("last_payment_id", sa.Integer(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("(CURRENT_TIMESTAMP)"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name=op.f("fk_account_balances_user_id_users"), ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_account_balances")),
    )
    op.create_index(op.f("ix_account_balances_user_id"), "account_balances", ["user_id"])
    with op.batch_alter_table("credit_cards") as batch:
        batch.add_column(sa.Column("paid_by_other", sa.Boolean(), nullable=False, server_default=sa.false()))
    with op.batch_alter_table("credit_cards") as batch:
        # O padrão só servia para os cartões que já existiam; o app grava a opção de cada cartão.
        batch.alter_column("paid_by_other", existing_type=sa.Boolean(), server_default=None)
    with op.batch_alter_table("notices") as batch:
        batch.drop_constraint(op.f("ck_notices_notice_kind"), type_="check")
        batch.create_check_constraint(
            op.f("ck_notices_notice_kind"), _kinds_check((*OLD_NOTICE_KINDS, *LEFTOVER_KINDS))
        )
    with op.batch_alter_table("invoice_lines") as batch:
        # O pagamento à mão que a linha do extrato repete; cada um cobre uma linha só.
        batch.add_column(sa.Column("manual_payment_id", sa.Integer(), nullable=True))
        batch.create_unique_constraint(op.f("uq_invoice_lines_manual_payment_id"), ["manual_payment_id"])
        batch.create_foreign_key(
            op.f("fk_invoice_lines_manual_payment_id_card_payments"),
            "card_payments",
            ["manual_payment_id"],
            ["id"],
            ondelete="SET NULL",
        )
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
    with op.batch_alter_table("invoice_lines") as batch:
        batch.drop_constraint(op.f("fk_invoice_lines_manual_payment_id_card_payments"), type_="foreignkey")
        batch.drop_constraint(op.f("uq_invoice_lines_manual_payment_id"), type_="unique")
        batch.drop_column("manual_payment_id")
    op.execute("DELETE FROM notices WHERE kind IN ('leftover_short', 'leftover_low')")
    with op.batch_alter_table("notices") as batch:
        batch.drop_constraint(op.f("ck_notices_notice_kind"), type_="check")
        batch.create_check_constraint(op.f("ck_notices_notice_kind"), _kinds_check(OLD_NOTICE_KINDS))
    with op.batch_alter_table("credit_cards") as batch:
        batch.drop_column("paid_by_other")
    op.drop_index(op.f("ix_account_balances_user_id"), table_name="account_balances")
    op.drop_table("account_balances")
