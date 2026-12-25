import importlib.util
from datetime import date
from pathlib import Path

import pytest
from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.config import Config
from alembic.migration import MigrationContext
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.exc import IntegrityError

import financeiro
from financeiro.cli import run_migrations
from financeiro.config import Settings
from financeiro.domain.enums import NoticeKind, Palette, ThemeMode
from financeiro.models import Base

USER_ROW = (
    "INSERT INTO users (id, username, username_key, password_hash, session_version, is_admin) "
    "VALUES (1, 'ana', 'ana', 'x', 1, true)"
)


def _settings(tmp_path) -> Settings:
    return Settings(_env_file=None, data_dir=tmp_path, secret_key="x" * 40)


def _config(settings: Settings) -> Config:
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    config = Config()
    config.set_main_option("script_location", "financeiro:migrations")
    config.set_main_option("sqlalchemy.url", settings.resolved_database_url)
    return config


def test_migrations_create_exactly_the_tables_of_the_models(tmp_path):
    settings = _settings(tmp_path)
    run_migrations(settings)
    engine = create_engine(settings.resolved_database_url)
    with engine.connect() as connection:
        differences = compare_metadata(MigrationContext.configure(connection), Base.metadata)
    assert differences == []


def test_initial_migration_seeds_default_categories(tmp_path):
    settings = _settings(tmp_path)
    command.upgrade(_config(settings), "0003")
    engine = create_engine(settings.resolved_database_url)
    with engine.connect() as connection:
        rows = connection.execute(text("SELECT name, kind, default_bucket FROM categories")).all()
    by_name = {name: (kind, bucket) for name, kind, bucket in rows}
    assert by_name["Mercado"] == ("expense", "needs")
    assert by_name["Investimentos"] == ("expense", "savings")
    assert by_name["Salário"] == ("income", None)
    assert "Necessidades" not in by_name  # o nome colidia com o grupo do orçamento na planilha


def test_migrations_are_idempotent(tmp_path):
    settings = _settings(tmp_path)
    run_migrations(settings)
    run_migrations(settings)
    engine = create_engine(settings.resolved_database_url)
    assert "transactions" in inspect(engine).get_table_names()


