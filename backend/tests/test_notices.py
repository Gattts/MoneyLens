"""Avisos: uma linha por chave; fecha sozinho quando deixa de valer e volta, salvo se a pessoa fechou."""

import datetime as dt

import pytest
from sqlalchemy import func, select

from financeiro.domain.enums import NoticeClosing, NoticeKind
from financeiro.models import Notice
from financeiro.schemas.notices import NoticeData
from financeiro.services.notices import check
from financeiro.services.notices.store import WantedNotice, has_expired, insert_notice, sync_notices

NOW = dt.datetime(2026, 10, 27, 12, tzinfo=dt.UTC)
TODAY = dt.date(2026, 10, 27)
W = WantedNotice(
    NoticeKind.INVOICE_DUE_TODAY,
    "invoice:1:2026-11:today",
    NoticeData(card_name="Nubank", amount_cents=7_880),
)
OTHER = WantedNotice(
    NoticeKind.RECURRING_DUE_TODAY, "recurring:1:2026-11:today", NoticeData(description="Aluguel")
)


def _notices(db) -> list[Notice]:
    db.expire_all()
    return list(db.scalars(select(Notice).order_by(Notice.id)))


def _wanting(monkeypatch, *wanted: WantedNotice, user_id: int | None = None) -> None:
    def fake(session, owner, today):
        return list(wanted) if user_id is None or owner == user_id else []

    monkeypatch.setattr(check, "wanted_notices", fake)


def test_insert_notice_twice_keeps_one_row(db, user):
    values = {"user_id": user.id, "kind": W.kind, "key": W.key, "data": {}}
    assert insert_notice(db, values) is True
    assert insert_notice(db, values) is False
    assert db.scalar(select(func.count()).select_from(Notice)) == 1


def test_sync_creates_each_key_once(db, user):
    sync_notices(db, user.id, [W], NOW, TODAY)
    sync_notices(db, user.id, [W], NOW, TODAY)
    [notice] = _notices(db)
    assert (notice.kind, notice.key, notice.closed_at) == (W.kind, W.key, None)
    assert notice.data == {"card_name": "Nubank", "amount_cents": 7_880}


def test_sync_closes_notices_no_longer_wanted(db, user):
    sync_notices(db, user.id, [W], NOW, TODAY)
    sync_notices(db, user.id, [], NOW, TODAY)
    [notice] = _notices(db)
    assert notice.closed_at is not None
    assert notice.closed_reason == NoticeClosing.RESOLVED


def test_sync_reopens_an_auto_closed_notice_as_unread(db, user):
    sync_notices(db, user.id, [W], NOW, TODAY)
    _notices(db)[0].read_at = NOW
    sync_notices(db, user.id, [], NOW, TODAY)
    sync_notices(db, user.id, [W], NOW, TODAY)
    [notice] = _notices(db)
    assert notice.closed_at is None
    assert notice.read_at is None


def test_sync_never_reopens_a_dismissed_notice(db, user):
    sync_notices(db, user.id, [W], NOW, TODAY)
    notice = _notices(db)[0]
    notice.closed_reason, notice.closed_at = NoticeClosing.DISMISSED, NOW
    sync_notices(db, user.id, [W], NOW, TODAY)
    [notice] = _notices(db)
    assert notice.closed_at is not None


def test_sync_refreshes_the_data_of_an_open_notice(db, user):
    sync_notices(db, user.id, [W], NOW, TODAY)
    _notices(db)[0].read_at = NOW
    changed = WantedNotice(W.kind, W.key, NoticeData(card_name="Nubank", amount_cents=4_880))
    sync_notices(db, user.id, [changed], NOW, TODAY)
    [notice] = _notices(db)
    assert notice.data["amount_cents"] == 4_880
    assert notice.read_at is not None


def test_sync_ignores_other_users_notices(db, user, second_user):
    sync_notices(db, second_user.id, [W], NOW, TODAY)
    sync_notices(db, user.id, [], NOW, TODAY)
    [notice] = _notices(db)
    assert (notice.user_id, notice.closed_at) == (second_user.id, None)


def test_list_shows_open_first_and_counts_unread(client, monkeypatch):
    _wanting(monkeypatch, W, OTHER)
    client.get("/api/notices")
    _wanting(monkeypatch, OTHER)
    body = client.get("/api/notices").json()
    assert body["unread"] == 1
    assert [(item["kind"], item["closed_at"] is None) for item in body["items"]] == [
        ("recurring_due_today", True),
        ("invoice_due_today", False),
    ]
    assert body["items"][1]["data"]["card_name"] == "Nubank"


def test_read_marks_given_ids_or_all(client, monkeypatch):
    _wanting(monkeypatch, W, OTHER)
    items = client.get("/api/notices").json()["items"]
    assert client.post("/api/notices/read", json={"ids": [items[0]["id"]]}).json()["unread"] == 1
    assert client.post("/api/notices/read", json={}).json()["unread"] == 0


def test_close_dismisses_and_the_notice_never_comes_back(client, monkeypatch):
    _wanting(monkeypatch, W)
    [item] = client.get("/api/notices").json()["items"]
    closed = client.post(f"/api/notices/{item['id']}/close")
    assert closed.status_code == 200
    assert closed.json()["items"][0]["closed_at"] is not None
    body = client.get("/api/notices").json()
    assert body["unread"] == 0
    assert body["items"][0]["closed_at"] is not None


def test_close_unknown_notice_is_404(client):
    response = client.post("/api/notices/999/close")
    assert response.status_code == 404
    assert response.json()["detail"] == "Aviso não encontrado."


@pytest.mark.parametrize(
    ("kind", "data", "expired"),
    [
        (NoticeKind.PRICE_INCREASE, NoticeData(month=dt.date(2026, 9, 1)), True),
        (NoticeKind.PRICE_INCREASE, NoticeData(month=dt.date(2026, 10, 1)), False),
        (NoticeKind.NEW_RECURRING, NoticeData(months=[dt.date(2026, 7, 1), dt.date(2026, 8, 1)]), True),
        (NoticeKind.NEW_RECURRING, NoticeData(months=[dt.date(2026, 8, 1), dt.date(2026, 9, 1)]), False),
        (NoticeKind.INVOICE_OVERDUE, NoticeData(due_date=dt.date(2026, 1, 17)), False),
        (NoticeKind.INVOICE_DUE_TODAY, NoticeData(due_date=dt.date(2026, 10, 27)), False),
        (NoticeKind.INVOICE_DUE_TODAY, NoticeData(due_date=dt.date(2026, 10, 26)), True),
    ],
)
def test_has_expired(kind, data, expired):
    assert has_expired(kind, data, TODAY) is expired
