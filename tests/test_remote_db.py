"""Remote libSQL adapter checks. Existing suites still use local SQLite.

These tests never open the tracked kids_town.db and never use live PINs.
"""
from __future__ import annotations

import hashlib
import os
import sqlite3
import tempfile

import pytest

import kids_town_db
from scripts.copy_sqlite_to_remote import copy_database


REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PROD_DB = os.path.join(REPO, "kids_town.db")


@pytest.fixture
def remote_env(tmp_path, monkeypatch):
    db_path = tmp_path / "remote-adapter.db"
    monkeypatch.setenv("TURSO_DATABASE_URL", f"file:{db_path}")
    monkeypatch.delenv("TURSO_AUTH_TOKEN", raising=False)
    monkeypatch.delenv("LIBSQL_URL", raising=False)
    monkeypatch.delenv("LIBSQL_AUTH_TOKEN", raising=False)
    monkeypatch.delenv("VERCEL", raising=False)
    return str(db_path)


def test_default_connect_uses_local_sqlite(tmp_path, monkeypatch):
    monkeypatch.delenv("TURSO_DATABASE_URL", raising=False)
    monkeypatch.delenv("LIBSQL_URL", raising=False)
    path = str(tmp_path / "local.db")
    conn = kids_town_db.connect(path)
    try:
        assert isinstance(conn, sqlite3.Connection)
        conn.execute("CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT)")
        conn.execute("INSERT INTO t (name) VALUES (?)", ("local",))
        conn.commit()
        row = conn.execute("SELECT name FROM t").fetchone()
        assert row[0] == "local"
    finally:
        conn.close()
    assert os.path.isfile(path)
    assert not kids_town_db.using_remote_database()


def test_remote_adapter_reads_and_writes_with_row_keys(remote_env):
    assert kids_town_db.using_remote_database()
    conn = kids_town_db.connect("/unused/local.db")
    try:
        conn.row_factory = sqlite3.Row
        conn.execute(
            "CREATE TABLE kids (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, points INTEGER)"
        )
        cur = conn.execute(
            "INSERT INTO kids (name, points) VALUES (?, ?)",
            ("adapter-kid", 12),
        )
        conn.commit()
        assert cur.lastrowid == 1
        row = conn.execute("SELECT * FROM kids WHERE id=?", (1,)).fetchone()
        assert row["name"] == "adapter-kid"
        assert row["points"] == 12
        assert dict(row)["name"] == "adapter-kid"
        conn.execute("UPDATE kids SET points=? WHERE id=?", (20, 1))
        conn.commit()
        updated = conn.execute("SELECT points FROM kids WHERE id=1").fetchone()
        assert updated["points"] == 20
        cols = [r[1] for r in conn.execute("PRAGMA table_info(kids)").fetchall()]
        assert "points" in cols
    finally:
        conn.close()
    assert os.path.isfile(remote_env)
    # Remote mode must not create or write the unused local path.
    assert not os.path.exists("/unused/local.db")


def test_remote_adapter_maps_sqlite_errors(remote_env):
    conn = kids_town_db.connect("/unused/local.db")
    try:
        conn.execute("CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT UNIQUE)")
        conn.execute("INSERT INTO t (id, name) VALUES (1, 'a')")
        conn.commit()
        with pytest.raises(sqlite3.IntegrityError):
            conn.execute("INSERT INTO t (id, name) VALUES (1, 'b')")
        with pytest.raises(sqlite3.OperationalError):
            conn.execute("SELECT * FROM missing_table")
        with pytest.raises(sqlite3.OperationalError):
            conn.execute("ALTER TABLE t ADD COLUMN name TEXT")
    finally:
        conn.close()


