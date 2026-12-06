"""Quanto vai sobrar até a véspera do próximo salário: GET /api/leftover e POST /api/account-balance."""

from datetime import date
from typing import Any

import pytest

from financeiro.domain.enums import PaymentSource
from financeiro.models import CardPayment, CreditCard
from tests.factories import create_card, create_category, create_recurring, create_transaction
from tests.leftover_samples import NOV_30, at, criterion, income_fixa, pix_fixa, save_balance


def _leftover(client) -> dict[str, Any]:
    response = client.get("/api/leftover")
    assert response.status_code == 200, response.text
    return response.json()


def _invoice(body: dict[str, Any], card: str) -> dict[str, Any]:
    [item] = [item for item in body["items"] if item["kind"] == "invoice" and item["name"] == card]
    return item


def _rows(body: dict[str, Any]) -> list[tuple[Any, ...]]:
    return [
        (item["date"], item["kind"], item["name"], item["amount_cents"], item["balance_after_cents"])
        for item in body["items"]
    ]


def _card_body(card: dict[str, Any], **changes: Any) -> dict[str, Any]:
    fields = ("name", "limit_cents", "closing_day", "due_day", "archived", "paid_by_other")
    return {field: card[field] for field in fields} | changes


def test_success_criterion(app, client):
    criterion(app, client)
    body = _leftover(client)
    assert (body["horizon"], body["today_cents"], body["end_cents"]) == ("2026-12-24", 60_000, -15_000)
    assert body["salary"] == {
        "description": "Salário",
        "amount_cents": 200_000,
        "next_date": "2026-12-25",
        "last_date": None,
    }
    assert body["balance"] == {"amount_cents": 60_000, "as_of": "2026-11-30", "stale": False}
    assert _rows(body) == [
        ("2026-12-07", "invoice", "PicPay", -30_000, 30_000),
        ("2026-12-10", "recurring", "Aluguel", -45_000, -15_000),
        ("2026-12-14", "invoice", "Inter", 0, -15_000),
    ]
    assert body["first_negative"] == {
        "date": "2026-12-10",
        "kind": "recurring",
        "name": "Aluguel",
        "balance_cents": -15_000,
    }
    assert (body["outflow_cents"], body["low"], body["low_threshold_cents"]) == (75_000, False, 20_000)


def test_income_before_the_salary_turns_short_into_low(app, client):
    data = criterion(app, client)
    create_transaction(
        client,
        data["income"]["id"],
        description="Freela",
        kind="income",
        amount_cents=20_000,
        date="2026-12-08",
        payment_method="pix",
    )
    body = _leftover(client)
    assert (body["end_cents"], body["first_negative"], body["low"]) == (5_000, None, True)


def test_saturday_due_date_is_charged_on_monday(app, client):
    data = criterion(app, client)
    picpay = _invoice(_leftover(client), "PicPay")
    assert (picpay["card_id"], picpay["invoice_month"], picpay["status"]) == (
        data["picpay"]["id"],
        "2026-11",
        "closed",
    )
    assert (picpay["due_date"], picpay["closing_date"], picpay["prepaid_cents"]) == (
        "2026-12-07",
        "2026-11-26",
        0,
    )
    assert picpay["paid_by_other"] is False


def test_open_invoice_fully_prepaid_enters_at_zero(app, client):
    criterion(app, client)
    inter = _invoice(_leftover(client), "Inter")
    assert (inter["date"], inter["amount_cents"], inter["status"]) == ("2026-12-14", 0, "open")
    assert (inter["prepaid_cents"], inter["closing_date"]) == (40_000, "2026-12-05")


def test_prepaid_open_invoice_with_a_pending_card_fixa(app, client):
    data = criterion(app, client)
    create_recurring(
        client,
        data["expense"]["id"],
        description="Streaming",
        amount_cents=3_000,
        day_of_month=1,
        payment_method="credit_card",
        card_id=data["inter"]["id"],
        start_month="2026-12",
    )
    body = _leftover(client)
    assert _invoice(body, "Inter")["amount_cents"] == -3_000
    assert "Streaming" not in [row[2] for row in _rows(body)]  # entra pela fatura, não como fixa


