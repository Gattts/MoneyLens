import pytest

from financeiro.domain.enums import Palette, ThemeMode
from tests.conftest import PASSWORD, USERNAME

APPEARANCE_URL = "/api/auth/me/aparencia"


def test_me_starts_with_the_default_appearance(client):
    body = client.get("/api/auth/me").json()
    assert (body["palette"], body["theme_mode"]) == ("cobre", "auto")


def test_login_returns_the_saved_appearance(anon_client, user, db):
    user.palette, user.theme_mode = Palette.LENTE, ThemeMode.ESCURO
    db.commit()
    body = anon_client.post("/api/auth/login", json={"username": USERNAME, "password": PASSWORD}).json()
    assert (body["palette"], body["theme_mode"]) == ("lente", "escuro")


def test_saving_the_appearance_changes_only_my_account(client, other_client):
    response = client.put(APPEARANCE_URL, json={"palette": "pb", "theme_mode": "claro"})
    assert response.status_code == 200
    assert (response.json()["palette"], response.json()["theme_mode"]) == ("pb", "claro")
    assert client.get("/api/auth/me").json()["palette"] == "pb"
    assert other_client.get("/api/auth/me").json()["palette"] == "cobre"


@pytest.mark.parametrize(
    "body",
    [
        {"palette": "rosa", "theme_mode": "auto"},
        {"palette": "cobre", "theme_mode": "noite"},
        {"palette": "cobre"},
        {"palette": "cobre", "theme_mode": "auto", "extra": 1},
    ],
)
def test_invalid_appearance_is_rejected(client, body):
    assert client.put(APPEARANCE_URL, json=body).status_code == 422


def test_saving_the_appearance_requires_login(anon_client):
    response = anon_client.put(APPEARANCE_URL, json={"palette": "pb", "theme_mode": "claro"})
    assert response.status_code == 401
