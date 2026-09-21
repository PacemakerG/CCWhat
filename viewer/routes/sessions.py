"""Sessions HTTP routes."""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any
from fastapi import Request
from fastapi.responses import Response, JSONResponse
from starlette.concurrency import run_in_threadpool


def register(app, backend) -> None:
    from viewer.server import _json, _read_json_body, _attachment_response, get_session_gantt, get_session_entry_detail, get_recording_status, get_message_http, get_message_source, get_req_resp_sessions, get_session

    @app.get("/api/session-gantt/{session_id}", include_in_schema=False)
    async def session_gantt(session_id: str) -> JSONResponse:
        data = await run_in_threadpool(get_session_gantt, session_id, backend.projects_dir, backend.adapter)
        if data is None:
            return _json({"error": "session not found"}, 404)
        return _json(data)


    @app.get("/api/session-entry/{session_id}/{node_id:path}", include_in_schema=False)
    async def session_entry(session_id: str, node_id: str) -> JSONResponse:
        data = await run_in_threadpool(get_session_entry_detail, session_id, node_id, backend.projects_dir)
        if data is None:
            return _json({"error": "entry not found"}, 404)
        return _json(data)


    @app.get("/api/viewer/status", include_in_schema=False)
    async def viewer_status() -> JSONResponse:
        return _json({"ok": True, "agent": backend._agent_name() or "claude", "projectsDir": str(backend.projects_dir)})


    @app.get("/api/recording/status", include_in_schema=False)
    async def recording_status() -> JSONResponse:
        return _json(get_recording_status(backend.logs_dir, backend.config_path))


    @app.get("/api/search", include_in_schema=False)
    async def search(request: Request) -> JSONResponse:
        status, data = await run_in_threadpool(backend.search_response, request.query_params)
        return _json(data, status)


    @app.get("/api/projects", include_in_schema=False)
    async def projects() -> JSONResponse:
        status, data = await run_in_threadpool(backend.get_projects_response)
        return _json(data, status)


    @app.get("/api/session/{session_id}", include_in_schema=False)
    async def session(session_id: str) -> JSONResponse:
        status, data = await run_in_threadpool(backend.get_session_response, session_id)
        return _json(data, status)


    @app.get("/api/logs", include_in_schema=False)
    async def logs(request: Request) -> JSONResponse:
        status, data = await run_in_threadpool(backend.get_logs_response, request.query_params.get("session"))
        return _json(data, status)


    @app.get("/api/message-http/{session_id}/{message_id:path}", include_in_schema=False)
    async def message_http(session_id: str, message_id: str) -> JSONResponse:
        if not re.fullmatch(r"[0-9a-f-]{36}", session_id):
            return _json({"error": "invalid session id"}, 400)
        data = await run_in_threadpool(get_message_http, session_id, message_id, backend.projects_dir, backend.logs_dir)
        if data is None:
            return _json({"error": "message not found"}, 404)
        return _json({"records": data})


    @app.get("/api/message-source/{session_id}/{message_id:path}", include_in_schema=False)
    async def message_source(session_id: str, message_id: str) -> JSONResponse:
        if not re.fullmatch(r"[0-9a-f-]{36}", session_id):
            return _json({"error": "invalid session id"}, 400)
        data = await run_in_threadpool(get_message_source, session_id, message_id, backend.projects_dir)
        if data is None:
            return _json({"error": "session not found"}, 404)
        return _json(data)


    @app.get("/api/export", include_in_schema=False)
    async def export_sessions(request: Request) -> Response:
        def build_export() -> tuple[int, dict[str, Any] | bytes, str]:
            from ccwhat.exporter import build_tar_gz_bytes, default_filename

            session_ids = [s.strip() for s in (request.query_params.get("sessions") or "").split(",") if s.strip()]
            if not session_ids:
                return 400, {"error": "sessions parameter is required"}, ""
            invalid = [s for s in session_ids if not re.fullmatch(r"[0-9a-f-]{36}", s)]
            if invalid:
                return 400, {"error": f"invalid session id(s): {', '.join(invalid)}"}, ""
            first_session = session_ids[0] if len(session_ids) == 1 else None
            filename = request.query_params.get("filename", "").strip() or default_filename(first_session, len(session_ids))
            filename = Path(filename).name.replace('"', "_").replace("\r", "_").replace("\n", "_")
            included_keys = {key.strip() for key in (request.query_params.get("include") or "claudeLogs,subagentLogs,reqResp").split(",")}
            content_options = {
                "claudeLogs": "claudeLogs" in included_keys,
                "subagentLogs": "subagentLogs" in included_keys,
                "reqResp": "reqResp" in included_keys,
            }
            req_resp_dates: dict[str, list[str]] = {
                item["id"]: item["dates"]
                for item in get_req_resp_sessions(backend.logs_dir)["sessions"]
            }
            try:
                data, _ = build_tar_gz_bytes(
                    session_ids,
                    backend.projects_dir,
                    backend.logs_dir,
                    req_resp_dates,
                    get_session,
                    content_options,
                )
            except ValueError as exc:
                return 404, {"error": str(exc)}, ""
            return 200, data, filename

        status, payload, filename = await run_in_threadpool(build_export)
        if isinstance(payload, dict):
            return _json(payload, status)
        return _attachment_response(payload, filename, "application/gzip")


    @app.post("/api/session/{session_id}/rename", include_in_schema=False)
    async def rename_session(session_id: str, request: Request) -> JSONResponse:
        payload = await _read_json_body(request)
        if payload is None:
            return _json({"ok": False, "error": "invalid JSON body", "code": "invalid_title"}, 400)
        status, data = await run_in_threadpool(backend.rename_session_response, session_id, payload)
        return _json(data, status)