def test_pending_card_fixa_counts_in_its_closed_invoice(app, client):
    data = criterion(app, client)
    create_recurring(
        client,
        data["expense"]["id"],
        description="Nuvem",
        amount_cents=1_000,
        day_of_month=15,
        payment_method="credit_card",
        card_id=data["picpay"]["id"],
        start_month="2026-11",
    )
    assert _invoice(_leftover(client), "PicPay")["amount_cents"] == -31_000


def _nubank_with_netflix(app, client, db, start_month: str) -> tuple[dict[str, Any], dict[str, Any]]:
    """Hoje é 30/11 e o salário cai dia 25. O Nubank fecha dia 1 e vence dia 8, com o marco em 01/09.

    O Netflix, fixa de R$ 40,00 no dia 15, nunca foi confirmado.
    """
    at(app, NOV_30)
    income_fixa(client, "Salário", 200_000, 25)
    category = create_category(client)
    nubank = create_card(client, name="Nubank", closing_day=1, due_day=8)
    db.get(CreditCard, nubank["id"]).payments_since = date(2026, 9, 1)
    db.commit()
    on_card = {"payment_method": "credit_card", "card_id": nubank["id"]}
    netflix = {
        "description": "Netflix",
        "amount_cents": 4_000,
        "day_of_month": 15,
        "start_month": start_month,
    }
    create_recurring(client, category["id"], **netflix, **on_card)
    return category, on_card


def _nubank_invoices(client) -> list[tuple[str, int, str]]:
    items = [item for item in _leftover(client)["items"] if item["name"] == "Nubank"]
    return [(item["invoice_month"], item["amount_cents"], item["status"]) for item in items]


def test_old_pending_card_fixa_does_not_bring_back_paid_invoices(app, client, db):
    """O Netflix entrou como compra comum, e as faturas de outubro e novembro foram pagas inteiras."""
    category, on_card = _nubank_with_netflix(app, client, db, start_month="2026-09")
    for day, month, paid_on in (
        ("2026-09-15", "2026-10", "2026-10-08"),
        ("2026-10-15", "2026-11", "2026-11-08"),
    ):
        create_transaction(client, category["id"], amount_cents=4_000, date=day, **on_card)
        payment = {"invoice_month": month, "paid_on": paid_on, "amount_cents": 4_000}
        assert client.post(f"/api/cards/{on_card['card_id']}/payments", json=payment).status_code == 201
    assert _nubank_invoices(client) == [("2026-12", -4_000, "open")]


def test_invoice_paid_before_its_due_date_does_not_bring_back_the_card_fixa(app, client):
    """O PicPay fecha dia 26 e o banco cobra em 07/12. O Netflix de 15/11 entrou como compra comum.

    A fatura de novembro foi paga inteira em 28/11: a fixa que segue a confirmar não a traz de volta.
    """
    at(app, NOV_30)
    income_fixa(client, "Salário", 200_000, 25)
    category = create_category(client)
    picpay = create_card(client, name="PicPay", closing_day=26, due_day=5)
    on_card = {"payment_method": "credit_card", "card_id": picpay["id"]}
    netflix = {"description": "Netflix", "amount_cents": 4_000, "day_of_month": 15, "start_month": "2026-11"}
    create_recurring(client, category["id"], **netflix, **on_card)
    create_transaction(client, category["id"], amount_cents=4_000, date="2026-11-15", **on_card)
    payment = {"invoice_month": "2026-11", "paid_on": "2026-11-28", "amount_cents": 4_000}
    assert client.post(f"/api/cards/{picpay['id']}/payments", json=payment).status_code == 201
    assert [item["invoice_month"] for item in _leftover(client)["items"] if item["name"] == "PicPay"] == []


