"""Dados inventados das contas de "quanto vai sobrar". Hoje é segunda, 30/11/2026."""

from datetime import date

from financeiro.deps import get_today

NOV_30 = date(2026, 11, 30)


def at(app, day: date) -> None:
    app.dependency_overrides[get_today] = lambda: day