def test_copy_rehashes_plaintext_pin_and_leaves_sha256(tmp_path, remote_env, monkeypatch):
    source = tmp_path / "source.db"
    src = sqlite3.connect(source)
    src.executescript(
        """
        CREATE TABLE kids (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL
        );
        CREATE TABLE kid_auth (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            kid_id INTEGER NOT NULL UNIQUE,
            pin TEXT
        );
        CREATE TABLE parents (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT NOT NULL UNIQUE,
            password TEXT NOT NULL
        );
        INSERT INTO kids (id, name) VALUES (1, 'copy-kid');
        INSERT INTO kid_auth (kid_id, pin) VALUES (1, '2468');
        """
    )
    sha = hashlib.sha256(b"legacy-parent").hexdigest()
    src.execute(
        "INSERT INTO parents (username, password) VALUES (?, ?)",
        ("legacy-parent", sha),
    )
    src.commit()
    src.close()

    copy_database(str(source), replace=False)

    dest = kids_town_db.connect("/unused/local.db")
    dest.row_factory = sqlite3.Row
    try:
        pin = dest.execute("SELECT pin FROM kid_auth WHERE kid_id=1").fetchone()["pin"]
        assert pin != "2468"
        assert pin.startswith("$2")
        stored = dest.execute(
            "SELECT password FROM parents WHERE username=?",
            ("legacy-parent",),
        ).fetchone()["password"]
        assert stored == sha
        name = dest.execute("SELECT name FROM kids WHERE id=1").fetchone()["name"]
        assert name == "copy-kid"
    finally:
        dest.close()

    # Source file is unchanged, including the plaintext PIN.
    check = sqlite3.connect(source)
    try:
        assert check.execute("SELECT pin FROM kid_auth WHERE kid_id=1").fetchone()[0] == "2468"
    finally:
        check.close()


def test_flask_health_and_login_round_trip_on_remote_adapter(remote_env, monkeypatch):
    monkeypatch.setenv("KIDS_TOWN_SKIP_BOOTSTRAP", "1")
    import backend_v2 as b

    b.app.config["TESTING"] = True
    b.app.config["SECRET_KEY"] = "remote-adapter-test-secret"
    b.bootstrap_runtime()

    client = b.app.test_client()
    health = client.get("/api/health")
    assert health.status_code == 200

    login = client.post(
        "/api/auth/login",
        json={"username": "preview_kid", "password": b.PREVIEW_KID_PIN},
    )
    assert login.status_code == 200, login.get_data(as_text=True)

    conn = kids_town_db.connect("/unused/local.db")
    conn.row_factory = sqlite3.Row
    try:
        kid = conn.execute(
            "SELECT username, points FROM kids WHERE username=?",
            ("preview_kid",),
        ).fetchone()
        assert kid["username"] == "preview_kid"
        pin = conn.execute(
            "SELECT pin FROM kid_auth WHERE kid_id=(SELECT id FROM kids WHERE username=?)",
            ("preview_kid",),
        ).fetchone()["pin"]
        assert pin.startswith("$2")
        marker = conn.execute(
            "SELECT value FROM system_config WHERE key=?",
            ("schema_bootstrap_version",),
        ).fetchone()
        assert marker["value"] == b.SCHEMA_BOOTSTRAP_VERSION
    finally:
        conn.close()


def _schema_marker(conn):
    conn.row_factory = sqlite3.Row
    try:
        row = conn.execute(
            "SELECT value FROM system_config WHERE key=?",
            ("schema_bootstrap_version",),
        ).fetchone()
    except sqlite3.OperationalError:
        return None
    return None if row is None else row["value"]


def test_empty_remote_db_runs_full_first_bootstrap(remote_env, monkeypatch):
    monkeypatch.setenv("KIDS_TOWN_SKIP_BOOTSTRAP", "1")
    import backend_v2 as b

    conn = kids_town_db.connect("/unused/local.db")
    try:
        assert _schema_marker(conn) is None
        tables = {
            r[0]
            for r in conn.execute(
                "SELECT name FROM sqlite_master WHERE type='table'"
            ).fetchall()
        }
        assert "kids" not in tables
    finally:
        conn.close()

    b.bootstrap_runtime()

    conn = kids_town_db.connect("/unused/local.db")
    conn.row_factory = sqlite3.Row
    try:
        assert _schema_marker(conn) == b.SCHEMA_BOOTSTRAP_VERSION
        kid = conn.execute(
            "SELECT username FROM kids WHERE username=?",
            ("preview_kid",),
        ).fetchone()
        assert kid["username"] == "preview_kid"
        buildings = conn.execute("SELECT COUNT(*) AS n FROM building_defs").fetchone()["n"]
        assert buildings > 0
    finally:
        conn.close()


