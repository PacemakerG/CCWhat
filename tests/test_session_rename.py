"""Tests for session rename: adapter rename, viewer API, and frontend elements."""

from __future__ import annotations

import json
import re
import sqlite3
import threading
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from ccwhat.adapters.base import AgentAdapter, SessionRenameError
from ccwhat.adapters.claude import ClaudeAdapter
from ccwhat.adapters.codex import CodexAdapter
from ccwhat.adapters.opencode import OpenCodeAdapter


# ---------------------------------------------------------------------------
# 6.1 Adapter interface tests: title/displayName/canRenameSession
# ---------------------------------------------------------------------------


class TestAdapterTitleMetadata(unittest.TestCase):
    """Verify adapters return title, displayName, canRenameSession in session data."""

    def test_claude_adapter_can_rename_is_false(self):
        adapter = ClaudeAdapter(Path("/nonexistent"))
        self.assertFalse(adapter.can_rename_session)

    def test_codex_adapter_can_rename_is_true(self):
        adapter = CodexAdapter(Path("/nonexistent"))
        self.assertTrue(adapter.can_rename_session)

    def test_opencode_adapter_can_rename_is_true(self):
        adapter = OpenCodeAdapter(Path("/nonexistent"))
        self.assertTrue(adapter.can_rename_session)

    def test_claude_rename_raises_unsupported(self):
        adapter = ClaudeAdapter(Path("/nonexistent"))
        with self.assertRaises(SessionRenameError) as ctx:
            adapter.rename_session("some-id", "New Title")
        self.assertEqual(ctx.exception.code, "rename_not_supported")

    def test_claude_list_projects_includes_title_fields(self):
        with TemporaryDirectory() as tmp:
            pd = Path(tmp)
            proj = pd / "my-project"
            proj.mkdir()
            sid = "a1b2c3d4-e5f6-7890-abcd-ef1234567890"
            (proj / f"{sid}.jsonl").write_text(
                json.dumps({"type": "user", "content": "hi", "timestamp": "2025-01-01T00:00:00Z"}) + "\n"
            )
            adapter = ClaudeAdapter(pd)
            projects = adapter.list_projects()
            self.assertEqual(len(projects), 1)
            sess = projects[0]["sessions"][0]
            self.assertIn("title", sess)
            self.assertIn("displayName", sess)
            self.assertIn("canRenameSession", sess)
            self.assertEqual(sess["title"], "")
            self.assertEqual(sess["displayName"], sid[:8])
            self.assertFalse(sess["canRenameSession"])

    def test_claude_load_session_includes_title_fields(self):
        with TemporaryDirectory() as tmp:
            pd = Path(tmp)
            proj = pd / "my-project"
            proj.mkdir()
            sid = "a1b2c3d4-e5f6-7890-abcd-ef1234567890"
            (proj / f"{sid}.jsonl").write_text(
                json.dumps({"type": "user", "content": "hi", "timestamp": "2025-01-01T00:00:00Z"}) + "\n"
            )
            adapter = ClaudeAdapter(pd)
            data = adapter.load_session(sid)
            self.assertIsNotNone(data)
            self.assertEqual(data["title"], "")
            self.assertEqual(data["displayName"], sid[:8])
            self.assertFalse(data["canRenameSession"])


class TestSessionIdRemainsUniqueKey(unittest.TestCase):
    """6.1.1 — session id is always the unique identifier, not title/displayName."""

    def test_codex_load_session_uses_session_id(self):
        """load_session requires session_id, not displayName."""
        with TemporaryDirectory() as tmp:
            pd = Path(tmp)
            adapter = CodexAdapter(pd)
            # Should return None for nonexistent session (searched by id, not title)
            result = adapter.load_session("nonexistent-title-not-id")
            self.assertIsNone(result)

    def test_opencode_load_session_uses_session_id(self):
        """load_session requires session_id, not displayName."""
        with TemporaryDirectory() as tmp:
            pd = Path(tmp)
            db_path = pd / "opencode.db"
            conn = sqlite3.connect(str(db_path))
            conn.execute(
                "CREATE TABLE session (id TEXT PRIMARY KEY, title TEXT, directory TEXT, "
                "agent TEXT, model TEXT, time_created REAL, time_updated REAL, "
                "tokens_input INT, tokens_output INT, tokens_reasoning INT, "
                "tokens_cache_read INT, tokens_cache_write INT, cost REAL, project_id TEXT)"
            )
            conn.execute(
                "INSERT INTO session (id, title, directory, agent) VALUES (?, ?, ?, ?)",
                ("real-session-id", "My Title", "/tmp/proj", "opencode"),
            )
            conn.commit()
            conn.close()
            adapter = OpenCodeAdapter(pd)
            # Load by id works
            result = adapter.load_session("real-session-id")
            # Title is not a lookup key
            result_by_title = adapter.load_session("My Title")
            self.assertIsNone(result_by_title)


# ---------------------------------------------------------------------------
# 6.2 Codex SQLite rename tests
# ---------------------------------------------------------------------------


