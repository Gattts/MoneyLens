"""datas das faturas: datas conferidas de cada fatura e períodos da regra de cada cartão

As faturas já importadas ensinam o vencimento impresso (só para aprender: as datas delas ficam como estavam).
As tabelas novas recebem a mesma proteção das anteriores no Supabase (RLS sem políticas e sem acesso das roles
da API pública).

Revision ID: 0012
Revises: 0011
Create Date: 2026-12-13
"""

import calendar
import datetime as dt
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0012"
down_revision: str | None = "0011"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

PUBLIC_API_ROLES = ("anon", "authenticated")
MAX_DISTANCE = dt.timedelta(days=10)  # um vencimento mais longe que isso do cadastro não ensina
FIRST_DUE = dt.date(2000, 1, 1)  # os anos que o app aceita
LAST_DUE = dt.date(2100, 12, 31)
TABLES = ("invoice_dates", "card_rule_periods")


def _created_at() -> sa.Column[dt.datetime]:
    return sa.Column(
        "created_at",
        sa.DateTime(timezone=True),
        server_default=sa.text("(CURRENT_TIMESTAMP)"),
        nullable=False,
    )


def upgrade() -> None:
    op.create_table(
        "invoice_dates",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("card_id", sa.Integer(), nullable=False),
        sa.Column("invoice_month", sa.Date(), nullable=False),
        sa.Column("field", sa.String(length=16), nullable=False),
        sa.Column("source", sa.String(length=16), nullable=False),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("applied", sa.Boolean(), nullable=False),
        sa.Column("hit", sa.Boolean(), nullable=False),
        sa.Column("teaches", sa.Boolean(), nullable=False),
        sa.Column("import_id", sa.Integer(), nullable=True),
        sa.Column("recorded_on", sa.Date(), nullable=False),
        _created_at(),
        sa.CheckConstraint("field IN ('closing', 'due')", name=op.f("ck_invoice_dates_invoice_date_field")),
        sa.CheckConstraint(
            "source IN ('printed', 'typed', 'predicted')", name=op.f("ck_invoice_dates_date_source")
        ),
        sa.CheckConstraint("source IN ('printed', 'typed')", name=op.f("ck_invoice_dates_known_source")),
        sa.CheckConstraint(
            "(source = 'printed') = (import_id IS NOT NULL)",
            name=op.f("ck_invoice_dates_import_matches_source"),
        ),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name=op.f("fk_invoice_dates_user_id_users"), ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["card_id"],
            ["credit_cards.id"],
            name=op.f("fk_invoice_dates_card_id_credit_cards"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["import_id"],
            ["invoice_imports.id"],
            name=op.f("fk_invoice_dates_import_id_invoice_imports"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_invoice_dates")),
        sa.UniqueConstraint(
            "card_id",
            "invoice_month",
            "field",
            "source",
            name=op.f("uq_invoice_dates_card_id_invoice_month_field_source"),
        ),
    )
    op.create_index(op.f("ix_invoice_dates_user_id"), "invoice_dates", ["user_id"])
    op.create_index(op.f("ix_invoice_dates_card_id"), "invoice_dates", ["card_id"])
    op.create_index(op.f("ix_invoice_dates_import_id"), "invoice_dates", ["import_id"])
    op.create_table(
        "card_rule_periods",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("card_id", sa.Integer(), nullable=False),
        sa.Column("from_month", sa.Date(), nullable=False),
        sa.Column("due_day", sa.Integer(), nullable=False),
        sa.Column("due_offset", sa.Integer(), nullable=False),
        sa.Column("due_shift", sa.String(length=16), nullable=False),
        sa.Column("closing_day", sa.Integer(), nullable=True),
        sa.Column("closing_gap", sa.Integer(), nullable=True),
        sa.Column("gap_from", sa.String(length=16), nullable=True),
        sa.Column("learned", sa.Boolean(), nullable=False),
        sa.Column("hits", sa.Integer(), nullable=False),
        _created_at(),
        sa.CheckConstraint("due_shift IN ('next', 'previous')", name=op.f("ck_card_rule_periods_due_shift")),
        sa.CheckConstraint("gap_from IN ('charge', 'contract')", name=op.f("ck_card_rule_periods_gap_from")),
        sa.CheckConstraint("due_day BETWEEN 1 AND 31", name=op.f("ck_card_rule_periods_due_day_range")),
        sa.CheckConstraint("due_offset IN (0, 1)", name=op.f("ck_card_rule_periods_due_offset_range")),
        sa.CheckConstraint(
            "closing_day BETWEEN 1 AND 31", name=op.f("ck_card_rule_periods_closing_day_range")
        ),
        sa.CheckConstraint(
            "closing_gap BETWEEN 1 AND 20", name=op.f("ck_card_rule_periods_closing_gap_range")
        ),
        sa.CheckConstraint(
            "(closing_day IS NULL) != (closing_gap IS NULL)", name=op.f("ck_card_rule_periods_one_closing")
        ),
        sa.CheckConstraint(
            "(gap_from IS NULL) = (closing_gap IS NULL)", name=op.f("ck_card_rule_periods_gap_from_matches")
        ),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name=op.f("fk_card_rule_periods_user_id_users"), ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["card_id"],
            ["credit_cards.id"],
            name=op.f("fk_card_rule_periods_card_id_credit_cards"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_card_rule_periods")),
        sa.UniqueConstraint("card_id", "from_month", name=op.f("uq_card_rule_periods_card_id_from_month")),
    )
    op.create_index(op.f("ix_card_rule_periods_user_id"), "card_rule_periods", ["user_id"])
    op.create_index(op.f("ix_card_rule_periods_card_id"), "card_rule_periods", ["card_id"])
    op.add_column("credit_cards", sa.Column("new_days_from", sa.Date(), nullable=True))
    _protect_on_supabase()
    _teach_imported_due_dates()


def _add_months(month: dt.date, count: int) -> dt.date:
    index = month.year * 12 + month.month - 1 + count
    return dt.date(index // 12, index % 12 + 1, 1)


def _contract_due(month: dt.date, closing_day: int, due_day: int) -> dt.date:
    target = month if due_day > closing_day else _add_months(month, 1)
    last = calendar.monthrange(target.year, target.month)[1]
    return target.replace(day=min(due_day, last))


def _invoice_month(due: dt.date, closing_day: int, due_day: int) -> dt.date:
    """A fatura de um vencimento impresso pelos dias do cadastro: a de vencimento mais perto (no empate, a anterior).

    A mesma conta de `printed_invoice_month`, com o vencimento do contrato no lugar do dia da cobrança.
    """
    month = due.replace(day=1)
    if due_day <= closing_day:
        month = _add_months(month, -1)
    if _contract_due(month, closing_day, due_day) > due:
        month = _add_months(month, -1)
    later = _add_months(month, 1)
    if abs(_contract_due(later, closing_day, due_day) - due) < abs(
        _contract_due(month, closing_day, due_day) - due
    ):
        return later
    return month


def _day_of(value: dt.datetime | str | None) -> dt.date:
    if isinstance(value, dt.datetime):
        return value.date()
    if isinstance(value, str):
        return dt.date.fromisoformat(value[:10])
    return dt.date.today()


def _teach_imported_due_dates() -> None:
    """Cada fatura já importada vira um vencimento impresso que só ensina (applied e hit falsos).

    A linha é do dono do cartão, e um vencimento fora dos anos que o app aceita fica de fora.
    """
    bind = op.get_bind()
    rows = bind.execute(
        sa.text(
            "SELECT i.id, c.user_id, i.card_id, i.due_date, i.created_at, c.closing_day, c.due_day "
            "FROM invoice_imports i JOIN credit_cards c ON c.id = i.card_id "
            "WHERE i.source = 'card_invoice' ORDER BY i.id"
        )
    ).all()
    insert = sa.text(
        "INSERT INTO invoice_dates (user_id, card_id, invoice_month, field, source, day, applied, hit, teaches, "
        "import_id, recorded_on) VALUES (:user_id, :card_id, :invoice_month, 'due', 'printed', :day, "
        ":no, :no, :teaches, :import_id, :recorded_on)"
    ).bindparams(
        sa.bindparam("invoice_month", type_=sa.Date()),
        sa.bindparam("day", type_=sa.Date()),
        sa.bindparam("recorded_on", type_=sa.Date()),
    )
    seen: set[tuple[int, dt.date]] = set()
    for row in rows:
        due = row.due_date if isinstance(row.due_date, dt.date) else dt.date.fromisoformat(row.due_date)
        if not FIRST_DUE <= due <= LAST_DUE:  # vencimento absurdo: só serviria para ensinar
            continue
        month = _invoice_month(due, row.closing_day, row.due_day)
        if (row.card_id, month) in seen:  # duas importações da mesma fatura: fica a primeira
            continue
        seen.add((row.card_id, month))
        bind.execute(
            insert,
            {
                "user_id": row.user_id,
                "card_id": row.card_id,
                "invoice_month": month,
                "day": due,
                "no": False,
                "teaches": abs(due - _contract_due(month, row.closing_day, row.due_day)) <= MAX_DISTANCE,
                "import_id": row.id,
                "recorded_on": _day_of(row.created_at),
            },
        )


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
    op.drop_column("credit_cards", "new_days_from")
    op.drop_index(op.f("ix_card_rule_periods_card_id"), table_name="card_rule_periods")
    op.drop_index(op.f("ix_card_rule_periods_user_id"), table_name="card_rule_periods")
    op.drop_table("card_rule_periods")
    op.drop_index(op.f("ix_invoice_dates_import_id"), table_name="invoice_dates")
    op.drop_index(op.f("ix_invoice_dates_card_id"), table_name="invoice_dates")
    op.drop_index(op.f("ix_invoice_dates_user_id"), table_name="invoice_dates")
    op.drop_table("invoice_dates")
