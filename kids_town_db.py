"""Database connections for Kids Town.

Default: local SQLite via sqlite3, same as before (kids_town.db next to the code).
When TURSO_DATABASE_URL (or LIBSQL_URL) is a remote libSQL URL, connections go to
that database through the libsql driver, with a sqlite3-compatible wrapper so
existing SQL and row access keep working.

Vercel functions cannot keep a local SQLite file across requests, so a Vercel
trial must set the remote URL. Local Preview stays on the SQLite file unless
those variables are set.
"""
from __future__ import annotations

import os
import sqlite3

_REMOTE_PREFIXES = ("libsql://", "https://", "http://", "wss://", "ws://")


def remote_database_url():
    """Return the configured remote database URL, or empty if unset."""
    return (
        os.environ.get("TURSO_DATABASE_URL")
        or os.environ.get("LIBSQL_URL")
        or ""
    ).strip()


def remote_auth_token():
    return (
        os.environ.get("TURSO_AUTH_TOKEN")
        or os.environ.get("LIBSQL_AUTH_TOKEN")
        or ""
    ).strip()


def using_remote_database():
    """True when a remote libSQL/Turso URL is configured."""
    url = remote_database_url()
    if not url:
        return False
    lower = url.lower()
    if lower.startswith(_REMOTE_PREFIXES):
        return True
    # Local adapter testing: file:/path or an absolute .db path.
    if lower.startswith("file:"):
        return True
    if os.path.isabs(url) and url.endswith(".db"):
        return True
    return False


def on_vercel():
    return bool(os.environ.get("VERCEL"))


def require_durable_database_on_vercel():
    """Vercel must not fall back to an ephemeral local SQLite file."""
    if on_vercel() and not using_remote_database():
        raise RuntimeError(
            "Kids Town on Vercel needs a remote libSQL database. "
            "Set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN. "
            "Local Preview keeps using kids_town.db when those are unset."
        )


class Row:
    """sqlite3.Row stand-in: index, key, keys(), and dict(row) all work."""

    def __init__(self, keys, values):
        self._keys = list(keys)
        self._values = tuple(values)
        self._map = {k: v for k, v in zip(self._keys, self._values)}

    def keys(self):
        return list(self._keys)

    def __getitem__(self, key):
        if isinstance(key, (int, slice)):
            return self._values[key]
        return self._map[key]

    def __iter__(self):
        return iter(self._values)

    def __len__(self):
        return len(self._values)

    def __contains__(self, key):
        return key in self._map

    def __repr__(self):
        pairs = ", ".join(f"{k}={self._map[k]!r}" for k in self._keys)
        return f"Row({pairs})"


def _column_keys(description):
    if not description:
        return []
    return [col[0] for col in description]


def _map_db_error(exc):
    msg = str(exc)
    lower = msg.lower()
    if "constraint" in lower or "unique" in lower:
        raise sqlite3.IntegrityError(msg) from exc
    raise sqlite3.OperationalError(msg) from exc


class CursorWrapper:
    def __init__(self, cursor, connection):
        self._cursor = cursor
        self._connection = connection

    @property
    def lastrowid(self):
        return self._cursor.lastrowid

    @property
    def rowcount(self):
        return self._cursor.rowcount

    @property
    def description(self):
        return self._cursor.description

    def execute(self, sql, parameters=()):
        try:
            self._cursor.execute(sql, parameters)
        except Exception as exc:
            _map_db_error(exc)
        return self

    def executemany(self, sql, seq_of_parameters):
        try:
            self._cursor.executemany(sql, seq_of_parameters)
        except Exception as exc:
            _map_db_error(exc)
        return self

    def executescript(self, sql_script):
        try:
            self._cursor.executescript(sql_script)
        except Exception as exc:
            _map_db_error(exc)
        return self

    def _apply(self, row):
        if row is None:
            return None
        factory = self._connection.row_factory
        if factory is None:
            return row
        keys = _column_keys(self._cursor.description)
        if factory is sqlite3.Row or factory is Row:
            return Row(keys, row)
        if callable(factory):
            return factory(self, row)
        return row

    def fetchone(self):
        return self._apply(self._cursor.fetchone())

    def fetchall(self):
        return [self._apply(row) for row in self._cursor.fetchall()]

    def fetchmany(self, size=None):
        rows = self._cursor.fetchmany() if size is None else self._cursor.fetchmany(size)
        return [self._apply(row) for row in rows]

    def close(self):
        close = getattr(self._cursor, "close", None)
        if close:
            close()

    def __iter__(self):
        while True:
            row = self.fetchone()
            if row is None:
                break
            yield row


class ConnectionWrapper:
    """Make a libsql connection look like sqlite3 for Kids Town."""

    def __init__(self, conn):
        self._conn = conn
        self.row_factory = None

    def cursor(self):
        return CursorWrapper(self._conn.cursor(), self)

    def execute(self, sql, parameters=()):
        try:
            cursor = self._conn.execute(sql, parameters)
        except Exception as exc:
            _map_db_error(exc)
        return CursorWrapper(cursor, self)

    def executemany(self, sql, seq_of_parameters):
        try:
            cursor = self._conn.executemany(sql, seq_of_parameters)
        except Exception as exc:
            _map_db_error(exc)
        return CursorWrapper(cursor, self)

    def executescript(self, sql_script):
        try:
            self._conn.executescript(sql_script)
        except Exception as exc:
            _map_db_error(exc)
        return self

    def commit(self):
        try:
            self._conn.commit()
        except Exception as exc:
            _map_db_error(exc)

    def rollback(self):
        try:
            self._conn.rollback()
        except Exception as exc:
            _map_db_error(exc)

    def close(self):
        self._conn.close()

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        if exc_type is None:
            self.commit()
        else:
            self.rollback()
        self.close()
        return False

    def __getattr__(self, name):
        return getattr(self._conn, name)


def _libsql_target(url):
    """Turn file: URLs into a filesystem path for the libsql driver."""
    if url.lower().startswith("file:"):
        path = url[5:]
        if path.startswith("//"):
            path = path[2:]
        return path
    return url


def connect_remote(isolation_level=""):
    import libsql

    url = remote_database_url()
    target = _libsql_target(url)
    kwargs = {"auth_token": remote_auth_token()}
    if isolation_level != "":
        kwargs["isolation_level"] = isolation_level
    try:
        raw = libsql.connect(target, **kwargs)
    except TypeError:
        # Older/newer signatures: database= keyword.
        raw = libsql.connect(database=target, **kwargs)
    return ConnectionWrapper(raw)


def connect(db_path, isolation_level=""):
    """Open the active database.

    Local default is sqlite3.connect(db_path), matching historical Kids Town
    behaviour. Remote mode uses libSQL and never writes db_path.
    """
    require_durable_database_on_vercel()
    if using_remote_database():
        return connect_remote(isolation_level=isolation_level)
    if isolation_level == "":
        return sqlite3.connect(db_path)
    return sqlite3.connect(db_path, isolation_level=isolation_level)
