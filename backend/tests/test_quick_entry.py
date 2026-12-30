"""POST /api/transactions/parse: a frase lida com o histórico, as regras e os cartões de quem está logado."""

from types import SimpleNamespace

import pytest
from sqlalchemy import func, select

from financeiro.models import Transaction
from tests.factories import create_card, create_category, create_income_category, create_transaction
from tests.test_transactions import _errors

TODAY = "2026-12-29"  # uma terça
CARD_FIELDS = {"limit_cents": 300_000, "closing_day": 10, "due_day": 17}


def parse(client, text, today=TODAY):
    return client.post("/api/transactions/parse", json={"text": text, "today": today})


def archive_card(client, card_id: int, name: str) -> None:
    body = {"name": name, **CARD_FIELDS, "archived": True}
    assert client.put(f"/api/cards/{card_id}", json=body).status_code == 200


@pytest.fixture
def scenario(client, transport):
    """A pessoa da tabela da spec: Nubank e Inter, IFOOD em Comida fora, UBER em Transporte e o último
    Almoço no Nubank."""
    nubank, inter = create_card(client, name="Nubank"), create_card(client, name="Inter")
    food = create_category(client, name="Comida fora", icon="🍽️", default_bucket="wants")
    rule = {"pattern": "IFOOD", "match_type": "contains", "category_id": food["id"]}
    assert client.post("/api/category-rules", json=rule).status_code == 201
    create_transaction(
        client,
        food["id"],
        description="Almoço",
        date="2026-12-20",
        payment_method="credit_card",
        card_id=nubank["id"],
    )
    return SimpleNamespace(nubank=nubank["id"], inter=inter["id"], food=food, transport=transport["id"])


def test_reads_the_phrase_with_history_and_rules(client, scenario):
    assert parse(client, "gastei 32 no almoço").json() == {
        "description": "Almoço",
        "kind": "expense",
        "amount_cents": 3200,
        "installments": 1,
        "date": "2026-12-29",
        "payment_method": "credit_card",
        "card_id": scenario.nubank,
        "category_id": scenario.food["id"],
    }
    uber = parse(client, "uber 23,90 no pix").json()
    assert (uber["category_id"], uber["payment_method"], uber["card_id"]) == (scenario.transport, "pix", None)
    ifood = parse(client, "R$ 45,50 ifood sexta").json()
    assert (ifood["category_id"], ifood["date"], ifood["payment_method"], ifood["card_id"]) == (
        scenario.food["id"],
        "2026-12-25",
        "credit_card",
        scenario.nubank,
    )
    credit = parse(client, "gastei 50 no crédito").json()
    assert (credit["payment_method"], credit["card_id"]) == ("credit_card", None)


def test_archived_category_is_skipped(client, scenario):
    fields = {key: scenario.food[key] for key in ("name", "icon", "kind", "default_bucket")}
    response = client.put(f"/api/categories/{scenario.food['id']}", json=fields | {"archived": True})
    assert response.status_code == 200, response.text
    assert parse(client, "almoço 32").json()["category_id"] is None


def test_archived_card_does_not_match(client, scenario):
    archive_card(client, scenario.inter, "Inter")
    draft = parse(client, "tênis 300 no inter").json()
    assert draft["card_id"] != scenario.inter
    assert draft["description"] == "Tênis inter"


def test_income_never_goes_on_credit(client, scenario):
    create_income_category(client)
    draft = parse(client, "recebi 200 no nubank").json()
    assert (draft["kind"], draft["payment_method"], draft["card_id"], draft["description"]) == (
        "income",
        "pix",
        None,
        "Nubank",
    )


def test_default_pair_counts_only_valid_pairs(client, scenario):
    archive_card(client, scenario.nubank, "Nubank")
    draft = parse(client, "uber 20").json()
    assert (draft["payment_method"], draft["card_id"]) == ("pix", None)


def spent(client, category_id: int, description: str, date: str, method: str = "pix") -> None:
    create_transaction(client, category_id, description=description, date=date, payment_method=method)


