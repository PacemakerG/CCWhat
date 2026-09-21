"""Tasks HTTP routes."""

from __future__ import annotations

from fastapi import Request
from fastapi.responses import Response, JSONResponse
from starlette.concurrency import run_in_threadpool


def register(app, backend) -> None:
    from viewer.server import _json, _read_json_body, _attachment_response

    @app.get("/api/task-datasets/{dataset_id:path}/download", include_in_schema=False)
    async def task_dataset_download(dataset_id: str) -> Response:
        dataset_id = dataset_id.strip("/")
        from ccwhat.task_dataset import DatasetRegistryError, build_dataset_tar_gz

        try:
            data, filename = await run_in_threadpool(
                lambda: build_dataset_tar_gz(dataset_id=dataset_id, registry_root=backend.dataset_registry_root)
            )
        except DatasetRegistryError as exc:
            return _json({"ok": False, "error": str(exc)}, exc.status)
        return _attachment_response(data, filename, "application/gzip")


    @app.post("/api/task-segments", include_in_schema=False)
    async def task_segments(request: Request) -> JSONResponse:
        payload = await _read_json_body(request)
        if payload is None:
            return _json({"ok": False, "error": "invalid JSON body"}, 400)
        try:
            status, data = await run_in_threadpool(backend.segment_tasks_response, payload)
        except Exception as exc:
            status, data = 500, {"ok": False, "error": f"task segmentation failed: {exc}"}
        return _json(data, status)


    @app.post("/api/save-task-dataset", include_in_schema=False)
    async def save_task_dataset_route(request: Request) -> JSONResponse:
        payload = await _read_json_body(request)
        if payload is None:
            return _json({"ok": False, "error": "invalid JSON body"}, 400)
        status, data = await run_in_threadpool(backend.save_task_dataset_response, payload)
        return _json(data, status)