def test_closed_invoice_not_charged_yet_counts_its_only_card_fixa(app, client):
    """Cartão só de assinatura: o PicPay fecha dia 26, o banco cobra em 07/12; ninguém confirma o Netflix."""
    at(app, NOV_30)
    income_fixa(client, "Salário", 200_000, 25)
    category = create_category(client)
    picpay = create_card(client, name="PicPay", closing_day=26, due_day=5)
    on_card = {"payment_method": "credit_card", "card_id": picpay["id"]}
    netflix = {"description": "Netflix", "amount_cents": 4_000, "day_of_month": 15, "start_month": "2026-11"}
    create_recurring(client, category["id"], **netflix, **on_card)
    picpay_items = [item for item in _leftover(client)["items"] if item["name"] == "PicPay"]
    assert [(item["date"], item["invoice_month"], item["amount_cents"]) for item in picpay_items] == [
        ("2026-12-07", "2026-11", -4_000)
    ]


def test_unpaid_overdue_invoice_still_counts_its_pending_card_fixa(app, client, db):
    """Sem pagamento, a fixa a confirmar pode ser uma cobrança só não lançada: na dúvida, ela conta."""
    category, on_card = _nubank_with_netflix(app, client, db, start_month="2026-10")
    create_transaction(client, category["id"], amount_cents=10_000, date="2026-10-20", **on_card)
    assert _nubank_invoices(client) == [("2026-11", -14_000, "overdue"), ("2026-12", -4_000, "open")]


def test_overdue_invoice_enters_today_with_its_bank_due_date(app, client):
    criterion(app, client)
    at(app, date(2026, 12, 8))
    save_balance(client, 100_000, "2026-12-08")
    picpay = _invoice(_leftover(client), "PicPay")
    assert (picpay["date"], picpay["status"], picpay["due_date"]) == ("2026-12-08", "overdue", "2026-12-07")


def test_archived_card_with_an_unpaid_invoice_still_counts(app, client):
    data = criterion(app, client)
    archived = _card_body(data["picpay"], archived=True)
    assert client.put(f"/api/cards/{data['picpay']['id']}", json=archived).status_code == 200
    assert _invoice(_leftover(client), "PicPay")["amount_cents"] == -30_000


def test_card_of_another_person_carries_the_flag(app, client):
    data = criterion(app, client)
    shared = _card_body(data["picpay"], paid_by_other=True)
    assert client.put(f"/api/cards/{data['picpay']['id']}", json=shared).status_code == 200
    assert _invoice(_leftover(client), "PicPay")["paid_by_other"] is True


def _salary_internet_and_light(app, client) -> None:
    at(app, NOV_30)
    income_fixa(client, "Salário", 200_000, 25)
    pix_fixa(client, "Internet", 10_000, 20, "2026-11")
    pix_fixa(client, "Luz", 5_000, 28, "2026-11")


def test_fixas_up_to_the_balance_date_are_inside_and_late_ones_count_today(app, client):
    _salary_internet_and_light(app, client)
    save_balance(client, 100_000, "2026-11-20")  # a Internet de 20/11, do mesmo dia, já está no saldo
    assert [(item["date"], item["name"], item["amount_cents"]) for item in _leftover(client)["items"]] == [
        ("2026-11-30", "Luz", -5_000),  # 28/11, depois do saldo e ainda a confirmar: entra hoje
        ("2026-12-20", "Internet", -10_000),
    ]


def test_without_balance_only_fixas_from_today_on_and_numbers_are_null(app, client):
    _salary_internet_and_light(app, client)
    body = _leftover(client)
    assert [(item["date"], item["name"], item["balance_after_cents"]) for item in body["items"]] == [
        ("2026-12-20", "Internet", None)
    ]
    assert (body["balance"], body["today_cents"], body["end_cents"], body["first_negative"]) == (None,) * 4
    assert (body["low"], body["outflow_cents"], body["low_threshold_cents"]) == (False, 10_000, 20_000)


def test_income_fixa_before_the_salary_counts_on_its_date(app, client):
    at(app, NOV_30)
    income_fixa(client, "Salário", 200_000, 25)
    income_fixa(client, "Freela", 50_000, 15)
    save_balance(client, 1_000)
    assert _rows(_leftover(client)) == [("2026-12-15", "recurring", "Freela", 50_000, 51_000)]