def test_later_remote_cold_start_skips_full_bootstrap(remote_env, monkeypatch):
    monkeypatch.setenv("KIDS_TOWN_SKIP_BOOTSTRAP", "1")
    import backend_v2 as b

    b.bootstrap_runtime()

    def fail_if_called(*_args, **_kwargs):
        raise AssertionError("full remote bootstrap must not repeat after the marker is set")

    monkeypatch.setattr(b, "init_db", fail_if_called)
    monkeypatch.setattr(b, "migrate_db", fail_if_called)
    monkeypatch.setattr(b, "migrate_db_v3", fail_if_called)
    monkeypatch.setattr(b, "migrate_db_v4", fail_if_called)
    monkeypatch.setattr(b, "seed_building_defs", fail_if_called)
    monkeypatch.setattr(b, "seed_skill_defs", fail_if_called)
    monkeypatch.setattr(b, "ensure_preview_kid", fail_if_called)

    b.bootstrap_runtime()

    conn = kids_town_db.connect("/unused/local.db")
    try:
        assert _schema_marker(conn) == b.SCHEMA_BOOTSTRAP_VERSION
    finally:
        conn.close()


def test_outdated_remote_schema_marker_reruns_bootstrap(remote_env, monkeypatch):
    monkeypatch.setenv("KIDS_TOWN_SKIP_BOOTSTRAP", "1")
    import backend_v2 as b

    b.bootstrap_runtime()
    conn = kids_town_db.connect("/unused/local.db")
    try:
        conn.execute(
            "UPDATE system_config SET value=? WHERE key=?",
            ("0", "schema_bootstrap_version"),
        )
        conn.commit()
    finally:
        conn.close()

    calls = {"init_db": 0}
    real_init = b.init_db

    def counting_init():
        calls["init_db"] += 1
        return real_init()

    monkeypatch.setattr(b, "init_db", counting_init)
    b.bootstrap_runtime()
    assert calls["init_db"] == 1

    conn = kids_town_db.connect("/unused/local.db")
    try:
        assert _schema_marker(conn) == b.SCHEMA_BOOTSTRAP_VERSION
    finally:
        conn.close()


def test_local_sqlite_bootstrap_ignores_remote_schema_marker(tmp_path, monkeypatch):
    monkeypatch.delenv("TURSO_DATABASE_URL", raising=False)
    monkeypatch.delenv("LIBSQL_URL", raising=False)
    monkeypatch.delenv("VERCEL", raising=False)
    monkeypatch.setenv("KIDS_TOWN_SKIP_BOOTSTRAP", "1")
    import backend_v2 as b

    db_path = str(tmp_path / "local-bootstrap.db")
    old = b.DB_PATH
    b.DB_PATH = db_path
    try:
        assert not kids_town_db.using_remote_database()
        b.bootstrap_runtime()
        conn = sqlite3.connect(db_path)
        try:
            marker = _schema_marker(conn)
            assert marker is None
            kid = conn.execute(
                "SELECT username FROM kids WHERE username=?",
                ("preview_kid",),
            ).fetchone()
            assert kid[0] == "preview_kid"
        finally:
            conn.close()

        calls = {"init_db": 0}
        real_init = b.init_db

        def counting_init():
            calls["init_db"] += 1
            return real_init()

        monkeypatch.setattr(b, "init_db", counting_init)
        b.bootstrap_runtime()
        assert calls["init_db"] == 1
        conn = sqlite3.connect(db_path)
        try:
            assert _schema_marker(conn) is None
        finally:
            conn.close()
    finally:
        b.DB_PATH = old


