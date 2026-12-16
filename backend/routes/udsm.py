"""The UDSM routes: the soil models in the UDSM libraries that come with Styx and those
the user added (`core/model/udsm.py`), for the material window; a library the user adds
from it; and the library files, for a deck the browser downloads.

The page loads the models as a script, before the scripts that read them
(`frontend/index.html`): `App.UDSM_LIBRARY`, as `App.SOIL_MODEL_TABLE` is the soil
models' table. Each library is read once per server, in a process of its own.
"""

from __future__ import annotations

import asyncio
import json

from fastapi import APIRouter, File, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, Response

from backend.middleware import on_this_computer
from backend.routes.common import read_upload
from core.model import udsm

router = APIRouter()


@router.get("/api/udsm/library")
def udsm_library() -> dict:
    """Every UDSM model this system can run, with its parameters, and why a library
    is left out."""
    return udsm.table()


@router.get("/api/udsm/library.js")
def udsm_library_script() -> Response:
    return Response("App.UDSM_LIBRARY = " + json.dumps(udsm.table()) + ";\n",
                    media_type="text/javascript")


@router.post("/api/udsm/libraries")
async def add_udsm_library(request: Request, file: UploadFile = File(...)) -> dict:
    """Keep a library the user chose on their computer (`udsm.add`), and answer every
    model there is now, as GET /api/udsm/library does, with the ids of the ones it
    added. Reading a library runs its code, so only a browser on the server's own
    computer may add one."""
    if not on_this_computer(request):
        raise HTTPException(403, "A UDSM library can be added only from a browser on the "
                                 "computer Styx runs on.")
    data = await read_upload(file)
    added = await asyncio.to_thread(udsm.add, file.filename or "", data)
    if added.problem:
        raise HTTPException(422, added.problem)
    return {**udsm.table(), "added": [m.id for m in added.models]}


@router.get("/api/udsm/files/{name}")
def udsm_file(name: str) -> FileResponse:
    """A library a deck uses, by its file name (`udsm/<name>` in the deck)."""
    for path in udsm.files():
        for candidate in (path, path.with_suffix(".so")):
            if candidate.name == name and candidate.exists():
                return FileResponse(candidate, media_type="application/octet-stream",
                                    filename=name)
    raise HTTPException(404, f"there is no UDSM library {name!r}")