class TestCodexRename(unittest.TestCase):
    """Codex SQLite title read/write tests."""

    def _make_codex_env(self, tmp: str, sessions: list[tuple[str, str]] | None = None):
        """Create a minimal Codex environment with rollout + SQLite."""
        pd = Path(tmp) / "sessions"
        session_dir = pd / "2025" / "06" / "03"
        session_dir.mkdir(parents=True)

        sqlite_path = Path(tmp) / "state_5.sqlite"
        conn = sqlite3.connect(str(sqlite_path))
        conn.execute(
            "CREATE TABLE threads (id TEXT PRIMARY KEY, title TEXT, cwd TEXT, "
            "model TEXT, model_provider TEXT, updated_at TEXT, tokens_used INT, "
            "created_at TEXT, rollout_path TEXT)"
        )
        sids = []
        for sid, title in (sessions or [("aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", "Original Title")]):
            fname = f"rollout-2025-06-03T10-00-00-{sid}.jsonl"
            (session_dir / fname).write_text(json.dumps({
                "type": "response_item",
                "timestamp": "2025-06-01T10:00:01Z",
                "payload": {"type": "message", "role": "user", "content": [{"type": "input_text", "text": "hi"}]},
            }) + "\n")
            conn.execute(
                "INSERT INTO threads (id, title, cwd) VALUES (?, ?, ?)",
                (sid, title, "/tmp/project"),
            )
            sids.append(sid)
        conn.commit()
        conn.close()

        adapter = CodexAdapter(pd)
        adapter._sqlite_path = sqlite_path
        return adapter, sids

    def test_codex_list_projects_reads_title(self):
        with TemporaryDirectory() as tmp:
            adapter, sids = self._make_codex_env(tmp)
            projects = adapter.list_projects()
            self.assertTrue(len(projects) > 0)
            sess = projects[0]["sessions"][0]
            self.assertEqual(sess["title"], "Original Title")
            self.assertEqual(sess["displayName"], "Original Title")
            self.assertTrue(sess["canRenameSession"])

    def test_codex_load_session_reads_title(self):
        with TemporaryDirectory() as tmp:
            adapter, sids = self._make_codex_env(tmp)
            data = adapter.load_session(sids[0])
            self.assertIsNotNone(data)
            self.assertEqual(data["title"], "Original Title")
            self.assertEqual(data["displayName"], "Original Title")
            self.assertTrue(data["canRenameSession"])

    def test_codex_rename_success(self):
        with TemporaryDirectory() as tmp:
            adapter, sids = self._make_codex_env(tmp)
            result = adapter.rename_session(sids[0], "New Name")
            self.assertEqual(result["title"], "New Name")
            self.assertEqual(result["displayName"], "New Name")
            self.assertTrue(result["canRenameSession"])
            # Verify DB was updated
            conn = sqlite3.connect(str(adapter._sqlite_path))
            cur = conn.execute("SELECT title FROM threads WHERE id = ?", (sids[0],))
            row = cur.fetchone()
            conn.close()
            self.assertEqual(row[0], "New Name")

    def test_codex_rename_trims_whitespace(self):
        with TemporaryDirectory() as tmp:
            adapter, sids = self._make_codex_env(tmp)
            result = adapter.rename_session(sids[0], "  Trimmed  ")
            self.assertEqual(result["title"], "Trimmed")

    def test_codex_rename_empty_title_raises(self):
        with TemporaryDirectory() as tmp:
            adapter, sids = self._make_codex_env(tmp)
            with self.assertRaises(SessionRenameError) as ctx:
                adapter.rename_session(sids[0], "   ")
            self.assertEqual(ctx.exception.code, "invalid_title")

    def test_codex_rename_row_missing(self):
        with TemporaryDirectory() as tmp:
            adapter, sids = self._make_codex_env(tmp)
            with self.assertRaises(SessionRenameError) as ctx:
                adapter.rename_session("nonexistent-id-1234-5678-abcdefabcdef", "Name")
            self.assertEqual(ctx.exception.code, "session_not_found")

    def test_codex_rename_schema_missing(self):
        with TemporaryDirectory() as tmp:
            pd = Path(tmp) / "sessions"
            pd.mkdir(parents=True)
            sqlite_path = Path(tmp) / "state_5.sqlite"
            conn = sqlite3.connect(str(sqlite_path))
            conn.execute("CREATE TABLE other_table (id TEXT)")
            conn.commit()
            conn.close()
            adapter = CodexAdapter(pd)
            adapter._sqlite_path = sqlite_path
            with self.assertRaises(SessionRenameError) as ctx:
                adapter.rename_session("any-id", "Name")
            self.assertEqual(ctx.exception.code, "native_title_unavailable")

    def test_codex_rename_db_not_found(self):
        with TemporaryDirectory() as tmp:
            pd = Path(tmp) / "sessions"
            pd.mkdir(parents=True)
            adapter = CodexAdapter(pd)
            adapter._sqlite_path = Path(tmp) / "nonexistent.sqlite"
            with self.assertRaises(SessionRenameError) as ctx:
                adapter.rename_session("any-id", "Name")
            self.assertEqual(ctx.exception.code, "native_title_unavailable")

    def test_codex_rename_readonly_db(self):
        """DB exists but is not writable."""
        with TemporaryDirectory() as tmp:
            pd = Path(tmp) / "sessions"
            pd.mkdir(parents=True)
            sqlite_path = Path(tmp) / "state_5.sqlite"
            conn = sqlite3.connect(str(sqlite_path))
            conn.execute(
                "CREATE TABLE threads (id TEXT PRIMARY KEY, title TEXT, cwd TEXT, "
                "model TEXT, model_provider TEXT, updated_at TEXT, tokens_used INT, "
                "created_at TEXT, rollout_path TEXT)"
            )
            conn.execute("INSERT INTO threads (id, title) VALUES (?, ?)", ("test-id", "Old"))
            conn.commit()
            conn.close()
            sqlite_path.chmod(0o444)
            try:
                adapter = CodexAdapter(pd)
                adapter._sqlite_path = sqlite_path
                with self.assertRaises(SessionRenameError) as ctx:
                    adapter.rename_session("test-id", "New")
                self.assertIn(ctx.exception.code, ("native_title_write_failed",))
            finally:
                sqlite_path.chmod(0o644)

    def test_codex_rename_cache_refresh(self):
        """After rename, list_projects returns new title."""
        with TemporaryDirectory() as tmp:
            adapter, sids = self._make_codex_env(tmp)
            # Prime the cache
            adapter.list_projects()
            self.assertIsNotNone(adapter._sqlite_cache)
            # Rename
            adapter.rename_session(sids[0], "Updated Title")
            # Cache should be invalidated
            self.assertIsNone(adapter._sqlite_cache)
            # Subsequent list should show new title
            projects = adapter.list_projects()
            sess = projects[0]["sessions"][0]
            self.assertEqual(sess["title"], "Updated Title")


# ---------------------------------------------------------------------------
# 6.3 OpenCode SQLite rename tests
# ---------------------------------------------------------------------------


