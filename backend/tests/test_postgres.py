"""Migrações e proteções no PostgreSQL (o banco do Supabase). Rodam só com FIN_TEST_DATABASE_URL definido."""

import pytest
from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from sqlalchemy import Engine, create_engine, text
from sqlalchemy.exc import ProgrammingError

from financeiro.cli import run_migrations
from financeiro.config import Settings, normalize_database_url
from financeiro.domain.enums import NoticeKind, Palette, ThemeMode
from financeiro.models import Base
from tests.conftest import TEST_DATABASE_URL
from tests.test_migrations import COPIED_BY_0012, USER_ROW, _config, copied_by_0012, fill_before_0012

pytestmark = pytest.mark.skipif(
    not TEST_DATABASE_URL or "postgres" not in TEST_DATABASE_URL,
    reason="defina FIN_TEST_DATABASE_URL com um Postgres para rodar",
)

TABLES = [*Base.metadata.tables, "alembic_version"]


@pytest.fixture
def migrated(tmp_path) -> Engine:
    """Schema limpo com os papéis e privilégios padrão do Supabase, e as migrações aplicadas."""
    assert TEST_DATABASE_URL is not None
    engine = create_engine(normalize_database_url(TEST_DATABASE_URL))
    with engine.begin() as connection:
        connection.execute(text("DROP SCHEMA public CASCADE; CREATE SCHEMA public"))
        for role in ("anon", "authenticated"):
            create = f"CREATE ROLE {role} NOLOGIN"
            connection.execute(
                text(f"DO $$ BEGIN {create}; EXCEPTION WHEN duplicate_object THEN NULL; END $$")
            )
        # No Supabase, toda tabela nova em public nasce acessível a anon/authenticated pela Data API.
        connection.execute(text("GRANT USAGE ON SCHEMA public TO anon, authenticated"))
        connection.execute(
            text("ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated")
        )
    run_migrations(Settings(_env_file=None, data_dir=tmp_path, database_url=TEST_DATABASE_URL))
    yield engine
    engine.dispose()


def test_migrations_match_the_models_on_postgres(migrated):
    with migrated.connect() as connection:
        assert compare_metadata(MigrationContext.configure(connection), Base.metadata) == []
        assert (
            connection.execute(text("SELECT count(*) FROM categories")).scalar() == 0
        )  # banco novo: sem dono, sem dados


def test_every_table_has_row_level_security(migrated):
    with migrated.connect() as connection:
        query = text("SELECT relname, relrowsecurity FROM pg_class WHERE relname = ANY(:names)")
        rows = connection.execute(query, {"names": TABLES}).all()
    assert dict(rows) == dict.fromkeys(TABLES, True)


@pytest.mark.parametrize("role", ["anon", "authenticated"])
def test_public_api_roles_cannot_read_financial_data(migrated, role):
    with migrated.connect() as connection:
        connection.execute(text(f"SET ROLE {role}"))
        with pytest.raises(ProgrammingError, match="permission denied"):
            connection.execute(text("SELECT * FROM transactions"))


def test_every_notice_kind_is_accepted_on_postgres(migrated):
    with migrated.begin() as connection:
        connection.execute(text(USER_ROW))
        for kind in NoticeKind:
            connection.execute(
                text("INSERT INTO notices (user_id, kind, key, data) VALUES (1, :kind, :key, '{}')"),
                {"kind": kind.value, "key": f"teste:{kind.value}"},
            )
    with migrated.connect() as connection:
        assert connection.execute(text("SELECT count(*) FROM notices")).scalar_one() == len(NoticeKind)


def test_every_appearance_is_accepted_on_postgres(migrated):
    with migrated.begin() as connection:
        connection.execute(text(USER_ROW))
        for palette in Palette:
            for mode in ThemeMode:
                connection.execute(
                    text("UPDATE users SET palette = :palette, theme_mode = :mode"),
                    {"palette": palette.value, "mode": mode.value},
                )
                row = connection.execute(text("SELECT palette, theme_mode FROM users")).one()
                assert tuple(row) == (palette.value, mode.value)


def test_the_0012_copy_of_imported_dues_on_postgres(tmp_path):
    """A mesma cópia de test_migrations, no Postgres: dias, datas e o dono do cartão."""
    assert TEST_DATABASE_URL is not None
    engine = create_engine(normalize_database_url(TEST_DATABASE_URL))
    with engine.begin() as connection:
        connection.execute(text("DROP SCHEMA public CASCADE; CREATE SCHEMA public"))
    config = _config(Settings(_env_file=None, data_dir=tmp_path, database_url=TEST_DATABASE_URL))
    command.upgrade(config, "0011")
    with engine.begin() as connection:
        fill_before_0012(connection)
    command.upgrade(config, "head")
    with engine.connect() as connection:
        assert copied_by_0012(connection) == COPIED_BY_0012
    engine.dispose()
