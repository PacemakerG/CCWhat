"""Public Viewer entry points, offline assets and additive navigation contracts."""
import re
from unittest import mock
from fastapi.testclient import TestClient
from viewer.server import create_app


def test_legacy_urls_serve_one_workbench(tmp_path):
    with TestClient(create_app(tmp_path, tmp_path)) as client:
        baseline = client.get("/")
        assert baseline.status_code == 200
        for url in ("/index.html", "/claude-log.html", "/req-resp.html?session=s&date=2026-06-01&q=hello", "/session-gantt.html?sessionId=s"):
            response = client.get(url)
            assert response.status_code == 200
            assert response.text == baseline.text
        assert '<div id="root">' in baseline.text
        assets = re.findall(r'(?:src|href)="(/static/workbench/[^"]+)"', baseline.text)
        assert assets
        for asset in assets:
            assert client.get(asset).status_code == 200
        assert not re.search(r'(?:src|href)="https?://', baseline.text)


def test_task_boundaries_match_dataset_normalization(tmp_path):
    from ccwhat.task_segments.events import normalize_session_events
    sid = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
    data = {"sessionId": sid, "agent": "claude", "main": [
        {"type": "user", "_fileLine": 7, "message": {"content": "task"}},
        {"type": "assistant", "_fileLine": 9, "message": {"content": [
            {"type": "tool_use", "id": "one", "name": "Read", "input": {}},
            {"type": "tool_use", "id": "two", "name": "Read", "input": {}},
        ]}},
    ], "subagents": []}
    app = create_app(tmp_path, tmp_path)
    with mock.patch.object(app.state.viewer_backend, "_session_data", return_value=data):
        with TestClient(app) as client:
            response = client.get("/api/session/" + sid)
    assert response.status_code == 200
    result = response.json()
    assert result["main"] == data["main"]
    assert result["taskEventIds"] == [event.event_id for event in normalize_session_events(data)]
    assert result["taskEventIds"] == ["main:7", "main:9:1", "main:9:2"]


def test_report_and_task_routes_are_independent(tmp_path):
    app = create_app(tmp_path, tmp_path)
    backend = app.state.viewer_backend
    with mock.patch.object(backend, "segment_tasks_response", return_value=(200, {"ok": True, "tasks": []})) as segment, mock.patch.object(backend, "analyze_report_response", return_value=(200, {"ok": True, "reportUrl": "/api/analysis-report/r"})) as report:
        with TestClient(app) as client:
            assert client.post("/api/task-segments", json={"sessionId": "s"}).status_code == 200
            segment.assert_called_once_with({"sessionId": "s"})
            report.assert_not_called()
            assert client.post("/api/analyze", json={"sessionId": "s", "mode": "generic"}).status_code == 200
            report.assert_called_once()
            assert client.post("/api/analysis-reports", json={}).status_code == 404


def test_search_adds_stable_block_navigation():
    from viewer.server import _search_session_content
    raw = {"type": "assistant", "uuid": "raw-uuid", "_fileLine": 8, "message": {"content": [
        {"type": "tool_use", "id": "call-a", "name": "Read", "input": {"path": "first.py"}},
        {"type": "tool_use", "id": "call-b", "name": "Read", "input": {"path": "second.py"}},
    ]}}
    session = {"sessionId": "s", "agent": "codex", "events": [
        {"id": "existing-id", "agentId": "main", "role": "assistant", "kind": "tool_call", "toolCallId": "call-b", "content": "second.py", "raw": raw}
    ], "turns": []}
    results = _search_session_content(session, "project", "second.py")
    assert results[0]["eventId"] == "existing-id"
    assert results[0]["navigationEventId"] == "main:8#content:1"