class TestOpenCodeRename(unittest.TestCase):
    """OpenCode SQLite title read/write tests."""

    def _make_opencode_env(self, tmp: str, sessions: list[tuple[str, str]] | None = None):
        """Create a minimal OpenCode DB environment."""
        pd = Path(tmp)
        db_path = pd / "opencode.db"
        conn = sqlite3.connect(str(db_path))
        conn.execute(
            "CREATE TABLE session (id TEXT PRIMARY KEY, title TEXT, directory TEXT, "
            "agent TEXT, model TEXT, time_created REAL, time_updated REAL, "
            "tokens_input INT, tokens_output INT, tokens_reasoning INT, "
            "tokens_cache_read INT, tokens_cache_write INT, cost REAL, project_id TEXT)"
        )
        conn.execute(
            "CREATE TABLE project (id TEXT PRIMARY KEY, name TEXT, worktree TEXT)"
        )
        conn.execute(
            "CREATE TABLE message (id TEXT PRIMARY KEY, session_id TEXT, role TEXT, "
            "time_created REAL)"
        )
        conn.execute(
            "CREATE TABLE part (id TEXT PRIMARY KEY, message_id TEXT, data TEXT, "
            "time_created REAL)"
        )
        conn.execute(
            "CREATE TABLE session_message (session_id TEXT, message_id TEXT)"
        )
        sids = []
        for sid, title in (sessions or [("oc-session-001", "OpenCode Title")]):
            conn.execute(
                "INSERT INTO session (id, title, directory, agent, time_created) VALUES (?, ?, ?, ?, ?)",
                (sid, title, "/tmp/project", "opencode", 1700000000),
            )
            sids.append(sid)
        conn.commit()
        conn.close()

        adapter = OpenCodeAdapter(pd)
        return adapter, sids

    def test_opencode_list_projects_reads_title(self):
        with TemporaryDirectory() as tmp:
            adapter, sids = self._make_opencode_env(tmp)
            projects = adapter.list_projects()
            self.assertTrue(len(projects) > 0)
            sess = projects[0]["sessions"][0]
            self.assertEqual(sess["title"], "OpenCode Title")
            self.assertEqual(sess["displayName"], "OpenCode Title")
            self.assertTrue(sess["canRenameSession"])

    def test_opencode_rename_success(self):
        with TemporaryDirectory() as tmp:
            adapter, sids = self._make_opencode_env(tmp)
            result = adapter.rename_session(sids[0], "New OC Name")
            self.assertEqual(result["title"], "New OC Name")
            self.assertEqual(result["displayName"], "New OC Name")
            self.assertTrue(result["canRenameSession"])
            # Verify DB updated
            db_path = Path(tmp) / "opencode.db"
            conn = sqlite3.connect(str(db_path))
            cur = conn.execute("SELECT title FROM session WHERE id = ?", (sids[0],))
            row = cur.fetchone()
            conn.close()
            self.assertEqual(row[0], "New OC Name")

    def test_opencode_rename_trims_whitespace(self):
        with TemporaryDirectory() as tmp:
            adapter, sids = self._make_opencode_env(tmp)
            result = adapter.rename_session(sids[0], "  Spaced  ")
            self.assertEqual(result["title"], "Spaced")

    def test_opencode_rename_empty_title_raises(self):
        with TemporaryDirectory() as tmp:
            adapter, sids = self._make_opencode_env(tmp)
            with self.assertRaises(SessionRenameError) as ctx:
                adapter.rename_session(sids[0], "")
            self.assertEqual(ctx.exception.code, "invalid_title")

    def test_opencode_rename_row_missing(self):
        with TemporaryDirectory() as tmp:
            adapter, sids = self._make_opencode_env(tmp)
            with self.assertRaises(SessionRenameError) as ctx:
                adapter.rename_session("nonexistent-session-id", "Name")
            self.assertEqual(ctx.exception.code, "session_not_found")

    def test_opencode_rename_schema_missing(self):
        with TemporaryDirectory() as tmp:
            pd = Path(tmp)
            db_path = pd / "opencode.db"
            conn = sqlite3.connect(str(db_path))
            conn.execute("CREATE TABLE other (id TEXT)")
            conn.commit()
            conn.close()
            adapter = OpenCodeAdapter(pd)
            with self.assertRaises(SessionRenameError) as ctx:
                adapter.rename_session("any-id", "Name")
            self.assertEqual(ctx.exception.code, "native_title_unavailable")

    def test_opencode_rename_db_not_found(self):
        with TemporaryDirectory() as tmp:
            pd = Path(tmp) / "subdir"
            pd.mkdir()
            adapter = OpenCodeAdapter(pd)
            with self.assertRaises(SessionRenameError) as ctx:
                adapter.rename_session("any-id", "Name")
            self.assertEqual(ctx.exception.code, "native_title_unavailable")

    def test_opencode_rename_does_not_modify_messages(self):
        """Rename must not touch message/part tables."""
        with TemporaryDirectory() as tmp:
            adapter, sids = self._make_opencode_env(tmp)
            db_path = Path(tmp) / "opencode.db"
            conn = sqlite3.connect(str(db_path))
            conn.execute("INSERT INTO message (id, session_id, role) VALUES (?, ?, ?)",
                         ("msg1", sids[0], "user"))
            conn.execute("INSERT INTO part (id, message_id, data) VALUES (?, ?, ?)",
                         ("part1", "msg1", '{"text": "hello"}'))
            conn.commit()
            conn.close()
            adapter.rename_session(sids[0], "Renamed")
            # Verify messages unchanged
            conn = sqlite3.connect(str(db_path))
            cur = conn.execute("SELECT data FROM part WHERE id = 'part1'")
            row = cur.fetchone()
            conn.close()
            self.assertEqual(row[0], '{"text": "hello"}')


# ---------------------------------------------------------------------------
# 6.4 Viewer server API tests
# ---------------------------------------------------------------------------


