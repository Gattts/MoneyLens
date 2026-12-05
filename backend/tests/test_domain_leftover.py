"""A conta da projeção: ordem dos itens, saldo corrido, primeiro negativo e "pouco"."""

from datetime import date

from financeiro.domain.leftover import Item, LeftoverKind, Negative, is_low, low_threshold_cents, ordered, run

TODAY = date(2026, 11, 30)
DEC_10 = date(2026, 12, 10)


def test_items_go_by_date_with_outflows_first_then_name():
    items = [
        Item(DEC_10, LeftoverKind.TRANSACTION, "Freela", 100),
        Item(DEC_10, LeftoverKind.RECURRING, "Conta", -10),
        Item(DEC_10, LeftoverKind.RECURRING, "aluguel", -50),
        Item(date(2026, 12, 1), LeftoverKind.TRANSACTION, "Zebra", 5),
    ]
    # O casefold põe "aluguel" antes de "Conta"; a entrada do mesmo dia vem depois das saídas.
    assert [item.name for item in ordered(items)] == ["Zebra", "aluguel", "Conta", "Freela"]


def test_running_balance_and_first_negative_with_the_balance_right_after_it():
    rent = Item(DEC_10, LeftoverKind.RECURRING, "Aluguel", -45_000)
    items = [
        Item(date(2026, 12, 7), LeftoverKind.INVOICE, "PicPay", -30_000),
        rent,
        Item(date(2026, 12, 14), LeftoverKind.INVOICE, "Inter", 0),
    ]
    result = run(TODAY, 60_000, items)
    assert (result.balances, result.end_cents) == ([30_000, -15_000, -15_000], -15_000)
    assert result.first_negative == Negative(DEC_10, LeftoverKind.RECURRING, "Aluguel", -15_000, rent)


def test_negative_today_is_the_first_negative():
    result = run(TODAY, -2_000, [Item(DEC_10, LeftoverKind.TRANSACTION, "Freela", 5_000)])
    assert result.first_negative == Negative(TODAY, LeftoverKind.BALANCE, None, -2_000, None)
    assert result.end_cents == 3_000


def test_low_threshold_is_ten_percent_rounded_down():
    assert low_threshold_cents(200_005) == 20_000
    assert low_threshold_cents(200_009) == 20_000  # piso, não arredondamento
    assert low_threshold_cents(None) == 10_000


def test_end_equal_to_the_threshold_is_not_low():
    assert is_low(19_999, 20_000, None)
    assert not is_low(20_000, 20_000, None)
    assert not is_low(5_000, 20_000, Negative(TODAY, LeftoverKind.BALANCE, None, -1, None))  # já é "faltar"


def test_no_items_ends_at_today():
    result = run(TODAY, 5_000, [])
    assert (result.balances, result.end_cents, result.first_negative) == ([], 5_000, None)