def test_future_transaction_and_legacy_future_payment_are_items(app, client, db, user):
    data = criterion(app, client)
    create_transaction(
        client, data["expense"]["id"], description="Presente", amount_cents=10_000, date="2026-12-03"
    )
    create_transaction(  # de hoje, lançado depois do saldo: sai do saldo de hoje e não vira item
        client, data["expense"]["id"], description="Café", amount_cents=1_000, date="2026-11-30"
    )
    create_transaction(  # na véspera do salário, o último dia da conta
        client, data["expense"]["id"], description="Ceia", amount_cents=2_000, date="2026-12-24"
    )
    legacy = CardPayment(  # de antes da regra que recusa pagamento com data futura
        user_id=user.id,
        card_id=data["picpay"]["id"],
        invoice_month=date(2026, 11, 1),
        paid_on=date(2026, 12, 12),
        amount_cents=5_000,
        source=PaymentSource.MANUAL,
    )
    db.add(legacy)
    db.commit()
    body = _leftover(client)
    rows = [(item["date"], item["kind"], item["name"], item["amount_cents"]) for item in body["items"]]
    assert ("2026-12-03", "transaction", "Presente", -10_000) in rows
    assert ("2026-12-12", "payment", "PicPay", -5_000) in rows
    assert ("2026-12-24", "transaction", "Ceia", -2_000) in rows
    assert "Café" not in [row[2] for row in rows]
    assert _invoice(body, "PicPay")["amount_cents"] == -25_000
    assert body["today_cents"] == 59_000  # só o Café: o pagamento antigo sai na data dele, não hoje também


def test_paying_after_informing_the_balance_lowers_it(app, client):
    """Saldo informado de manhã; à tarde, a fatura do PicPay paga e marcada com a data de hoje."""
    data = criterion(app, client)
    payment = {"invoice_month": "2026-11", "paid_on": "2026-11-30", "amount_cents": 30_000}
    assert client.post(f"/api/cards/{data['picpay']['id']}/payments", json=payment).status_code == 201
    body = _leftover(client)
    assert (body["today_cents"], body["end_cents"]) == (30_000, -15_000)  # pagar não muda o que sobra


def test_invoice_paid_today_leaves_the_balance_once(app, client):
    """Saldo de ontem; a fatura do PicPay foi paga hoje: sai do saldo de hoje e não volta como item."""
    data = criterion(app, client)
    save_balance(client, 60_000, "2026-11-29")
    payment = {"invoice_month": "2026-11", "paid_on": "2026-11-30", "amount_cents": 30_000}
    assert client.post(f"/api/cards/{data['picpay']['id']}/payments", json=payment).status_code == 201
    body = _leftover(client)
    assert body["today_cents"] == 30_000
    assert _rows(body) == [
        ("2026-12-10", "recurring", "Aluguel", -45_000, -15_000),
        ("2026-12-14", "invoice", "Inter", 0, -15_000),
    ]


def test_invoice_due_before_the_card_mark_is_left_out(app, client):
    data = criterion(app, client)
    create_transaction(  # fatura de outubro: venceu em 05/11, antes do marco do cartão (30/11)
        client,
        data["expense"]["id"],
        amount_cents=12_000,
        date="2026-10-10",
        payment_method="credit_card",
        card_id=data["picpay"]["id"],
    )
    picpay = [item for item in _leftover(client)["items"] if item["name"] == "PicPay"]
    assert [(item["invoice_month"], item["amount_cents"]) for item in picpay] == [("2026-11", -30_000)]


def test_negative_balance_today(app, client):
    at(app, NOV_30)
    save_balance(client, -2_000)
    body = _leftover(client)
    assert body["first_negative"] == {
        "date": "2026-11-30",
        "kind": "balance",
        "name": None,
        "balance_cents": -2_000,
    }
    assert (body["today_cents"], body["end_cents"]) == (-2_000, -2_000)


def test_low_without_salary_and_at_the_exact_threshold(app, client):
    at(app, NOV_30)
    save_balance(client, 9_999)
    body = _leftover(client)
    assert (body["salary"], body["low"], body["low_threshold_cents"]) == (None, True, 10_000)
    save_balance(client, 10_000)
    assert _leftover(client)["low"] is False