class TestViewerRenameAPI(unittest.TestCase):
    """Test POST /api/session/<sessionId>/rename endpoint."""

    def _make_server(self, adapter):
        from fastapi.testclient import TestClient
        from viewer.server import create_app
        return TestClient(create_app(
            projects_dir=Path("/tmp"),
            logs_dir=Path("/tmp"),
            adapter=adapter,
        ))

    def _request(self, server, method, path, body=None):
        response = server.request(method, path, json=body)
        return response.status_code, response.json()

    def test_rename_codex_success(self):
        with TemporaryDirectory() as tmp:
            # Setup codex adapter with DB
            pd = Path(tmp) / "sessions"
            session_dir = pd / "2025" / "06" / "03"
            session_dir.mkdir(parents=True)
            sid = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
            fname = f"rollout-2025-06-03T10-00-00-{sid}.jsonl"
            (session_dir / fname).write_text(json.dumps({
                "type": "response_item",
                "timestamp": "2025-06-01T10:00:01Z",
                "payload": {"type": "message", "role": "user",
                            "content": [{"type": "input_text", "text": "hi"}]},
            }) + "\n")
            sqlite_path = Path(tmp) / "state_5.sqlite"
            conn = sqlite3.connect(str(sqlite_path))
            conn.execute(
                "CREATE TABLE threads (id TEXT PRIMARY KEY, title TEXT, cwd TEXT, "
                "model TEXT, model_provider TEXT, updated_at TEXT, tokens_used INT, "
                "created_at TEXT, rollout_path TEXT)"
            )
            conn.execute("INSERT INTO threads (id, title, cwd) VALUES (?, ?, ?)",
                         (sid, "Old", "/tmp"))
            conn.commit()
            conn.close()

            adapter = CodexAdapter(pd)
            adapter._sqlite_path = sqlite_path
            server = self._make_server(adapter)
            status, result = self._request(server, "POST",
                                           f"/api/session/{sid}/rename",
                                           {"title": "New Name"})
            self.assertEqual(status, 200)
            self.assertTrue(result["ok"])
            self.assertEqual(result["agent"], "codex")
            self.assertEqual(result["sessionId"], sid)
            self.assertEqual(result["title"], "New Name")
            self.assertEqual(result["displayName"], "New Name")
            self.assertTrue(result["canRenameSession"])

    def test_rename_invalid_title_empty(self):
        with TemporaryDirectory() as tmp:
            pd = Path(tmp) / "sessions"
            pd.mkdir(parents=True)
            adapter = CodexAdapter(pd)
            server = self._make_server(adapter)
            status, result = self._request(server, "POST",
                                           "/api/session/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee/rename",
                                           {"title": "   "})
            self.assertEqual(status, 400)
            self.assertFalse(result["ok"])
            self.assertEqual(result["code"], "invalid_title")

    def test_rename_session_not_found(self):
        with TemporaryDirectory() as tmp:
            pd = Path(tmp) / "sessions"
            session_dir = pd / "2025" / "06" / "03"
            session_dir.mkdir(parents=True)
            sid = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
            fname = f"rollout-2025-06-03T10-00-00-{sid}.jsonl"
            (session_dir / fname).write_text(json.dumps({
                "type": "response_item", "timestamp": "2025-06-01T10:00:01Z",
                "payload": {"type": "message", "role": "user",
                            "content": [{"type": "input_text", "text": "hi"}]},
            }) + "\n")
            sqlite_path = Path(tmp) / "state_5.sqlite"
            conn = sqlite3.connect(str(sqlite_path))
            conn.execute(
                "CREATE TABLE threads (id TEXT PRIMARY KEY, title TEXT, cwd TEXT, "
                "model TEXT, model_provider TEXT, updated_at TEXT, tokens_used INT, "
                "created_at TEXT, rollout_path TEXT)"
            )
            # Note: no row inserted for the session
            conn.commit()
            conn.close()
            adapter = CodexAdapter(pd)
            adapter._sqlite_path = sqlite_path
            server = self._make_server(adapter)
            status, result = self._request(server, "POST",
                                           f"/api/session/{sid}/rename",
                                           {"title": "Name"})
            self.assertEqual(status, 404)
            self.assertFalse(result["ok"])
            self.assertEqual(result["code"], "session_not_found")

    def test_rename_claude_unsupported(self):
        with TemporaryDirectory() as tmp:
            pd = Path(tmp)
            proj = pd / "my-project"
            proj.mkdir()
            sid = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
            (proj / f"{sid}.jsonl").write_text(
                json.dumps({"type": "user", "content": "hi", "timestamp": "2025-01-01T00:00:00Z"}) + "\n"
            )
            adapter = ClaudeAdapter(pd)
            server = self._make_server(adapter)
            status, result = self._request(server, "POST",
                                           f"/api/session/{sid}/rename",
                                           {"title": "Name"})
            self.assertEqual(status, 501)
            self.assertFalse(result["ok"])
            self.assertEqual(result["code"], "rename_not_supported")

    def test_rename_opencode_schema_missing_returns_500(self):
        """API returns 500 native_title_unavailable when session table lacks title column."""
        with TemporaryDirectory() as tmp:
            pd = Path(tmp)
            db_path = pd / "opencode.db"
            conn = sqlite3.connect(str(db_path))
            # Session table WITHOUT title column
            conn.execute(
                "CREATE TABLE session (id TEXT PRIMARY KEY, directory TEXT, "
                "agent TEXT, model TEXT, time_created REAL)"
            )
            conn.execute(
                "CREATE TABLE project (id TEXT PRIMARY KEY, name TEXT, worktree TEXT)"
            )
            sid = "oc-schema-miss-0001-0000-000000000001"
            conn.execute(
                "INSERT INTO session (id, directory, agent, time_created) VALUES (?, ?, ?, ?)",
                (sid, "/tmp/proj", "opencode", 1700000000),
            )
            conn.commit()
            conn.close()
            adapter = OpenCodeAdapter(pd)
            server = self._make_server(adapter)
            status, result = self._request(server, "POST",
                                           f"/api/session/{sid}/rename",
                                           {"title": "New Name"})
            self.assertEqual(status, 500)
            self.assertFalse(result["ok"])
            self.assertEqual(result["code"], "native_title_unavailable")

    def test_rename_codex_schema_missing_returns_500(self):
        """API returns 500 native_title_unavailable when threads table lacks title column."""
        with TemporaryDirectory() as tmp:
            pd = Path(tmp) / "sessions"
            pd.mkdir(parents=True)
            sqlite_path = Path(tmp) / "state_5.sqlite"
            conn = sqlite3.connect(str(sqlite_path))
            # threads table WITHOUT title column
            conn.execute(
                "CREATE TABLE threads (id TEXT PRIMARY KEY, cwd TEXT)"
            )
            sid = "cx-schema-miss-0001-0000-000000000001"
            conn.execute("INSERT INTO threads (id, cwd) VALUES (?, ?)", (sid, "/tmp"))
            conn.commit()
            conn.close()
            adapter = CodexAdapter(pd)
            adapter._sqlite_path = sqlite_path
            server = self._make_server(adapter)
            status, result = self._request(server, "POST",
                                           f"/api/session/{sid}/rename",
                                           {"title": "New Name"})
            self.assertEqual(status, 500)
            self.assertFalse(result["ok"])
            self.assertEqual(result["code"], "native_title_unavailable")

    def test_rename_opencode_write_failed_returns_500(self):
        """API returns 500 native_title_write_failed on SQLite write failure."""
        with TemporaryDirectory() as tmp:
            pd = Path(tmp)
            db_path = pd / "opencode.db"
            conn = sqlite3.connect(str(db_path))
            conn.execute(
                "CREATE TABLE session (id TEXT PRIMARY KEY, title TEXT, directory TEXT, "
                "agent TEXT, model TEXT, time_created REAL, time_updated REAL, "
                "tokens_input INT, tokens_output INT, tokens_reasoning INT, "
                "tokens_cache_read INT, tokens_cache_write INT, cost REAL, project_id TEXT)"
            )
            sid = "oc-write-fail-0001-0000-000000000001"
            conn.execute(
                "INSERT INTO session (id, title, directory, agent, time_created) VALUES (?, ?, ?, ?, ?)",
                (sid, "Old", "/tmp/proj", "opencode", 1700000000),
            )
            conn.commit()
            conn.close()
            adapter = OpenCodeAdapter(pd)
            server = self._make_server(adapter)
            # Patch rename_session to raise native_title_write_failed
            def _raise_write_failed(session_id, title):
                raise SessionRenameError("native_title_write_failed", "disk full")
            adapter.rename_session = _raise_write_failed
            status, result = self._request(server, "POST",
                                           f"/api/session/{sid}/rename",
                                           {"title": "New Name"})
            self.assertEqual(status, 500)
            self.assertFalse(result["ok"])
            self.assertEqual(result["code"], "native_title_write_failed")

    def test_rename_codex_readonly_returns_500_via_api(self):
        """API returns 500 when Codex DB is read-only."""
        with TemporaryDirectory() as tmp:
            pd = Path(tmp) / "sessions"
            pd.mkdir(parents=True)
            sqlite_path = Path(tmp) / "state_5.sqlite"
            conn = sqlite3.connect(str(sqlite_path))
            conn.execute(
                "CREATE TABLE threads (id TEXT PRIMARY KEY, title TEXT, cwd TEXT)"
            )
            sid = "cx-readonly-db-0001-0000-000000000001"
            conn.execute("INSERT INTO threads (id, title, cwd) VALUES (?, ?, ?)",
                         (sid, "Old", "/tmp"))
            conn.commit()
            conn.close()
            sqlite_path.chmod(0o444)
            try:
                adapter = CodexAdapter(pd)
                adapter._sqlite_path = sqlite_path
                server = self._make_server(adapter)
                status, result = self._request(server, "POST",
                                               f"/api/session/{sid}/rename",
                                               {"title": "New Name"})
                self.assertEqual(status, 500)
                self.assertFalse(result["ok"])
                self.assertEqual(result["code"], "native_title_write_failed")
            finally:
                sqlite_path.chmod(0o644)


