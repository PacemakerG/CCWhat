"""Replay HTTP routes."""

from __future__ import annotations

from fastapi import Request
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool


def register(app, backend) -> None:
    from viewer.server import _json, _read_json_body, get_req_resp_sessions, get_req_resp_records

    @app.get("/api/replay/status", include_in_schema=False)
    async def replay_status(request: Request) -> JSONResponse:
        status, data = backend.replay_status_response(request.query_params.get("recordKey"))
        return _json(data, status)


    @app.get("/api/req-resp/sessions", include_in_schema=False)
    async def req_resp_sessions() -> JSONResponse:
        data = await run_in_threadpool(get_req_resp_sessions, backend.logs_dir)
        return _json(data)


    @app.get("/api/req-resp/records", include_in_schema=False)
    async def req_resp_records(request: Request) -> JSONResponse:
        session_id = request.query_params.get("session")
        date = request.query_params.get("date")
        if not session_id or not date:
            return _json({"error": "session and date are required"}, 400)
        data = await run_in_threadpool(
            get_req_resp_records,
            backend.logs_dir,
            session_id,
            date,
        )
        return _json({"records": data})


    @app.post("/api/replay/session", include_in_schema=False)
    async def replay_session(request: Request) -> JSONResponse:
        payload = await _read_json_body(request)
        if payload is None:
            return _json({"ok": False, "error": "invalid JSON body"}, 400)
        status, data = await run_in_threadpool(backend.create_replay_session_response, payload)
        return _json(data, status)


    @app.post("/api/replay/send", include_in_schema=False)
    async def replay_send(request: Request) -> JSONResponse:
        payload = await _read_json_body(request)
        if payload is None:
            return _json({"ok": False, "error": "invalid JSON body"}, 400)
        status, data = await run_in_threadpool(backend.send_replay_response, payload)
        return _json(data, status)

