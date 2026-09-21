"""Reports HTTP routes."""

from __future__ import annotations

import time
from fastapi import Request
from fastapi.responses import Response, JSONResponse, HTMLResponse
from starlette.concurrency import run_in_threadpool


def register(app, backend) -> None:
    from viewer.server import _json, _read_json_body, _attachment_response, _load_openspec_graph_response

    @app.get("/api/openspec-graph/{change:path}", include_in_schema=False)
    async def openspec_graph(change: str) -> JSONResponse:
        status, data = await run_in_threadpool(
            lambda: _load_openspec_graph_response(change, backend.viewer_dir.parent)
        )
        return _json(data, status)


    @app.post("/api/openspec-graph-diagnose", include_in_schema=False)
    async def openspec_graph_diagnose(request: Request) -> JSONResponse:
        payload = await _read_json_body(request)
        if payload is None:
            return _json({"ok": False, "error": "invalid JSON body"}, 400)
        status, data = await run_in_threadpool(
            backend.diagnose_openspec_graph_response,
            payload,
            backend.viewer_dir.parent,
        )
        return _json(data, status)


    @app.get("/api/analysis-report/{report_id}/export", include_in_schema=False)
    async def analysis_report_export(report_id: str) -> Response:
        report = backend.report_store.get(report_id)
        if not report:
            return _json({"error": "report not found or expired"}, 404)
        report_mode = report.get("mode", "report")
        filename = f"session-report-{report_mode}-{report_id[:8]}.html"
        return _attachment_response(str(report["html"]).encode("utf-8"), filename, "text/html; charset=utf-8")


    @app.get("/api/analysis-report/{report_id}", include_in_schema=False)
    async def analysis_report(report_id: str) -> Response:
        report = backend.report_store.get(report_id)
        if not report:
            return _json({"error": "report not found or expired"}, 404)
        return HTMLResponse(str(report["html"]))


    @app.post("/api/analyze", include_in_schema=False)
    async def analyze(request: Request) -> JSONResponse:
        total_started = time.monotonic()
        payload = await _read_json_body(request)
        if payload is None:
            return _json({"ok": False, "error": "invalid JSON body"}, 400)
        status, data = await run_in_threadpool(backend.analyze_report_response, payload, total_started)
        return _json(data, status)

