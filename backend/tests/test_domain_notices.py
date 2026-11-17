from datetime import date

import pytest

from financeiro.domain.notices import Moment, reminder_moment

DUE = date(2026, 11, 17)


@pytest.mark.parametrize(
    ("today", "moment"),
    [
        (date(2026, 11, 14), None),
        (date(2026, 11, 15), Moment.SOON),
        (date(2026, 11, 16), Moment.SOON),
        (date(2026, 11, 17), Moment.TODAY),
        (date(2026, 11, 18), Moment.OVERDUE),
    ],
)
def test_reminder_moment(today, moment):
    assert reminder_moment(DUE, today) == moment
