"""Deleting custom parts must never leave the stored project invalid.

Both delete routes used to mutate the stored project in place and skip validation. A
stage that still named the deleted part then made every later validated edit -- layers,
materials, structures, stages -- fail with 422 "stage ... names no such part", and the
only way out was a reset (plan/active/full-test-and-validation-plan.md, finding F3).

The policy pinned here:

* a part a **stage** names is deleted, and every stage that switched it stops naming it:
  a part deactivated in a stage can always be deleted, and the project stays valid;
* a part the **mesh settings** name (`body_sizes`) is deleted, and its size entry goes
  with it: a size is a property *of* that part and means nothing without it.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from backend.main import app


@pytest.fixture
def client():
    with TestClient(app) as c:
        c.post("/api/project/reset")
        yield c
        c.post("/api/project/reset")


def _box(client, origin=(0, 0, 0), label="Box") -> str:
    response = client.post("/api/geometry/create", json={
        "kind": "box", "origin": list(origin), "size": [1, 1, 1], "label": label,
    })
    assert response.status_code == 200, response.text
    return response.json()["parts"][0]["key"]


def _stage_naming(client, key: str) -> None:
    response = client.patch("/api/project/stages", json={"stages": [
        {"id": "initial", "name": "Initial stage"},
        {"id": "dig_1", "name": "Dig", "parent": "initial", "deactivate": [key]},
    ]})
    assert response.status_code == 200, response.text


def _layers_patch_still_works(client) -> None:
    layers = client.get("/api/project").json()["layers"]
    response = client.patch("/api/project/layers", json={"layers": layers})
    assert response.status_code == 200, response.text


def _staged_keys(client) -> set[str]:
    return {key for stage in client.get("/api/project").json()["stages"]
            for key in stage["activate"] + stage["deactivate"]}


def test_deleting_a_part_a_stage_deactivates_takes_it_out_of_the_stage(client):
    key = _box(client)
    _stage_naming(client, key)

    response = client.delete(f"/api/geometry/parts/{key}")

    assert response.status_code == 200, response.text
    assert key not in [p["key"] for p in client.get("/api/project").json()["custom_parts"]]
    assert key not in _staged_keys(client)
    _layers_patch_still_works(client)


def test_clearing_custom_parts_a_stage_names_takes_them_out_of_the_stage(client):
    key = _box(client)
    _box(client, origin=(5, 5, 0), label="Other")
    _stage_naming(client, key)

    response = client.delete("/api/project/custom_parts")

    assert response.status_code == 200, response.text
    assert client.get("/api/project").json()["custom_parts"] == []
    assert key not in _staged_keys(client)
    _layers_patch_still_works(client)


def test_a_part_freed_from_its_stages_can_then_be_deleted(client):
    key = _box(client)
    _stage_naming(client, key)
    client.patch("/api/project/stages", json={"stages": []})

    assert client.delete(f"/api/geometry/parts/{key}").status_code == 200
    _layers_patch_still_works(client)


def test_deleting_a_part_drops_its_mesh_size(client):
    key = _box(client)
    kept = _box(client, origin=(5, 5, 0), label="Other")
    project = client.get("/api/project").json()
    project["mesh"]["body_sizes"] = {key: 0.5, kept: 0.7}
    assert client.put("/api/project", json=project).status_code == 200

    assert client.delete(f"/api/geometry/parts/{key}").status_code == 200

    sizes = client.get("/api/project").json()["mesh"]["body_sizes"]
    assert sizes == {kept: 0.7}


def test_clearing_custom_parts_drops_their_mesh_sizes_only(client):
    project = client.get("/api/project").json()
    soil = project["soil_body_keys"][0]
    key = _box(client)
    project = client.get("/api/project").json()
    project["mesh"]["body_sizes"] = {key: 0.5, soil: 1.5}
    assert client.put("/api/project", json=project).status_code == 200

    assert client.delete("/api/project/custom_parts").status_code == 200

    assert client.get("/api/project").json()["mesh"]["body_sizes"] == {soil: 1.5}


def test_the_stored_project_is_valid_after_every_delete(client):
    """The store must only ever hold a project that validates; whatever a delete leaves
    behind is checked the same way a PUT would be."""
    from backend import store
    from core.model.schemas import Project

    first = _box(client)
    _box(client, origin=(5, 5, 0), label="Other")
    client.delete(f"/api/geometry/parts/{first}")
    Project.model_validate(store.get().model_dump())
    client.delete("/api/project/custom_parts")
    Project.model_validate(store.get().model_dump())
    assert client.get("/api/project").json()["custom_parts"] == []


# ── A recipe that cannot be built is the caller's to fix: 422, not 500 ───────

@pytest.mark.parametrize("recipe,named", [
    ({"kind": "box", "origin": [0, 0, 0], "size": [0, 1, 1]}, "size"),
    ({"kind": "box", "origin": [0, 0, 0]}, "size"),
    ({"kind": "box", "size": [1, 1, 1]}, "origin"),
    ({"kind": "cylinder", "center": [0, 0, 0], "axis": [0, 0, 1], "radius": 0}, "radius"),
    ({"kind": "cylinder", "center": [0, 0, 0], "axis": [0, 0, 0], "radius": 1}, "axis"),
    ({"kind": "polygon_extrude", "vertices": [[0, 0, 0], [1, 0, 0], [1, 1, 0]],
      "extrusion": [0, 0, 0]}, "extrusion"),
    ({"kind": "polygon", "vertices": [[0, 0, 0], [1, 0, 0], [2, 0, 0]]}, "area"),
])
def test_a_recipe_that_cannot_be_built_is_refused_with_its_reason(client, recipe, named):
    before = client.get("/api/project").json()["custom_parts"]

    response = client.post("/api/geometry/create", json={**recipe, "label": "Bad"})

    assert response.status_code == 422, response.text
    assert named in response.json()["detail"]
    assert client.get("/api/project").json()["custom_parts"] == before