# ---------------------------------------------------------------------------
# 6.4b Adapter 500-class error tests (schema missing, write failures)
# ---------------------------------------------------------------------------


class TestAdapterErrorCodes(unittest.TestCase):
    """Adapter-level tests for native_title_unavailable and write_failed codes."""

    def test_opencode_title_column_missing_raises_unavailable(self):
        """Session exists but title column missing → native_title_unavailable, not session_not_found."""
        with TemporaryDirectory() as tmp:
            pd = Path(tmp)
            db_path = pd / "opencode.db"
            conn = sqlite3.connect(str(db_path))
            conn.execute(
                "CREATE TABLE session (id TEXT PRIMARY KEY, directory TEXT, agent TEXT)"
            )
            conn.execute(
                "INSERT INTO session (id, directory, agent) VALUES (?, ?, ?)",
                ("existing-session-id-123456789012", "/tmp/proj", "opencode"),
            )
            conn.commit()
            conn.close()
            adapter = OpenCodeAdapter(pd)
            with self.assertRaises(SessionRenameError) as ctx:
                adapter.rename_session("existing-session-id-123456789012", "New Title")
            self.assertEqual(ctx.exception.code, "native_title_unavailable")
            self.assertIn("title", ctx.exception.message.lower())

    def test_codex_title_column_missing_raises_unavailable(self):
        """Thread exists but title column missing → native_title_unavailable."""
        with TemporaryDirectory() as tmp:
            pd = Path(tmp) / "sessions"
            pd.mkdir(parents=True)
            sqlite_path = Path(tmp) / "state_5.sqlite"
            conn = sqlite3.connect(str(sqlite_path))
            conn.execute("CREATE TABLE threads (id TEXT PRIMARY KEY, cwd TEXT)")
            conn.execute("INSERT INTO threads (id, cwd) VALUES (?, ?)",
                         ("existing-thread-id-123456789012", "/tmp"))
            conn.commit()
            conn.close()
            adapter = CodexAdapter(pd)
            adapter._sqlite_path = sqlite_path
            with self.assertRaises(SessionRenameError) as ctx:
                adapter.rename_session("existing-thread-id-123456789012", "New Title")
            self.assertEqual(ctx.exception.code, "native_title_unavailable")

    def test_opencode_readonly_db_raises_write_failed(self):
        """OpenCode DB is read-only → native_title_write_failed."""
        with TemporaryDirectory() as tmp:
            pd = Path(tmp)
            db_path = pd / "opencode.db"
            conn = sqlite3.connect(str(db_path))
            conn.execute(
                "CREATE TABLE session (id TEXT PRIMARY KEY, title TEXT, directory TEXT, "
                "agent TEXT, time_created REAL)"
            )
            conn.execute(
                "INSERT INTO session (id, title, directory, agent, time_created) VALUES (?, ?, ?, ?, ?)",
                ("oc-ro-sess-000000000000000000001", "Old", "/tmp", "opencode", 1700000000),
            )
            conn.commit()
            conn.close()
            db_path.chmod(0o444)
            try:
                adapter = OpenCodeAdapter(pd)
                with self.assertRaises(SessionRenameError) as ctx:
                    adapter.rename_session("oc-ro-sess-000000000000000000001", "New")
                self.assertEqual(ctx.exception.code, "native_title_write_failed")
            finally:
                db_path.chmod(0o644)

    def test_opencode_session_table_missing_raises_unavailable(self):
        """DB exists but session table doesn't → native_title_unavailable."""
        with TemporaryDirectory() as tmp:
            pd = Path(tmp)
            db_path = pd / "opencode.db"
            conn = sqlite3.connect(str(db_path))
            conn.execute("CREATE TABLE something_else (id TEXT)")
            conn.commit()
            conn.close()
            adapter = OpenCodeAdapter(pd)
            with self.assertRaises(SessionRenameError) as ctx:
                adapter.rename_session("any-session-id-0000000000001", "Title")
            self.assertEqual(ctx.exception.code, "native_title_unavailable")
            self.assertIn("session", ctx.exception.message.lower())

    def test_codex_threads_table_missing_raises_unavailable(self):
        """DB exists but threads table doesn't → native_title_unavailable."""
        with TemporaryDirectory() as tmp:
            pd = Path(tmp) / "sessions"
            pd.mkdir(parents=True)
            sqlite_path = Path(tmp) / "state_5.sqlite"
            conn = sqlite3.connect(str(sqlite_path))
            conn.execute("CREATE TABLE something_else (id TEXT)")
            conn.commit()
            conn.close()
            adapter = CodexAdapter(pd)
            adapter._sqlite_path = sqlite_path
            with self.assertRaises(SessionRenameError) as ctx:
                adapter.rename_session("any-id-000000000000000000001", "Title")
            self.assertEqual(ctx.exception.code, "native_title_unavailable")
            self.assertIn("threads", ctx.exception.message.lower())


# ---------------------------------------------------------------------------
# 6.5 Frontend static / DOM smoke tests
# ---------------------------------------------------------------------------






# ---------------------------------------------------------------------------
# 6.5b Behavioral tests: session id hidden from default visible UI
# ---------------------------------------------------------------------------









