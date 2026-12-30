"""Leitura de uma frase de lançamento com os dados de quem está logado, sem gravar nada."""

import datetime as dt

from sqlalchemy import select
from sqlalchemy.orm import Session

from financeiro.domain.enums import Kind
from financeiro.domain.merchants import merchant_key
from financeiro.domain.quick_entry import CardRef, Draft, Past, complete, read_phrase
from financeiro.models import Category, CreditCard, Transaction
from financeiro.services.invoices.importer import load_rules

HISTORY_SIZE = 500  # para a categoria e a forma de pagamento da mesma descrição
RECENT_SIZE = 50  # para a forma de pagamento mais usada do tipo


def parse_for_user(session: Session, user_id: int, text: str, today: dt.date) -> Draft:
    """Lê a frase com os cartões ativos, o histórico e as regras da pessoa."""
    rows = session.execute(
        select(CreditCard.id, CreditCard.name)
        .where(CreditCard.user_id == user_id, CreditCard.archived.is_(False))
        .order_by(CreditCard.id)
    )
    cards = [CardRef(card_id, name) for card_id, name in rows]
    reading = read_phrase(text, today, cards)
    history = _past(session, user_id, today, HISTORY_SIZE)
    recent = _past(session, user_id, today, RECENT_SIZE, kind=reading.kind)
    return complete(reading, history, recent, load_rules(session, user_id), {card.id for card in cards})


def _past(session: Session, user_id: int, today: dt.date, size: int, kind: Kind | None = None) -> list[Past]:
    """Os lançamentos mais recentes até hoje, por data e depois pela ordem de criação.

    Parcelas e fixas com data futura não contam: ainda não aconteceram.
    """
    query = (
        select(
            Transaction.description,
            Transaction.kind,
            Transaction.category_id,
            Category.archived,
            Transaction.payment_method,
            Transaction.card_id,
        )
        .join(Category, Category.id == Transaction.category_id)
        .where(Transaction.user_id == user_id, Category.user_id == user_id, Transaction.date <= today)
        .order_by(Transaction.date.desc(), Transaction.id.desc())
        .limit(size)
    )
    if kind is not None:
        query = query.where(Transaction.kind == kind)
    return [
        Past(merchant_key(description), row_kind, category_id, not archived, method, card_id)
        for description, row_kind, category_id, archived, method, card_id in session.execute(query)
    ]