def test_late_salary_enters_today_and_the_balance_is_not_stale_until_it_is_confirmed(app, client):
    """O de 25/11 atrasou: ele entra hoje, e o card não pede outro saldo antes de ele cair."""
    at(app, NOV_30)
    rule = income_fixa(client, "Salário", 200_000, 25, start="2026-10")
    assert client.post(f"/api/recurring/{rule['id']}/confirm", json={"month": "2026-10"}).status_code == 201
    save_balance(client, 10_000, "2026-11-24")
    body = _leftover(client)
    assert (body["horizon"], body["salary"]["last_date"], body["balance"]["stale"]) == (
        "2026-12-24",
        "2026-10-25",
        False,
    )
    assert _rows(body) == [("2026-11-30", "recurring", "Salário", 200_000, 210_000)]


def test_fixa_items_carry_the_rule_and_the_schedule_date(app, client):
    """O card confirma ali mesmo a fixa atrasada: precisa da regra e do dia da agenda."""
    at(app, NOV_30)
    rule = income_fixa(client, "Salário", 200_000, 25, start="2026-11")
    save_balance(client, 10_000, "2026-11-24")
    [item] = _leftover(client)["items"]
    assert (item["date"], item["rule_id"], item["scheduled_date"]) == ("2026-11-30", rule["id"], "2026-11-25")


def test_salary_confirmed_after_a_balance_of_the_same_day_asks_for_a_new_one(app, client):
    """O de 25/11 atrasou. Saldo de 30/11 informado de manhã; o salário caiu e foi confirmado à tarde."""
    at(app, NOV_30)
    rule = income_fixa(client, "Salário", 200_000, 25, start="2026-11")
    save_balance(client, 10_000)
    assert _leftover(client)["balance"]["stale"] is False
    confirm = {"month": "2026-11", "date": "2026-11-30"}
    assert client.post(f"/api/recurring/{rule['id']}/confirm", json=confirm).status_code == 201
    assert _leftover(client)["balance"]["stale"] is True
    save_balance(client, 210_000)  # o saldo novo, já com o salário
    assert _leftover(client)["balance"]["stale"] is False


def test_a_salary_confirmed_after_the_balance_counts_even_with_an_older_one_before_it(app, client):
    """Outubro confirmado antes do saldo de 30/11 e novembro, atrasado, depois: o card pede outro saldo."""
    at(app, NOV_30)
    rule = income_fixa(client, "Salário", 200_000, 25, start="2026-10")
    assert client.post(f"/api/recurring/{rule['id']}/confirm", json={"month": "2026-10"}).status_code == 201
    save_balance(client, 10_000)
    confirm = {"month": "2026-11", "date": "2026-11-25"}
    assert client.post(f"/api/recurring/{rule['id']}/confirm", json=confirm).status_code == 201
    assert _leftover(client)["balance"]["stale"] is True


def test_balance_of_a_past_day_saved_through_the_api_has_that_whole_day(app, client):
    """Em 30/11, o saldo do fim do dia 28/11: o Pix de 28/11 lançado depois já estava nele."""
    at(app, NOV_30)
    category = create_category(client)
    save_balance(client, 100_000, "2026-11-28")
    create_transaction(client, category["id"], amount_cents=1_000, date="2026-11-28")
    assert _leftover(client)["today_cents"] == 100_000


def test_late_salary_confirmed_with_the_real_date_enters_the_balance(app, client):
    """Saldo de 20/11; o salário do dia 25 caiu em 27/11 e foi confirmado com essa data.

    Ele entra no saldo de hoje, e só então o card pede outro saldo.
    """
    at(app, date(2026, 11, 25))
    rule = income_fixa(client, "Salário", 300_000, 25, start="2026-11")
    save_balance(client, 100_000, "2026-11-20")
    assert _leftover(client)["balance"]["stale"] is False
    at(app, date(2026, 11, 27))
    confirm = {"month": "2026-11", "date": "2026-11-27"}
    assert client.post(f"/api/recurring/{rule['id']}/confirm", json=confirm).status_code == 201
    body = _leftover(client)
    assert (body["today_cents"], body["salary"]["last_date"], body["balance"]["stale"]) == (
        400_000,
        "2026-11-27",
        True,
    )