class TestCodexTimestampPropagation(unittest.TestCase):
    """Codex adapter must propagate created_at/updated_at for non-id disambiguation."""

    def _make_codex_with_timestamps(self, tmp: str):
        pd = Path(tmp) / "sessions"
        session_dir = pd / "2025" / "06" / "03"
        session_dir.mkdir(parents=True)
        sqlite_path = Path(tmp) / "state_5.sqlite"
        conn = sqlite3.connect(str(sqlite_path))
        conn.execute(
            "CREATE TABLE threads (id TEXT PRIMARY KEY, title TEXT, cwd TEXT, "
            "model TEXT, model_provider TEXT, updated_at TEXT, tokens_used INT, "
            "created_at TEXT, rollout_path TEXT)"
        )
        sid = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
        fname = f"rollout-2025-06-03T10-00-00-{sid}.jsonl"
        (session_dir / fname).write_text(json.dumps({
            "type": "response_item", "timestamp": "2025-06-01T10:00:01Z",
            "payload": {"type": "message", "role": "user",
                        "content": [{"type": "input_text", "text": "hi"}]},
        }) + "\n")
        conn.execute(
            "INSERT INTO threads (id, title, cwd, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
            (sid, "Timestamped", "/tmp/proj", "2025-06-01T10:00:00Z", "2025-06-01T11:00:00Z"),
        )
        conn.commit()
        conn.close()
        adapter = CodexAdapter(pd)
        adapter._sqlite_path = sqlite_path
        return adapter, sid

    def test_codex_list_propagates_timestamps(self):
        """list_projects session entries include firstTimestamp/lastTimestamp from SQLite."""
        with TemporaryDirectory() as tmp:
            adapter, sid = self._make_codex_with_timestamps(tmp)
            projects = adapter.list_projects()
            sess = projects[0]["sessions"][0]
            self.assertIsNotNone(sess["firstTimestamp"])
            self.assertIsNotNone(sess["lastTimestamp"])
            self.assertIn("2025-06-01", str(sess["firstTimestamp"]))

    def test_codex_no_timestamps_when_absent(self):
        """When SQLite lacks created_at/updated_at, title/displayName remain readable."""
        with TemporaryDirectory() as tmp:
            pd = Path(tmp) / "sessions"
            session_dir = pd / "2025" / "06" / "03"
            session_dir.mkdir(parents=True)
            sqlite_path = Path(tmp) / "state_5.sqlite"
            conn = sqlite3.connect(str(sqlite_path))
            conn.execute(
                "CREATE TABLE threads (id TEXT PRIMARY KEY, title TEXT, cwd TEXT)"
            )
            sid = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
            fname = f"rollout-2025-06-03T10-00-00-{sid}.jsonl"
            (session_dir / fname).write_text(json.dumps({
                "type": "response_item", "timestamp": "2025-06-01T10:00:01Z",
                "payload": {"type": "message", "role": "user",
                            "content": [{"type": "input_text", "text": "hi"}]},
            }) + "\n")
            conn.execute("INSERT INTO threads (id, title, cwd) VALUES (?, ?, ?)",
                         (sid, "No TS", "/tmp"))
            conn.commit()
            conn.close()
            adapter = CodexAdapter(pd)
            adapter._sqlite_path = sqlite_path
            projects = adapter.list_projects()
            sess = projects[0]["sessions"][0]
            self.assertIsNone(sess["firstTimestamp"])
            self.assertIsNone(sess["lastTimestamp"])
            self.assertEqual(sess["title"], "No TS")
            self.assertEqual(sess["displayName"], "No TS")


class TestCodexOpenCodeConsistency(unittest.TestCase):
    """Codex and OpenCode must behave consistently for session display and rename."""

    def test_both_can_rename(self):
        self.assertTrue(CodexAdapter(Path("/nonexistent")).can_rename_session)
        self.assertTrue(OpenCodeAdapter(Path("/nonexistent")).can_rename_session)

    def test_both_return_title_displayname_canRename(self):
        """Both adapters return the same metadata fields in session entries."""
        required_fields = {"id", "title", "displayName", "canRenameSession",
                           "firstTimestamp", "lastTimestamp"}
        # Codex
        with TemporaryDirectory() as tmp:
            pd = Path(tmp) / "sessions"
            session_dir = pd / "2025" / "06" / "03"
            session_dir.mkdir(parents=True)
            sqlite_path = Path(tmp) / "state_5.sqlite"
            conn = sqlite3.connect(str(sqlite_path))
            conn.execute(
                "CREATE TABLE threads (id TEXT PRIMARY KEY, title TEXT, cwd TEXT, "
                "model TEXT, model_provider TEXT, updated_at TEXT, tokens_used INT, "
                "created_at TEXT, rollout_path TEXT)"
            )
            sid = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
            fname = f"rollout-2025-06-03T10-00-00-{sid}.jsonl"
            (session_dir / fname).write_text(json.dumps({
                "type": "response_item", "timestamp": "2025-06-01T10:00:01Z",
                "payload": {"type": "message", "role": "user",
                            "content": [{"type": "input_text", "text": "hi"}]},
            }) + "\n")
            conn.execute("INSERT INTO threads (id, title, cwd) VALUES (?, ?, ?)",
                         (sid, "Codex Title", "/tmp"))
            conn.commit()
            conn.close()
            adapter = CodexAdapter(pd)
            adapter._sqlite_path = sqlite_path
            codex_sess = adapter.list_projects()[0]["sessions"][0]
            self.assertTrue(required_fields.issubset(set(codex_sess.keys())))

        # OpenCode
        with TemporaryDirectory() as tmp:
            pd = Path(tmp)
            db_path = pd / "opencode.db"
            conn = sqlite3.connect(str(db_path))
            conn.execute(
                "CREATE TABLE session (id TEXT PRIMARY KEY, title TEXT, directory TEXT, "
                "agent TEXT, model TEXT, time_created REAL, time_updated REAL, "
                "tokens_input INT, tokens_output INT, tokens_reasoning INT, "
                "tokens_cache_read INT, tokens_cache_write INT, cost REAL, project_id TEXT)"
            )
            conn.execute(
                "CREATE TABLE project (id TEXT PRIMARY KEY, name TEXT, worktree TEXT)"
            )
            conn.execute(
                "INSERT INTO session (id, title, directory, agent, time_created) "
                "VALUES (?, ?, ?, ?, ?)",
                ("oc-session-001", "OC Title", "/tmp/proj", "opencode", 1700000000),
            )
            conn.commit()
            conn.close()
            adapter = OpenCodeAdapter(pd)
            oc_sess = adapter.list_projects()[0]["sessions"][0]
            self.assertTrue(required_fields.issubset(set(oc_sess.keys())))

    def test_both_rename_returns_same_shape(self):
        """Both adapters' rename_session return dict has the same keys."""
        expected_keys = {"title", "displayName", "canRenameSession"}
        # Codex
        with TemporaryDirectory() as tmp:
            pd = Path(tmp) / "sessions"
            session_dir = pd / "2025" / "06" / "03"
            session_dir.mkdir(parents=True)
            sqlite_path = Path(tmp) / "state_5.sqlite"
            conn = sqlite3.connect(str(sqlite_path))
            conn.execute(
                "CREATE TABLE threads (id TEXT PRIMARY KEY, title TEXT, cwd TEXT, "
                "model TEXT, model_provider TEXT, updated_at TEXT, tokens_used INT, "
                "created_at TEXT, rollout_path TEXT)"
            )
            sid = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
            fname = f"rollout-2025-06-03T10-00-00-{sid}.jsonl"
            (session_dir / fname).write_text(json.dumps({
                "type": "response_item", "timestamp": "2025-06-01T10:00:01Z",
                "payload": {"type": "message", "role": "user",
                            "content": [{"type": "input_text", "text": "hi"}]},
            }) + "\n")
            conn.execute("INSERT INTO threads (id, title, cwd) VALUES (?, ?, ?)",
                         (sid, "Old", "/tmp"))
            conn.commit()
            conn.close()
            adapter = CodexAdapter(pd)
            adapter._sqlite_path = sqlite_path
            result = adapter.rename_session(sid, "New")
            self.assertTrue(expected_keys.issubset(set(result.keys())))

        # OpenCode
        with TemporaryDirectory() as tmp:
            pd = Path(tmp)
            db_path = pd / "opencode.db"
            conn = sqlite3.connect(str(db_path))
            conn.execute(
                "CREATE TABLE session (id TEXT PRIMARY KEY, title TEXT, directory TEXT, "
                "agent TEXT, model TEXT, time_created REAL, time_updated REAL, "
                "tokens_input INT, tokens_output INT, tokens_reasoning INT, "
                "tokens_cache_read INT, tokens_cache_write INT, cost REAL, project_id TEXT)"
            )
            conn.execute(
                "INSERT INTO session (id, title, directory, agent, time_created) "
                "VALUES (?, ?, ?, ?, ?)",
                ("oc-session-001", "Old", "/tmp/proj", "opencode", 1700000000),
            )
            conn.commit()
            conn.close()
            adapter = OpenCodeAdapter(pd)
            result = adapter.rename_session("oc-session-001", "New")
            self.assertTrue(expected_keys.issubset(set(result.keys())))


