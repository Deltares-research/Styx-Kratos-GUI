"""The UDSM routes: the models of the libraries that come with Styx and those the user
added, for the material window (GET /api/udsm/library, /api/udsm/library.js), a library
the user adds from it (POST /api/udsm/libraries), and a library's bytes, for a deck the
browser downloads (GET /api/udsm/files/<name>)."""

from __future__ import annotations

import json

import pytest
from fastapi.testclient import TestClient

from backend.main import app
from core.model import udsm
from tests.fakes import udsm as fakes


@pytest.fixture
def client():
    with udsm.using([fakes.mohr_coulomb()]), TestClient(app) as c:
        yield c


def test_the_library_lists_each_model_with_its_parameters(client):
    answer = client.get("/api/udsm/library")

    assert answer.status_code == 200
    model = answer.json()["models"][0]
    assert model["id"] == "MohrCoulomb64:1" and model["name"] == "Mohr-Coulomb"
    assert model["parameters"][1] == {"name": "@n#_ur", "label": "ν_ur", "key": "nu_ur",
                                      "unit": "-", "quantity": "dimensionless"}
    assert answer.json()["problems"] == []


def test_the_page_loads_the_library_as_a_script(client):
    answer = client.get("/api/udsm/library.js")

    assert answer.status_code == 200
    assert answer.headers["content-type"].startswith("text/javascript")
    head, _, body = answer.text.partition(" = ")
    assert head == "App.UDSM_LIBRARY"
    assert json.loads(body.rstrip().rstrip(";")) == udsm.table()


def test_the_page_loads_the_library_before_the_soil_models(client):
    page = client.get("/").text
    assert page.index("/api/udsm/library.js") < page.index("/live/js/soil-models.js")


def test_a_library_file_is_served_by_its_name(client):
    answer = client.get("/api/udsm/files/MohrCoulomb64.dll")

    assert answer.status_code == 200
    assert answer.content == (udsm.FOLDER / "MohrCoulomb64.dll").read_bytes()


@pytest.mark.parametrize("name", ["Other.dll", "parser.py", "..%2Flibrary.py"])
def test_nothing_else_is_served(client, name):
    assert client.get(f"/api/udsm/files/{name}").status_code == 404


# ── A library of the user's own ─────────────────────────────────────────────

@pytest.fixture
def own(monkeypatch, tmp_path):
    folder = tmp_path / "own"
    fakes.read_as_mohr_coulomb(monkeypatch, folder)
    return folder


def on_this_computer() -> TestClient:
    return TestClient(app, base_url="http://127.0.0.1:8000", client=("127.0.0.1", 50000))


def add(client, name: str, data: bytes):
    return client.post("/api/udsm/libraries", files={"file": (name, data)})


def test_a_library_added_from_the_window_is_kept_and_listed(own):
    with on_this_computer() as c:
        answer = add(c, "Own.dll", b"library")

        assert answer.status_code == 200, answer.text
        body = answer.json()
        assert body["added"] == ["Own:1"]
        assert [(m["id"], m["own"]) for m in body["models"]] == \
            [("MohrCoulomb64:1", False), ("Own:1", True)]
        assert [m["id"] for m in c.get("/api/udsm/library").json()["models"]] == \
            ["MohrCoulomb64:1", "Own:1"]
        assert c.get("/api/udsm/files/Own.dll").content == b"library"


def test_a_library_that_cannot_be_used_is_refused_in_our_own_words(own):
    with on_this_computer() as c:
        answer = add(c, "Bad.dll", fakes.BROKEN)

    assert answer.status_code == 422
    assert answer.json()["detail"] == "Bad.dll cannot be read"


def test_only_a_browser_on_this_computer_adds_a_library(own):
    """Reading a library runs its code."""
    with TestClient(app) as c:
        answer = add(c, "Own.dll", b"library")

    assert answer.status_code == 403
    assert not own.exists()
