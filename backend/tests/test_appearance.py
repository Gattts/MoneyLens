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


def _appearance(client) -> tuple[str, str]:
    body = client.get("/api/auth/me").json()
    return body["palette"], body["theme_mode"]


def test_saving_the_appearance_changes_only_my_account(client, other_client):
    response = client.put(APPEARANCE_URL, json={"palette": "pb", "theme_mode": "claro"})
    assert response.status_code == 200
    assert (response.json()["palette"], response.json()["theme_mode"]) == ("pb", "claro")
    assert _appearance(client) == ("pb", "claro")
    # A paleta e o modo: gravar um dos dois em todas as contas também é vazamento.
    assert _appearance(other_client) == ("cobre", "auto")


def test_the_other_account_saving_does_not_touch_mine(client, other_client):
    """A volta do caso de cima: agora quem grava é a segunda conta."""
    response = other_client.put(APPEARANCE_URL, json={"palette": "lente", "theme_mode": "escuro"})
    assert response.status_code == 200
    assert _appearance(other_client) == ("lente", "escuro")
    assert _appearance(client) == ("cobre", "auto")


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