# ---------------------------------------------------------------------------
# 6.5c Timestamp normalization tests
# ---------------------------------------------------------------------------




class TestOpenCodeTimestampNormalization(unittest.TestCase):
    """OpenCode adapter must return ISO timestamps in list and load."""

    def _make_env(self, tmp: str, time_created=1700000000, time_updated=1700003600):
        pd = Path(tmp)
        db_path = pd / "opencode.db"
        conn = sqlite3.connect(str(db_path))
        conn.execute(
            "CREATE TABLE session (id TEXT PRIMARY KEY, title TEXT, directory TEXT, "
            "agent TEXT, model TEXT, time_created REAL, time_updated REAL, "
            "tokens_input INT, tokens_output INT, tokens_reasoning INT, "
            "tokens_cache_read INT, tokens_cache_write INT, cost REAL, project_id TEXT)"
        )
        conn.execute(
            "CREATE TABLE project (id TEXT PRIMARY KEY, name TEXT, worktree TEXT)"
        )
        conn.execute(
            "CREATE TABLE message (id TEXT PRIMARY KEY, session_id TEXT, role TEXT, time_created REAL)"
        )
        conn.execute(
            "CREATE TABLE part (id TEXT PRIMARY KEY, message_id TEXT, data TEXT, time_created REAL)"
        )
        conn.execute(
            "CREATE TABLE session_message (session_id TEXT, message_id TEXT)"
        )
        conn.execute(
            "INSERT INTO session (id, title, directory, agent, time_created, time_updated) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            ("oc-ts-001", "TS Test", "/tmp/proj", "opencode", time_created, time_updated),
        )
        conn.commit()
        conn.close()
        return OpenCodeAdapter(pd)

    def test_list_projects_returns_iso(self):
        with TemporaryDirectory() as tmp:
            adapter = self._make_env(tmp)
            sess = adapter.list_projects()[0]["sessions"][0]
            ts = sess["firstTimestamp"]
            self.assertIsNotNone(ts)
            self.assertIn("2023", ts)
            self.assertIn("T", ts)  # ISO format
            # Must NOT be raw epoch string
            self.assertNotEqual(ts, "1700000000.0")

    def test_list_sessions_returns_iso(self):
        with TemporaryDirectory() as tmp:
            adapter = self._make_env(tmp)
            sess = adapter.list_sessions()[0]
            ts = sess["firstTimestamp"]
            self.assertIsNotNone(ts)
            self.assertIn("2023", ts)
            self.assertIn("T", ts)

    def test_load_session_returns_iso(self):
        with TemporaryDirectory() as tmp:
            adapter = self._make_env(tmp)
            data = adapter.load_session("oc-ts-001")
            self.assertIsNotNone(data)
            ts = data["firstTimestamp"]
            self.assertIsNotNone(ts)
            self.assertIn("2023", ts)
            self.assertIn("T", ts)
            # Title bar and selector data source must be consistent
            self.assertEqual(ts, adapter.list_projects()[0]["sessions"][0]["firstTimestamp"])

    def test_load_session_includes_lastTimestamp(self):
        with TemporaryDirectory() as tmp:
            adapter = self._make_env(tmp)
            data = adapter.load_session("oc-ts-001")
            self.assertIsNotNone(data.get("lastTimestamp"))
            self.assertIn("2023", data["lastTimestamp"])

    def test_null_timestamps_return_none(self):
        with TemporaryDirectory() as tmp:
            pd = Path(tmp)
            db_path = pd / "opencode.db"
            conn = sqlite3.connect(str(db_path))
            conn.execute(
                "CREATE TABLE session (id TEXT PRIMARY KEY, title TEXT, directory TEXT, "
                "agent TEXT, model TEXT, time_created REAL, time_updated REAL, "
                "tokens_input INT, tokens_output INT, tokens_reasoning INT, "
                "tokens_cache_read INT, tokens_cache_write INT, cost REAL, project_id TEXT)"
            )
            conn.execute(
                "CREATE TABLE project (id TEXT PRIMARY KEY, name TEXT, worktree TEXT)"
            )
            conn.execute(
                "CREATE TABLE message (id TEXT PRIMARY KEY, session_id TEXT, role TEXT, time_created REAL)"
            )
            conn.execute(
                "CREATE TABLE part (id TEXT PRIMARY KEY, message_id TEXT, data TEXT, time_created REAL)"
            )
            conn.execute(
                "CREATE TABLE session_message (session_id TEXT, message_id TEXT)"
            )
            conn.execute(
                "INSERT INTO session (id, title, directory, agent) VALUES (?, ?, ?, ?)",
                ("oc-null-ts", "Null TS", "/tmp/proj", "opencode"),
            )
            conn.commit()
            conn.close()
            adapter = OpenCodeAdapter(pd)
            sess = adapter.list_projects()[0]["sessions"][0]
            self.assertIsNone(sess["firstTimestamp"])
            self.assertIsNone(sess["lastTimestamp"])
            data = adapter.load_session("oc-null-ts")
            self.assertIsNone(data["firstTimestamp"])
            self.assertIsNone(data["lastTimestamp"])

    def test_invalid_timestamp_strings_return_none(self):
        """Invalid OpenCode timestamp strings must not be returned verbatim."""
        with TemporaryDirectory() as tmp:
            adapter = self._make_env(
                tmp,
                time_created="dirty-created",
                time_updated="not a timestamp",
            )
            sess = adapter.list_projects()[0]["sessions"][0]
            self.assertIsNone(sess["firstTimestamp"])
            self.assertIsNone(sess["lastTimestamp"])
            self.assertNotEqual(sess["firstTimestamp"], "dirty-created")
            data = adapter.load_session("oc-ts-001")
            self.assertIsNone(data["firstTimestamp"])
            self.assertIsNone(data["lastTimestamp"])