def test_pending_until_today_lists_the_last_60_days(app, client):
    at(app, NOV_30)
    rule = pix_fixa(client, "Internet", 10_000, 28, "2026-09")
    picpay = create_card(client, name="PicPay", closing_day=26, due_day=5)
    streaming = create_category(client, name="Streaming")
    create_recurring(  # a fixa do cartão sai pela fatura, não pelo saldo: fica fora da lista
        client,
        streaming["id"],
        description="Streaming",
        amount_cents=3_000,
        day_of_month=28,
        payment_method="credit_card",
        card_id=picpay["id"],
        start_month="2026-09",
    )
    assert _leftover(client)["pending_until_today"] == [
        {"rule_id": rule["id"], "description": "Internet", "date": "2026-10-28", "amount_cents": -10_000},
        {"rule_id": rule["id"], "description": "Internet", "date": "2026-11-28", "amount_cents": -10_000},
    ]


def test_horizon_is_today_on_the_last_day_without_salary(app, client):
    at(app, NOV_30)
    pix_fixa(client, "Luz", 5_000, 30, "2026-11")
    category = create_category(client, name="Outros")
    create_transaction(
        client, category["id"], description="Pix de amanhã", amount_cents=1_000, date="2026-12-01"
    )
    save_balance(client, 50_000, "2026-11-29")
    body = _leftover(client)
    assert body["horizon"] == "2026-11-30"
    assert _rows(body) == [("2026-11-30", "recurring", "Luz", -5_000, 45_000)]


def test_on_salary_day_the_count_goes_to_the_next_one(app, client):
    """Hoje é dia do salário, ainda não confirmado: ele entra hoje, e a conta vai até a véspera do próximo."""
    at(app, date(2026, 12, 25))
    income_fixa(client, "Salário", 200_000, 25)
    save_balance(client, 10_000, "2026-12-24")
    body = _leftover(client)
    salary, balance = body["salary"], body["balance"]
    assert (body["horizon"], salary["next_date"], salary["last_date"], balance["stale"]) == (
        "2027-01-24",
        "2027-01-25",
        None,
        False,
    )
    assert _rows(body) == [("2026-12-25", "recurring", "Salário", 200_000, 210_000)]


def test_salary_confirmed_with_a_future_date_is_not_the_last_one(app, client):
    """Em 23/12, confirmou o de dezembro com a data de 25/12: o último salário até hoje é o de 25/11."""
    at(app, date(2026, 12, 23))
    rule = income_fixa(client, "Salário", 300_000, 25, start="2026-11")
    for month in ("2026-11", "2026-12"):
        confirmation = {"month": month, "date": f"{month}-25"}
        assert client.post(f"/api/recurring/{rule['id']}/confirm", json=confirmation).status_code == 201
    save_balance(client, 100_000, "2026-12-23")
    body = _leftover(client)
    assert (body["salary"]["last_date"], body["balance"]["stale"]) == ("2026-11-25", False)


def _card_with_purchase(client, name: str, days: tuple[int, int], cents: int, day: str) -> None:
    """Cartão com (fechamento, vencimento) em `days` e uma compra."""
    category = create_category(client, name=f"Compras {name}")
    card = create_card(client, name=name, closing_day=days[0], due_day=days[1])
    create_transaction(
        client, category["id"], amount_cents=cents, date=day, payment_method="credit_card", card_id=card["id"]
    )


def test_invoice_charged_on_the_salary_day_is_left_for_the_next_cycle(app, client):
    """O PicPay vence no sábado 05/12 e o banco cobra na segunda 07/12, dia do salário: fica fora da conta."""
    at(app, NOV_30)
    income_fixa(client, "Salário", 200_000, 7)
    _card_with_purchase(client, "PicPay", (26, 5), 30_000, "2026-11-10")
    body = _leftover(client)
    assert (body["horizon"], body["items"]) == ("2026-12-06", [])


