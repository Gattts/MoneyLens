"""Detecções de cobrança: duplicada, assinatura que subiu e cobrança nova que se repete."""

from datetime import date
from itertools import count
from typing import Any

from financeiro.domain.charges import Charge, find_duplicates, find_new_recurring, find_price_increases
from financeiro.domain.enums import Bucket, PaymentMethod

NOVEMBER = date(2026, 11, 1)
DECEMBER = date(2026, 12, 1)
_ids = count(1)


def charge(**overrides: Any) -> Charge:
    values: dict[str, Any] = {
        "id": next(_ids),
        "date": date(2026, 11, 10),
        "description": "UBER *TRIP",
        "amount_cents": 2_390,
        "category_id": 1,
        "bucket": Bucket.NEEDS,
        "payment_method": PaymentMethod.CREDIT_CARD,
        "card_id": 1,
        "card_name": "Nubank",
        "recurring_rule_id": None,
        "installment_group": None,
    }
    return Charge(**(values | overrides))


def monthly(*amounts: int, description: str = "Streaming", **overrides: Any) -> list[Charge]:
    """Uma cobrança por mês, de setembro a novembro, no dia 5."""
    days = [date(2026, 9, 5), date(2026, 10, 5), date(2026, 11, 5)]
    return [
        charge(date=day, amount_cents=amount, description=description, **overrides)
        for day, amount in zip(days, amounts, strict=True)
    ]


def test_same_merchant_and_value_on_the_same_day_is_a_duplicate():
    first, second = charge(date=date(2026, 11, 10)), charge(date=date(2026, 11, 10))
    assert find_duplicates([second, first]) == [(first, second)]


def test_same_value_on_the_next_day_is_not_a_duplicate():
    # Corridas de mesmo valor em dias seguidos são rotina, não cobrança dobrada.
    assert find_duplicates([charge(date=date(2026, 11, 10)), charge(date=date(2026, 11, 11))]) == []
    assert find_duplicates([charge(date=date(2026, 10, 31)), charge(date=date(2026, 11, 1))]) == []


def test_different_value_is_not_a_duplicate():
    assert find_duplicates([charge(), charge(amount_cents=2_391)]) == []


def test_installments_of_the_same_purchase_never_pair():
    assert find_duplicates([charge(installment_group="abc"), charge(installment_group="abc")]) == []


def test_merchant_ignores_case_and_accents():
    first = charge(description="Padaria São João")
    second = charge(description="PADARIA SAO JOAO")
    assert find_duplicates([first, second]) == [(first, second)]


def test_price_increase_needs_five_percent_and_one_real():
    rising = monthly(3_990, 3_990, 4_490)
    [increase] = find_price_increases(rising, NOVEMBER)
    assert (increase.previous, increase.current) == (rising[1], rising[2])
    assert find_price_increases(monthly(3_990, 3_990, 4_150), NOVEMBER) == []
    assert find_price_increases(monthly(1_000, 1_000, 1_060), NOVEMBER) == []


def test_unstable_previous_months_do_not_count():
    assert find_price_increases(monthly(3_000, 3_990, 4_490), NOVEMBER) == []


def test_price_drop_is_not_an_increase():
    assert find_price_increases(monthly(4_490, 4_490, 3_990), NOVEMBER) == []


def test_two_charges_this_month_are_not_an_increase():
    extra = charge(date=date(2026, 11, 20), description="Streaming", amount_cents=4_490)
    assert find_price_increases([*monthly(3_990, 3_990, 4_490), extra], NOVEMBER) == []


def test_three_months_in_a_row_is_a_new_recurring():
    charges = monthly(2_190, 2_190, 2_190, description="Spotify")
    assert find_new_recurring(charges, NOVEMBER, set()) == [tuple(charges)]


def test_two_months_are_not_enough():
    assert find_new_recurring(monthly(2_190, 2_190, 2_190)[1:], NOVEMBER, set()) == []


def test_more_than_one_charge_in_a_month_does_not_count():
    extra = charge(date=date(2026, 10, 20), description="Streaming", amount_cents=2_190)
    assert find_new_recurring([*monthly(2_190, 2_190, 2_190), extra], NOVEMBER, set()) == []


def test_values_more_than_ten_percent_apart_are_not_recurring():
    assert find_new_recurring(monthly(2_000, 2_000, 2_300), NOVEMBER, set()) == []


def test_charge_from_a_fixa_or_merchant_with_a_fixa_is_not_new():
    spotify = monthly(2_190, 2_190, 2_190, description="Spotify")
    from_rule = [*spotify[:2], charge(date=date(2026, 11, 5), description="Spotify", recurring_rule_id=7)]
    assert find_new_recurring(from_rule, NOVEMBER, set()) == []
    assert find_new_recurring(spotify, NOVEMBER, {"SPOTIFY"}) == []


def test_installments_never_count_as_recurring():
    installments = monthly(5_000, 5_000, 5_000, installment_group="abc")
    assert find_new_recurring(installments, NOVEMBER, set()) == []
    assert find_price_increases(monthly(5_000, 5_000, 6_000, installment_group="abc"), NOVEMBER) == []


def test_new_recurring_still_counts_before_this_months_charge():
    charges = monthly(2_190, 2_190, 2_190, description="Spotify")  # set, out, nov
    assert find_new_recurring(charges, DECEMBER, set()) == [tuple(charges)]


def test_new_recurring_needs_a_charge_this_month_or_the_last():
    charges = monthly(2_190, 2_190, 2_190, description="Spotify")
    assert find_new_recurring(charges, date(2027, 1, 1), set()) == []