def _rules_migration():
    path = Path(financeiro.__file__).parent / "migrations" / "versions" / "0003_leitor_de_faturas.py"
    spec = importlib.util.spec_from_file_location("migration_0003", path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_default_rules_are_seeded(tmp_path):
    settings = _settings(tmp_path)
    command.upgrade(_config(settings), "0003")
    engine = create_engine(settings.resolved_database_url)
    with engine.connect() as connection:
        rows = connection.execute(
            text(
                "SELECT r.pattern, r.match_type, r.source, c.name FROM category_rules r "
                "JOIN categories c ON c.id = r.category_id"
            )
        ).all()
    default_rules = _rules_migration().DEFAULT_RULES
    assert len(rows) == len(default_rules) > 30
    assert ("UBER", "contains", "default", "Transporte") in rows
    assert ("99FOOD", "contains", "default", "Comida fora") in rows


def test_default_rules_skip_missing_categories(tmp_path):
    settings = _settings(tmp_path)
    config = _config(settings)
    command.upgrade(config, "0002")
    engine = create_engine(settings.resolved_database_url)
    with engine.begin() as connection:
        connection.execute(text("DELETE FROM categories WHERE name = 'Jogos'"))
    command.upgrade(config, "0003")
    with engine.connect() as connection:
        patterns = connection.execute(text("SELECT pattern FROM category_rules")).scalars().all()
    assert "NUUVEM" not in patterns
    assert "UBER" in patterns


def test_existing_data_goes_to_the_existing_user(tmp_path):
    settings = _settings(tmp_path)
    config = _config(settings)
    command.upgrade(config, "0003")
    engine = create_engine(settings.resolved_database_url)
    with engine.begin() as connection:
        connection.execute(
            text("INSERT INTO users (username, password_hash, session_version) VALUES ('Joana', 'x', 1)")
        )
        connection.execute(
            text(
                "INSERT INTO credit_cards (name, limit_cents, closing_day, due_day, archived) "
                "VALUES ('Inter', 100, 5, 12, false)"
            )
        )
        # Lançamento apontando para categoria (RESTRICT): recriar a tabela não pode travar nem perder dados.
        connection.execute(
            text(
                "INSERT INTO transactions (description, kind, amount_cents, date, category_id, bucket, "
                "payment_method, notes) SELECT 'Feira', 'expense', 100, '2026-10-01', id, 'needs', 'pix', '' "
                "FROM categories WHERE name = 'Mercado'"
            )
        )
    command.upgrade(config, "head")
    with engine.connect() as connection:
        user = connection.execute(text("SELECT id, username_key, is_admin, activated_at FROM users")).one()
        owners = {
            table: set(connection.execute(text(f"SELECT DISTINCT user_id FROM {table}")).scalars())  # noqa: S608
            for table in ("categories", "category_rules", "credit_cards", "transactions")
        }
    assert user.username_key == "joana"
    assert user.is_admin
    assert user.activated_at is not None
    assert all(found == {user.id} for found in owners.values()), owners


def test_fresh_database_keeps_no_ownerless_rows(tmp_path):
    settings = _settings(tmp_path)
    run_migrations(settings)
    engine = create_engine(settings.resolved_database_url)
    with engine.connect() as connection:
        counts = [
            connection.execute(text(f"SELECT count(*) FROM {table}")).scalar()  # noqa: S608
            for table in ("categories", "category_rules", "budget_settings")
        ]
    assert counts == [0, 0, 0]


def test_checks_survive_the_migration(tmp_path):
    settings = _settings(tmp_path)
    run_migrations(settings)
    engine = create_engine(settings.resolved_database_url)
    with engine.begin() as connection:
        connection.execute(
            text(
                "INSERT INTO users (username, username_key, password_hash, session_version, is_admin) "
                "VALUES ('a', 'a', 'x', 1, true)"
            )
        )
    with pytest.raises(IntegrityError), engine.begin() as connection:
        connection.execute(
            text(
                "INSERT INTO budget_settings (user_id, needs_pct, wants_pct, savings_pct) "
                "VALUES (1, 90, 30, 20)"
            )
        )


def _insert_rule(connection, user_id: int, pattern: str, category: str) -> None:
    connection.execute(
        text(
            "INSERT INTO category_rules (user_id, pattern, match_type, category_id, source) "
            "SELECT :user, :pattern, 'contains', id, 'learned' FROM categories "
            "WHERE user_id = :user AND name = :name"
        ),
        {"user": user_id, "pattern": pattern, "name": category},
    )


def test_existing_imports_become_card_invoices_and_rules_get_their_kind(tmp_path):
    settings = _settings(tmp_path)
    config = _config(settings)
    command.upgrade(config, "0004")
    engine = create_engine(settings.resolved_database_url)
    with engine.begin() as connection:
        for user_id, name in ((1, "ana"), (2, "bia"), (3, "caio")):
            connection.execute(
                text(
                    "INSERT INTO users (id, username, username_key, password_hash, session_version, "
                    "is_admin) VALUES (:id, :name, :name, 'x', 1, false)"
                ),
                {"id": user_id, "name": name},
            )
        categories = [
            (1, "Investimentos", "expense", "savings"),
            (1, "Salário", "income", None),
            (2, "Investimentos", "expense", "savings"),
            (3, "Mercado", "expense", "needs"),
        ]
        for user_id, name, kind, bucket in categories:
            connection.execute(
                text(
                    "INSERT INTO categories (user_id, name, icon, description, kind, default_bucket, "
                    "archived) VALUES (:user, :name, '', '', :kind, :bucket, false)"
                ),
                {"user": user_id, "name": name, "kind": kind, "bucket": bucket},
            )
        _insert_rule(connection, 1, "UBER", "Investimentos")
        _insert_rule(connection, 1, "EMPRESA", "Salário")
        _insert_rule(connection, 2, "DINHEIRO GUARDADO", "Investimentos")  # já tem: não duplica
        connection.execute(
            text(
                "INSERT INTO credit_cards (user_id, name, limit_cents, closing_day, due_day, archived) "
                "VALUES (1, 'Inter', 100, 5, 12, false)"
            )
        )
        connection.execute(
            text(
                "INSERT INTO invoice_imports (user_id, card_id, bank, due_date, total_cents) "
                "VALUES (1, 1, 'inter', '2026-10-12', 100)"
            )
        )
    command.upgrade(config, "head")
    with engine.connect() as connection:
        source = connection.execute(text("SELECT source FROM invoice_imports")).scalar_one()
        rules = set(
            connection.execute(text("SELECT user_id, pattern, match_type, kind FROM category_rules")).all()
        )
    assert source == "card_invoice"
    assert rules == {
        (1, "UBER", "contains", "expense"),
        (1, "EMPRESA", "contains", "income"),
        (1, "DINHEIRO GUARDADO", "contains", "expense"),
        (2, "DINHEIRO GUARDADO", "contains", "expense"),
    }


def test_new_skip_reasons_and_statement_rows_are_accepted(tmp_path):
    settings = _settings(tmp_path)
    run_migrations(settings)
    engine = create_engine(settings.resolved_database_url)
    with engine.begin() as connection:
        connection.execute(text(USER_ROW))
        connection.execute(
            text(
                "INSERT INTO invoice_imports (id, user_id, source, bank, period_start, period_end, "
                "total_cents) VALUES (1, 1, 'account_statement', 'nubank', '2026-10-01', '2026-10-27', 100)"
            )
        )
        connection.execute(
            text(
                "INSERT INTO invoice_lines (import_id, position, date, description, merchant_key, "
                "amount_cents, is_credit, status, skip_reason, payment_method) VALUES "
                "(1, 1, '2026-10-02', 'LOJA', 'LOJA', 100, false, 'skipped', 'already_imported', 'pix')"
            )
        )
    statement_without_period = (
        "INSERT INTO invoice_imports (user_id, source, bank, total_cents) "
        "VALUES (1, 'account_statement', 'nubank', 1)"
    )
    invoice_without_card = (
        "INSERT INTO invoice_imports (user_id, source, bank, due_date, total_cents) "
        "VALUES (1, 'card_invoice', 'inter', '2026-10-12', 1)"
    )
    for statement in (statement_without_period, invoice_without_card):
        with pytest.raises(IntegrityError), engine.begin() as connection:
            connection.execute(text(statement))


def test_existing_cards_get_the_payment_mark_and_payments_are_checked(tmp_path):
    settings = _settings(tmp_path)
    config = _config(settings)
    command.upgrade(config, "0005")
    engine = create_engine(settings.resolved_database_url)
    with engine.begin() as connection:
        connection.execute(text(USER_ROW))
        connection.execute(
            text(
                "INSERT INTO credit_cards (id, user_id, name, limit_cents, closing_day, due_day, archived) "
                "VALUES (1, 1, 'Inter', 100, 5, 12, false)"
            )
        )
    command.upgrade(config, "head")
    with engine.connect() as connection:
        since = connection.execute(text("SELECT payments_since FROM credit_cards")).scalar_one()
    assert since is not None
    payment = (
        "INSERT INTO card_payments (user_id, card_id, invoice_month, paid_on, amount_cents, source, line_id) "
        "VALUES (1, 1, '2026-10-01', '2026-10-10', {cents}, '{source}', {line})"
    )
    with engine.begin() as connection:
        connection.execute(text(payment.format(cents=100, source="manual", line="NULL")))
    for wrong in (
        payment.format(cents=0, source="manual", line="NULL"),
        payment.format(cents=100, source="manual", line=1),
    ):
        with pytest.raises(IntegrityError), engine.begin() as connection:
            connection.execute(text(wrong))


def test_every_notice_kind_is_accepted_after_the_migrations(tmp_path):
    """A CHECK de `kind` vem da migração: um tipo esquecido nela só falharia em produção."""
    settings = _settings(tmp_path)
    run_migrations(settings)
    engine = create_engine(settings.resolved_database_url)
    with engine.begin() as connection:
        connection.execute(text(USER_ROW))
        for kind in NoticeKind:
            connection.execute(
                text("INSERT INTO notices (user_id, kind, key, data) VALUES (1, :kind, :key, '{}')"),
                {"kind": kind.value, "key": f"teste:{kind.value}"},
            )
    with engine.connect() as connection:
        assert connection.execute(text("SELECT count(*) FROM notices")).scalar_one() == len(NoticeKind)


def test_existing_cards_are_paid_by_the_person(tmp_path):
    settings = _settings(tmp_path)
    config = _config(settings)
    command.upgrade(config, "0010")
    engine = create_engine(settings.resolved_database_url)
    with engine.begin() as connection:
        connection.execute(text(USER_ROW))
        connection.execute(
            text(
                "INSERT INTO credit_cards (id, user_id, name, limit_cents, closing_day, due_day, archived, "
                "payments_since) VALUES (1, 1, 'Inter', 100, 5, 12, false, '2026-10-01')"
            )
        )
    command.upgrade(config, "head")
    with engine.connect() as connection:
        assert connection.execute(text("SELECT paid_by_other FROM credit_cards")).scalar_one() == 0  # falso


def _imports_before_0012(tmp_path, dues: list[tuple[int, str]]):
    """Cartão (10, 17) com uma importação por (id, vencimento impresso); devolve as datas que a 0012 grava."""
    settings = _settings(tmp_path)
    config = _config(settings)
    command.upgrade(config, "0011")
    engine = create_engine(settings.resolved_database_url)
    with engine.begin() as connection:
        connection.execute(text(USER_ROW))
        connection.execute(
            text(
                "INSERT INTO credit_cards (id, user_id, name, limit_cents, closing_day, due_day, archived, "
                "payments_since, paid_by_other) "
                "VALUES (1, 1, 'Inter', 100, 10, 17, false, '2026-10-01', false)"
            )
        )
        for import_id, due in dues:
            connection.execute(
                text(
                    "INSERT INTO invoice_imports (id, user_id, card_id, source, bank, due_date, "
                    "total_cents, created_at) "
                    "VALUES (:id, 1, 1, 'card_invoice', 'inter', :due, 100, '2026-10-03 12:00:00')"
                ),
                {"id": import_id, "due": due},
            )
    command.upgrade(config, "head")
    with engine.connect() as connection:
        rows = connection.execute(
            text(
                "SELECT field, source, day, invoice_month, applied, hit, teaches, import_id, recorded_on "
                "FROM invoice_dates ORDER BY import_id"
            )
        ).all()
    return [tuple(str(value) for value in row) for row in rows]


def test_existing_invoice_imports_teach_their_due_date(tmp_path):
    # 12/10 fica com a fatura de outubro (prevista para 17/10, a mais perto), não com a de setembro.
    rows = _imports_before_0012(tmp_path, [(7, "2026-10-12")])
    assert rows == [("due", "printed", "2026-10-12", "2026-10-01", "0", "0", "1", "7", "2026-10-03")]


def test_an_imported_due_far_from_the_registered_day_does_not_teach(tmp_path):
    rows = _imports_before_0012(tmp_path, [(7, "2026-12-30")])  # 13 dias depois de 17/12
    assert rows == [("due", "printed", "2026-12-30", "2026-12-01", "0", "0", "0", "7", "2026-10-03")]


def test_two_imports_of_the_same_invoice_keep_the_first(tmp_path):
    rows = _imports_before_0012(tmp_path, [(7, "2026-11-17"), (8, "2026-11-20")])
    assert rows == [("due", "printed", "2026-11-17", "2026-11-01", "0", "0", "1", "7", "2026-10-03")]


def test_imported_dues_outside_the_years_the_app_accepts_are_skipped(tmp_path):
    """Um vencimento absurdo numa importação antiga não derruba o deploy: a 0012 só o usaria para ensinar."""
    assert _imports_before_0012(tmp_path, [(7, "9999-12-20"), (8, "2150-03-12"), (9, "1999-12-17")]) == []


# Cartões: vence no mês do fechamento, no seguinte, no dia 31 e no mesmo dia do fechamento.
CARDS_BEFORE_0012 = [
    (1, "Inter", 10, 17),
    (2, "PicPay", 26, 5),
    (3, "Trinta e um", 24, 31),
    (4, "Igual", 15, 15),
]
# Importações (id, dono gravado, cartão, vencimento impresso). A 16 foi gravada com outro dono.
IMPORTS_BEFORE_0012 = [
    (10, 1, 1, "2026-10-19"),  # outubro: vence sáb. 17/10, o banco imprime seg. 19/10
    (11, 1, 2, "2026-11-05"),  # outubro do PicPay, que vence no mês seguinte
    (12, 1, 2, "2026-12-04"),  # novembro, um dia antes do contrato
    (13, 1, 2, "2026-12-07"),  # outra importação de novembro: fica a primeira
    (14, 1, 3, "2027-03-01"),  # fevereiro: o dia 31 vira 28/02 (dom.), cobra 01/03
    (15, 1, 3, "2026-11-30"),  # novembro: o dia 31 vira 30/11
    (16, 2, 4, "2026-11-16"),  # outubro: vence dom. 15/11
    (17, 1, 1, "9999-12-20"),
    (18, 1, 3, "2027-01-10"),  # dezembro: 10 dias depois do dia 31, ainda ensina
    (19, 1, 4, "2000-01-01"),  # as pontas dos anos que o app aceita entram (longe do contrato, não ensinam)
    (20, 1, 4, "2100-12-31"),
]
# (importação, dono, cartão, fatura, dia, ensina): a linha é do dono do cartão.
COPIED_BY_0012 = [
    (10, 1, 1, "2026-10-01", "2026-10-19", True),
    (11, 1, 2, "2026-10-01", "2026-11-05", True),
    (12, 1, 2, "2026-11-01", "2026-12-04", True),
    (14, 1, 3, "2027-02-01", "2027-03-01", True),
    (15, 1, 3, "2026-11-01", "2026-11-30", True),
    (16, 1, 4, "2026-10-01", "2026-11-16", True),
    (18, 1, 3, "2026-12-01", "2027-01-10", True),
    (19, 1, 4, "1999-12-01", "2000-01-01", False),
    (20, 1, 4, "2100-12-01", "2100-12-31", False),
]


def fill_before_0012(connection) -> None:
    connection.execute(text(USER_ROW))
    connection.execute(
        text(
            "INSERT INTO users (id, username, username_key, password_hash, session_version, is_admin) "
            "VALUES (2, 'bia', 'bia', 'x', 1, false)"
        )
    )
    for card_id, name, closing_day, due_day in CARDS_BEFORE_0012:
        connection.execute(
            text(
                "INSERT INTO credit_cards (id, user_id, name, limit_cents, closing_day, due_day, archived, "
                "payments_since, paid_by_other) VALUES (:id, 1, :name, 100, :closing, :due, false, "
                "'2026-01-01', false)"
            ),
            {"id": card_id, "name": name, "closing": closing_day, "due": due_day},
        )
    for import_id, user_id, card_id, due in IMPORTS_BEFORE_0012:
        connection.execute(
            text(
                "INSERT INTO invoice_imports (id, user_id, card_id, source, bank, due_date, total_cents, "
                "created_at) VALUES (:id, :user, :card, 'card_invoice', 'inter', :due, 100, "
                "'2026-10-03 12:00:00')"
            ),
            {"id": import_id, "user": user_id, "card": card_id, "due": date.fromisoformat(due)},
        )


def copied_by_0012(connection) -> list[tuple]:
    rows = connection.execute(
        text(
            "SELECT import_id, user_id, card_id, invoice_month, day, teaches FROM invoice_dates "
            "ORDER BY import_id"
        )
    ).all()
    return [(row[0], row[1], row[2], str(row[3]), str(row[4]), bool(row[5])) for row in rows]


def test_existing_imports_of_every_kind_of_card_teach_their_own_invoice(tmp_path):
    settings = _settings(tmp_path)
    config = _config(settings)
    command.upgrade(config, "0011")
    engine = create_engine(settings.resolved_database_url)
    with engine.begin() as connection:
        fill_before_0012(connection)
    command.upgrade(config, "head")
    with engine.connect() as connection:
        assert copied_by_0012(connection) == COPIED_BY_0012


INSERT_TRANSACTION = text(
    "INSERT INTO transactions (user_id, description, kind, amount_cents, date, category_id, bucket, "
    "payment_method, card_id, notes, invoice_month, invoice_import_id) VALUES (1, 'Compra', 'expense', 100, "
    "'2026-10-05', 1, 'needs', :method, :card_id, '', :invoice_month, :import_id)"
)


def test_invoice_choice_only_on_card_purchases(tmp_path):
    """A fatura escolhida só existe em compra no cartão, e a marca da importação só com a fatura escolhida."""
    settings = _settings(tmp_path)
    run_migrations(settings)
    engine = create_engine(settings.resolved_database_url)
    on_card = {"method": "credit_card", "card_id": 1}
    with engine.begin() as connection:
        connection.execute(INSERT_TRANSACTION, on_card | {"invoice_month": "2026-11-01", "import_id": None})
    with pytest.raises(IntegrityError), engine.begin() as connection:
        off_card = {"method": "pix", "card_id": None, "invoice_month": "2026-11-01", "import_id": None}
        connection.execute(INSERT_TRANSACTION, off_card)
    with pytest.raises(IntegrityError), engine.begin() as connection:
        connection.execute(INSERT_TRANSACTION, on_card | {"invoice_month": None, "import_id": 1})


def test_0013_goes_down_and_up_again(tmp_path):
    settings = _settings(tmp_path)
    config = _config(settings)
    run_migrations(settings)
    command.downgrade(config, "0012")
    engine = create_engine(settings.resolved_database_url)

    def columns(table: str) -> set[str]:
        return {column["name"] for column in inspect(engine).get_columns(table)}

    assert "invoice_month" not in columns("transactions")
    assert "duplicate_of_id" not in columns("invoice_lines")
    command.upgrade(config, "head")
    assert {"invoice_month", "invoice_import_id"} <= columns("transactions")
    assert "duplicate_of_id" in columns("invoice_lines")


def test_existing_users_get_the_default_appearance(tmp_path):
    settings = _settings(tmp_path)
    config = _config(settings)
    command.upgrade(config, "0013")
    engine = create_engine(settings.resolved_database_url)
    with engine.begin() as connection:
        connection.execute(text(USER_ROW))
    command.upgrade(config, "head")
    with engine.connect() as connection:
        row = connection.execute(text("SELECT palette, theme_mode FROM users")).one()
        assert tuple(row) == ("cobre", "auto")


def test_every_appearance_is_accepted_after_the_migrations(tmp_path):
    """As CHECKs de palette e theme_mode vêm da 0014: um valor esquecido nela só falharia em produção."""
    settings = _settings(tmp_path)
    run_migrations(settings)
    engine = create_engine(settings.resolved_database_url)
    with engine.begin() as connection:
        connection.execute(text(USER_ROW))
    for palette in Palette:
        for mode in ThemeMode:
            with engine.begin() as connection:
                connection.execute(
                    text("UPDATE users SET palette = :palette, theme_mode = :mode"),
                    {"palette": palette.value, "mode": mode.value},
                )
                row = connection.execute(text("SELECT palette, theme_mode FROM users")).one()
                assert tuple(row) == (palette.value, mode.value)


BAD_APPEARANCE = ["UPDATE users SET palette = 'rosa'", "UPDATE users SET theme_mode = 'noite'"]


@pytest.mark.parametrize("update", BAD_APPEARANCE)
def test_unknown_appearance_values_are_refused_by_the_database(tmp_path, update):
    settings = _settings(tmp_path)
    run_migrations(settings)
    engine = create_engine(settings.resolved_database_url)
    with engine.begin() as connection:
        connection.execute(text(USER_ROW))
    with pytest.raises(IntegrityError), engine.begin() as connection:
        connection.execute(text(update))


def test_0014_goes_down_and_up_again(tmp_path):
    settings = _settings(tmp_path)
    config = _config(settings)
    run_migrations(settings)
    command.downgrade(config, "0013")
    engine = create_engine(settings.resolved_database_url)

    def columns() -> set[str]:
        return {column["name"] for column in inspect(engine).get_columns("users")}

    assert not {"palette", "theme_mode"} & columns()
    command.upgrade(config, "head")
    assert {"palette", "theme_mode"} <= columns()