def test_invoice_charged_on_the_eve_of_the_salary_is_inside(app, client):
    """O Inter vence no sábado 12/12 e o banco cobra na segunda 14/12, véspera do salário do dia 15."""
    at(app, NOV_30)
    income_fixa(client, "Salário", 200_000, 15)
    _card_with_purchase(client, "Inter", (5, 12), 40_000, "2026-11-20")
    body = _leftover(client)
    assert body["horizon"] == "2026-12-14"
    assert [(item["date"], item["name"], item["amount_cents"]) for item in body["items"]] == [
        ("2026-12-14", "Inter", -40_000)
    ]


def test_zero_is_not_negative(app, client):
    """Saldo de R$ 0,00 hoje, ou o saldo corrido que bate em R$ 0,00, ainda não falta: sobra pouco."""
    at(app, NOV_30)
    income_fixa(client, "Salário", 200_000, 25)
    save_balance(client, 0)
    body = _leftover(client)
    assert (body["today_cents"], body["first_negative"], body["low"]) == (0, None, True)
    pix_fixa(client, "Aluguel", 45_000, 10, "2026-12")
    save_balance(client, 45_000)
    body = _leftover(client)
    assert (body["end_cents"], body["first_negative"], body["low"]) == (0, None, True)


def test_salary_confirmed_early_is_not_counted_twice(app, client):
    """O salário do dia 25 caiu em 23/12: confirmado só com o mês e com o saldo depois, conta uma vez."""
    at(app, date(2026, 12, 23))
    rule = income_fixa(client, "Salário", 300_000, 25)
    pix_fixa(client, "Aluguel", 120_000, 10, "2026-12")
    assert client.post(f"/api/recurring/{rule['id']}/confirm", json={"month": "2026-12"}).status_code == 201
    save_balance(client, 500_000, "2026-12-23")  # já com o salário
    body = _leftover(client)
    assert body["horizon"] == "2027-01-24"
    assert _rows(body) == [("2027-01-10", "recurring", "Aluguel", -120_000, 380_000)]


def test_save_balance_accepts_negative_and_zero(app, client):
    at(app, NOV_30)
    assert save_balance(client, -10_000)["today_cents"] == -10_000
    assert save_balance(client, 0)["today_cents"] == 0


@pytest.mark.parametrize(
    ("body", "field", "message"),
    [
        ({"amount_cents": 1, "as_of": "2026-12-01"}, "as_of", "A data não pode ser depois de hoje."),
        ({"amount_cents": 1, "as_of": "2026-09-30"}, "as_of", "Use um saldo dos últimos 60 dias."),
    ],
)
def test_save_balance_refuses_bad_dates(app, client, body, field, message):
    at(app, NOV_30)
    response = client.post("/api/account-balance", json=body)
    assert response.status_code == 422
    assert response.json()["errors"] == [{"field": field, "message": message}]


def test_save_balance_accepts_exactly_60_days_and_refuses_extra_fields(app, client):
    at(app, NOV_30)
    assert save_balance(client, 1, "2026-10-01")["balance"]["as_of"] == "2026-10-01"
    extra = {"amount_cents": 1, "as_of": "2026-11-30", "x": 1}
    assert client.post("/api/account-balance", json=extra).status_code == 422


def test_save_balance_refuses_an_amount_beyond_the_limit(app, client):
    at(app, NOV_30)
    response = client.post(
        "/api/account-balance", json={"amount_cents": -100_000_000_001, "as_of": "2026-11-30"}
    )
    assert response.status_code == 422
    assert response.json()["errors"][0]["field"] == "amount_cents"


def test_latest_saved_balance_wins_even_with_an_older_date(app, client):
    at(app, NOV_30)
    save_balance(client, 50_000, "2026-11-30")
    assert save_balance(client, 40_000, "2026-11-20")["balance"]["amount_cents"] == 40_000
    assert _leftover(client)["balance"] == {"amount_cents": 40_000, "as_of": "2026-11-20", "stale": False}