class TestCodexTimestampNormalization(unittest.TestCase):
    """Codex adapter must normalize SQLite timestamps to ISO."""

    def _make_env(self, tmp: str, created_at="2025-06-01T10:00:00Z", updated_at="2025-06-01T11:00:00Z"):
        pd = Path(tmp) / "sessions"
        session_dir = pd / "2025" / "06" / "03"
        session_dir.mkdir(parents=True)
        sqlite_path = Path(tmp) / "state_5.sqlite"
        conn = sqlite3.connect(str(sqlite_path))
        conn.execute(
            "CREATE TABLE threads (id TEXT PRIMARY KEY, title TEXT, cwd TEXT, "
            "model TEXT, model_provider TEXT, updated_at TEXT, tokens_used INT, "
            "created_at TEXT, rollout_path TEXT)"
        )
        sid = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
        fname = f"rollout-2025-06-03T10-00-00-{sid}.jsonl"
        (session_dir / fname).write_text(json.dumps({
            "type": "response_item", "timestamp": "2025-06-01T10:00:01Z",
            "payload": {"type": "message", "role": "user",
                        "content": [{"type": "input_text", "text": "hi"}]},
        }) + "\n")
        conn.execute(
            "INSERT INTO threads (id, title, cwd, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
            (sid, "TS Test", "/tmp/proj", created_at, updated_at),
        )
        conn.commit()
        conn.close()
        adapter = CodexAdapter(pd)
        adapter._sqlite_path = sqlite_path
        return adapter, sid

    def test_list_projects_iso_string(self):
        """ISO strings pass through as valid timestamps."""
        with TemporaryDirectory() as tmp:
            adapter, sid = self._make_env(tmp)
            sess = adapter.list_projects()[0]["sessions"][0]
            self.assertIsNotNone(sess["firstTimestamp"])
            self.assertIn("2025", sess["firstTimestamp"])

    def test_list_projects_unix_seconds(self):
        """Unix seconds stored as TEXT are normalized to ISO."""
        with TemporaryDirectory() as tmp:
            adapter, sid = self._make_env(tmp, created_at="1717200000", updated_at="1717203600")
            sess = adapter.list_projects()[0]["sessions"][0]
            self.assertIsNotNone(sess["firstTimestamp"])
            self.assertIn("2024", sess["firstTimestamp"])
            self.assertNotIn("1970", sess["firstTimestamp"])

    def test_load_session_returns_normalized_timestamps(self):
        """load_session returns firstTimestamp/lastTimestamp consistent with list."""
        with TemporaryDirectory() as tmp:
            adapter, sid = self._make_env(tmp)
            data = adapter.load_session(sid)
            list_sess = adapter.list_projects()[0]["sessions"][0]
            self.assertIsNotNone(data["firstTimestamp"])
            self.assertEqual(data["firstTimestamp"], list_sess["firstTimestamp"])
            self.assertEqual(data["lastTimestamp"], list_sess["lastTimestamp"])

    def test_load_session_unix_seconds(self):
        """load_session normalizes Unix seconds from SQLite."""
        with TemporaryDirectory() as tmp:
            adapter, sid = self._make_env(tmp, created_at="1717200000", updated_at="1717203600")
            data = adapter.load_session(sid)
            self.assertIsNotNone(data["firstTimestamp"])
            self.assertIn("2024", data["firstTimestamp"])
            self.assertNotIn("1970", data["firstTimestamp"])

    def test_missing_timestamps_return_none(self):
        """When created_at/updated_at are absent, timestamps are None."""
        with TemporaryDirectory() as tmp:
            pd = Path(tmp) / "sessions"
            session_dir = pd / "2025" / "06" / "03"
            session_dir.mkdir(parents=True)
            sqlite_path = Path(tmp) / "state_5.sqlite"
            conn = sqlite3.connect(str(sqlite_path))
            conn.execute(
                "CREATE TABLE threads (id TEXT PRIMARY KEY, title TEXT, cwd TEXT)"
            )
            sid = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
            fname = f"rollout-2025-06-03T10-00-00-{sid}.jsonl"
            (session_dir / fname).write_text(json.dumps({
                "type": "response_item", "timestamp": "2025-06-01T10:00:01Z",
                "payload": {"type": "message", "role": "user",
                            "content": [{"type": "input_text", "text": "hi"}]},
            }) + "\n")
            conn.execute("INSERT INTO threads (id, title, cwd) VALUES (?, ?, ?)",
                         (sid, "No TS", "/tmp"))
            conn.commit()
            conn.close()
            adapter = CodexAdapter(pd)
            adapter._sqlite_path = sqlite_path
            sess = adapter.list_projects()[0]["sessions"][0]
            self.assertIsNone(sess["firstTimestamp"])
            self.assertIsNone(sess["lastTimestamp"])
            data = adapter.load_session(sid)
            self.assertIsNone(data["firstTimestamp"])
            self.assertIsNone(data["lastTimestamp"])
            self.assertEqual(data["title"], "No TS")
            self.assertEqual(data["displayName"], "No TS")

    def test_invalid_timestamp_strings_return_none(self):
        """Invalid SQLite timestamp strings must not be returned verbatim."""
        with TemporaryDirectory() as tmp:
            adapter, sid = self._make_env(
                tmp,
                created_at="dirty-created",
                updated_at="not a timestamp",
            )
            sess = adapter.list_projects()[0]["sessions"][0]
            self.assertIsNone(sess["firstTimestamp"])
            self.assertIsNone(sess["lastTimestamp"])
            self.assertNotEqual(sess["firstTimestamp"], "dirty-created")
            data = adapter.load_session(sid)
            self.assertIsNone(data["firstTimestamp"])
            self.assertIsNone(data["lastTimestamp"])




# ---------------------------------------------------------------------------
# 6.6 Non-regression: existing adapter tests still pass (run separately)
# ---------------------------------------------------------------------------

class TestNonRegressionImports(unittest.TestCase):
    """Verify key modules still import cleanly."""

    def test_import_adapters(self):
        from ccwhat.adapters.base import AgentAdapter, SessionRenameError
        from ccwhat.adapters.claude import ClaudeAdapter
        from ccwhat.adapters.codex import CodexAdapter
        from ccwhat.adapters.opencode import OpenCodeAdapter
        from ccwhat.adapters.registry import create_adapter

    def test_import_viewer_server(self):
        from viewer.server import create_server


if __name__ == "__main__":
    unittest.main()