def test_importing_remote_app_does_not_open_the_database(tmp_path):
    db_path = tmp_path / "import-remote.db"
    env = os.environ.copy()
    env["TURSO_DATABASE_URL"] = f"file:{db_path}"
    env.pop("TURSO_AUTH_TOKEN", None)
    env.pop("LIBSQL_URL", None)
    env.pop("LIBSQL_AUTH_TOKEN", None)
    env.pop("VERCEL", None)
    env.pop("KIDS_TOWN_SKIP_BOOTSTRAP", None)
    script = r"""
import kids_town_db
opens = []
real = kids_town_db.connect

def wrapped(*args, **kwargs):
    opens.append(1)
    return real(*args, **kwargs)

kids_town_db.connect = wrapped
import backend_v2
print(len(opens))
"""
    result = __import__("subprocess").run(
        [os.environ.get("PYTHON", "python3"), "-c", script],
        cwd=REPO,
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )
    assert result.returncode == 0, result.stderr
    assert result.stdout.strip() == "0"
    assert not db_path.exists()


def test_static_requests_do_not_open_remote_database(remote_env, monkeypatch):
    monkeypatch.delenv("KIDS_TOWN_SKIP_BOOTSTRAP", raising=False)
    import backend_v2 as b

    opens = {"n": 0}
    real_open = b._open_db

    def counting_open(*args, **kwargs):
        opens["n"] += 1
        return real_open(*args, **kwargs)

    monkeypatch.setattr(b, "_open_db", counting_open)
    old_testing = b.app.config.get("TESTING")
    b.app.config["TESTING"] = False
    try:
        client = b.app.test_client()
        for url in (
            "/kids/?art=abc",
            "/kids/",
            "/kids/index.html",
            "/kids/town-four-scene.css",
            "/kids/town-four-scene.js",
            "/assets-c/login-hero.png",
            "/assets-c/house.png",
        ):
            response = client.get(url)
            assert response.status_code == 200, url
        assert opens["n"] == 0
    finally:
        b.app.config["TESTING"] = old_testing


def test_failed_stale_expedition_cleanup_closes_connection(monkeypatch):
    import backend_v2 as b

    closed = {"n": 0}

    class BoomConn:
        def execute(self, *_args, **_kwargs):
            raise sqlite3.OperationalError("cleanup failed")

        def commit(self):
            raise AssertionError("commit should not run after execute failure")

        def close(self):
            closed["n"] += 1

    monkeypatch.setattr(b, "_open_db", lambda *_args, **_kwargs: BoomConn())
    b._clean_stale_expeditions()
    assert closed["n"] == 1


def test_login_server_error_returns_json_not_credential_failure(remote_env, monkeypatch):
    monkeypatch.setenv("KIDS_TOWN_SKIP_BOOTSTRAP", "1")
    import backend_v2 as b

    b.bootstrap_runtime()

    def boom():
        raise RuntimeError("database unavailable")

    monkeypatch.setattr(b, "get_db", boom)
    old_testing = b.app.config.get("TESTING")
    old_propagate = b.app.config.get("PROPAGATE_EXCEPTIONS")
    b.app.config["TESTING"] = True
    b.app.config["PROPAGATE_EXCEPTIONS"] = False
    b.app.config["SECRET_KEY"] = "remote-adapter-test-secret"
    try:
        client = b.app.test_client()
        response = client.post(
            "/api/auth/login",
            json={"username": "synth_kid", "password": "1357"},
        )
        assert response.status_code == 500
        assert response.is_json
        payload = response.get_json()
        assert payload["error"] == "伺服器錯誤，請稍後再試。"
        assert "PIN" not in payload["error"]
        assert "密碼" not in payload["error"]
    finally:
        b.app.config["TESTING"] = old_testing
        b.app.config["PROPAGATE_EXCEPTIONS"] = old_propagate


def test_tracked_kids_town_db_is_not_the_remote_target(remote_env):
    before = None
    if os.path.isfile(PROD_DB):
        before = open(PROD_DB, "rb").read()
    conn = kids_town_db.connect(PROD_DB)
    try:
        conn.execute("CREATE TABLE IF NOT EXISTS remote_probe (id INTEGER)")
        conn.commit()
    finally:
        conn.close()
    if before is not None:
        assert open(PROD_DB, "rb").read() == before
