"""Dados inventados das contas de "quanto vai sobrar". Hoje é segunda, 30/11/2026."""

from datetime import date
from typing import Any

from financeiro.deps import get_today
from tests.factories import (
    create_card,
    create_category,
    create_income_category,
    create_recurring,
    create_transaction,
)

NOV_30 = date(2026, 11, 30)


def at(app, day: date) -> None:
    app.dependency_overrides[get_today] = lambda: day


def income_fixa(client, description: str, cents: int, day: int, start: str = "2026-12") -> dict[str, Any]:
    category = create_income_category(client, name=f"Receita {description}")
    return create_recurring(
        client,
        category["id"],
        description=description,
        kind="income",
        amount_cents=cents,
        day_of_month=day,
        payment_method="transfer",
        start_month=start,
    )


def pix_fixa(client, description: str, cents: int, day: int, start: str) -> dict[str, Any]:
    category = create_category(client, name=f"Conta {description}")
    return create_recurring(
        client,
        category["id"],
        description=description,
        amount_cents=cents,
        day_of_month=day,
        payment_method="pix",
        start_month=start,
    )


def save_balance(client, cents: int, as_of: str = "2026-11-30") -> dict[str, Any]:
    response = client.post("/api/account-balance", json={"amount_cents": cents, "as_of": as_of})
    assert response.status_code == 201, response.text
    return response.json()


def criterion(app, client) -> dict[str, Any]:
    """O critério de sucesso da spec.

    Hoje é 30/11. O salário (fixa de R$ 2.000,00) cai no dia 25; o saldo em 30/11 é R$ 600,00. Até o salário:
    - a fatura de novembro do PicPay, R$ 300,00 sem pagamento (vence sábado 05/12; o banco cobra em 07/12);
    - a fixa Aluguel, R$ 450,00 por Pix, no dia 10;
    - a fatura aberta do Inter, que fecha em 05/12, com R$ 400,00 de compras e R$ 400,00 antecipados em 27/11.
    """
    at(app, NOV_30)
    income_fixa(client, "Salário", 200_000, 25)
    expense = create_category(client)
    create_recurring(
        client,
        expense["id"],
        description="Aluguel",
        amount_cents=45_000,
        day_of_month=10,
        payment_method="pix",
        start_month="2026-12",
    )
    picpay = create_card(client, name="PicPay", closing_day=26, due_day=5)
    inter = create_card(client, name="Inter", closing_day=5, due_day=12)
    for card, cents, day in ((picpay, 30_000, "2026-11-10"), (inter, 40_000, "2026-11-20")):
        create_transaction(
            client,
            expense["id"],
            amount_cents=cents,
            date=day,
            payment_method="credit_card",
            card_id=card["id"],
        )
    prepayment = {"invoice_month": "2026-12", "paid_on": "2026-11-27", "amount_cents": 40_000}
    assert client.post(f"/api/cards/{inter['id']}/payments", json=prepayment).status_code == 201
    save_balance(client, 60_000)
    income = create_income_category(client, name="Outras receitas")
    return {"picpay": picpay, "inter": inter, "income": income, "expense": expense}