def test_the_most_recent_same_description_wins(client, scenario):
    """Por data e, no mesmo dia, o criado por último, com outras descrições mais novas no meio."""
    market = create_category(client)
    spent(client, scenario.transport, "Padaria", "2026-12-01", "debit")
    spent(client, market["id"], "Padaria", "2026-12-15")
    spent(client, scenario.transport, "Feira", "2026-12-22", "debit")
    spent(client, market["id"], "Feira", "2026-12-22")
    spent(client, scenario.transport, "Uber", "2026-12-28")
    for text in ("padaria 12", "feira 30"):
        draft = parse(client, text).json()
        assert (draft["category_id"], draft["payment_method"]) == (market["id"], "pix"), text


def test_entries_dated_after_today_do_not_count(client, scenario):
    """Uma parcela ou uma fixa com data futura ainda não aconteceu: não ensina categoria nem pagamento."""
    gym = create_category(client, name="Academia")
    spent(client, scenario.transport, "Academia", "2026-12-10", "debit")
    spent(client, gym["id"], "Academia", "2027-01-10")
    draft = parse(client, "academia 100").json()
    assert (draft["category_id"], draft["payment_method"]) == (scenario.transport, "debit")


def test_the_default_pair_is_the_most_used_one_and_not_the_last(client, scenario):
    """Sem forma na frase nem histórico da descrição: a dupla mais usada nos últimos lançamentos do tipo."""
    spent(client, scenario.transport, "Cinema", "2026-12-24", "debit")
    spent(client, scenario.transport, "Teatro", "2026-12-24", "debit")
    spent(client, scenario.transport, "Show", "2026-12-26")
    draft = parse(client, "museu 20").json()
    assert (draft["payment_method"], draft["card_id"]) == ("debit", None)


def test_other_peoples_data_never_enter(client, other_client, scenario):
    others_card = create_card(other_client, name="Nubank")
    market = create_category(other_client, name="Feira")
    rule = {"pattern": "FEIRA", "match_type": "contains", "category_id": market["id"]}
    assert other_client.post("/api/category-rules", json=rule).status_code == 201
    create_transaction(other_client, market["id"], description="Feira", date="2026-12-20")
    draft = parse(client, "feira 10 no nubank").json()
    assert (draft["card_id"], draft["category_id"]) == (scenario.nubank, None)
    assert draft["card_id"] != others_card["id"]


def test_other_peoples_cards_never_enter(client, other_client, scenario):
    """Um cartão que só a outra pessoa tem não é lido: o nome fica na descrição, e vale o histórico."""
    others_card = create_card(other_client, name="Picpay")
    draft = parse(client, "uber 20 no picpay").json()
    assert draft["card_id"] != others_card["id"]
    assert (draft["description"], draft["payment_method"], draft["card_id"]) == (
        "Uber picpay",
        "credit_card",
        scenario.nubank,
    )


def test_requires_login(anon_client):
    assert parse(anon_client, "almoço 32").status_code == 401


@pytest.mark.parametrize(
    ("body", "field"),
    [
        ({"text": "", "today": TODAY}, "text"),
        ({"text": "   ", "today": TODAY}, "text"),
        ({"text": "a" * 201, "today": TODAY}, "text"),
        ({"text": "almoço 32", "today": "2026-02-30"}, "today"),
        ({"text": "almoço 32", "today": "1999-12-31"}, "today"),
        ({"text": "almoço 32"}, "today"),
    ],
)
def test_rejects_bad_text_and_date(client, body, field):
    assert field in _errors(client.post("/api/transactions/parse", json=body))


def test_accepts_200_letters(client):
    assert parse(client, "a" * 200).status_code == 200


def test_saves_nothing(client, db, scenario):
    def count() -> int:
        return db.scalar(select(func.count()).select_from(Transaction))

    before = count()
    for text in ("gastei 32 no almoço", "tênis 300 em 3x no inter", "recebi 200"):
        assert parse(client, text).status_code == 200
    assert count() == before
