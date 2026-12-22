#!/usr/bin/env python3
"""One-time copy of a local Kids Town SQLite file to a remote libSQL database.

Reads --source (a SQLite file). Writes to TURSO_DATABASE_URL / TURSO_AUTH_TOKEN.
Does not modify the source file. Does not print passwords, PINs, or tokens.

Plaintext kid PINs are rewritten as bcrypt. Legacy SHA-256 password hashes are
left unchanged; the app upgrades those on the next successful login.

Never commit the source database, a dump, or secret values.
"""
from __future__ import annotations

import argparse
import os
import sqlite3
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

os.environ.setdefault("KIDS_TOWN_SKIP_BOOTSTRAP", "1")

from kids_town_db import (  # noqa: E402
    connect_remote,
    remote_database_url,
    using_remote_database,
)


def _looks_bcrypt(stored):
    return bool(stored) and (str(stored).startswith("$2") or str(stored).startswith("$argon2"))


def _looks_sha256_hex(stored):
    text = str(stored or "")
    return len(text) == 64 and all(c in "0123456789abcdef" for c in text.lower())


def _hash_secret(plain):
    import bcrypt

    pw = (plain or "").encode("utf-8")
    return bcrypt.hashpw(pw, bcrypt.gensalt(rounds=12)).decode("utf-8")


def _user_tables(db):
    rows = db.execute(
        "SELECT name, sql FROM sqlite_master "
        "WHERE type='table' AND name NOT LIKE 'sqlite_%' AND sql IS NOT NULL "
        "ORDER BY name"
    ).fetchall()
    return [(r[0], r[1]) for r in rows]


def _indexes(db):
    rows = db.execute(
        "SELECT name, sql FROM sqlite_master "
        "WHERE type='index' AND sql IS NOT NULL AND name NOT LIKE 'sqlite_%' "
        "ORDER BY name"
    ).fetchall()
    return [(r[0], r[1]) for r in rows]


def _dest_has_user_tables(db):
    row = db.execute(
        "SELECT COUNT(*) FROM sqlite_master "
        "WHERE type='table' AND name NOT LIKE 'sqlite_%'"
    ).fetchone()
    return bool(row and row[0])


def _drop_user_tables(db):
    tables = [name for name, _sql in _user_tables(db)]
    db.execute("PRAGMA foreign_keys=OFF")
    for name in tables:
        db.execute(f'DROP TABLE IF EXISTS "{name}"')
    db.commit()


def copy_database(source_path, replace=False):
    source_path = os.path.realpath(source_path)
    if not os.path.isfile(source_path):
        raise SystemExit(f"source SQLite file not found: {source_path}")
    if not using_remote_database():
        raise SystemExit(
            "Set TURSO_DATABASE_URL (and TURSO_AUTH_TOKEN for Turso Cloud) "
            "before copying."
        )

    src = sqlite3.connect(f"file:{source_path}?mode=ro", uri=True)
    dest = connect_remote()
    dest.row_factory = None
    try:
        if _dest_has_user_tables(dest):
            if not replace:
                raise SystemExit(
                    "Remote database already has tables. "
                    "Re-run with --replace only if you intend to overwrite the trial data."
                )
            _drop_user_tables(dest)

        dest.execute("PRAGMA foreign_keys=OFF")
        for _name, sql in _user_tables(src):
            dest.execute(sql)
        dest.commit()

        for name, _sql in _user_tables(src):
            rows = src.execute(f'SELECT * FROM "{name}"').fetchall()
            if not rows:
                continue
            placeholders = ",".join("?" for _ in rows[0])
            dest.executemany(
                f'INSERT INTO "{name}" VALUES ({placeholders})',
                [tuple(row) for row in rows],
            )
        dest.commit()

        # libSQL reserves sqlite_sequence. Explicit copied ids still advance
        # AUTOINCREMENT when those rows are inserted.

        for _name, sql in _indexes(src):
            dest.execute(sql)
        dest.commit()

        rewritten = _rehash_plaintext_pins(dest)
        dest.execute("PRAGMA foreign_keys=ON")
        dest.commit()
    finally:
        src.close()
        dest.close()

    print(
        f"Copied schema and rows to the remote database. "
        f"Rewrote {rewritten} plaintext kid PIN(s) as bcrypt. "
        f"Legacy SHA-256 hashes were left unchanged."
    )
    print(f"Remote URL host configured: {_safe_remote_label()}")


def _safe_remote_label():
    url = remote_database_url()
    if "://" in url:
        scheme, rest = url.split("://", 1)
        host = rest.split("/", 1)[0]
        return f"{scheme}://{host}"
    return "(local adapter path)"


def _rehash_plaintext_pins(dest):
    try:
        rows = dest.execute("SELECT kid_id, pin FROM kid_auth").fetchall()
    except Exception:
        return 0
    rewritten = 0
    for row in rows:
        kid_id, stored = row[0], row[1]
        if stored is None or stored == "":
            continue
        if _looks_bcrypt(stored) or _looks_sha256_hex(stored):
            continue
        dest.execute(
            "UPDATE kid_auth SET pin=? WHERE kid_id=?",
            (_hash_secret(stored), kid_id),
        )
        rewritten += 1
    dest.commit()
    return rewritten


def main(argv=None):
    parser = argparse.ArgumentParser(
        description="Copy a local Kids Town SQLite file to the remote libSQL database."
    )
    parser.add_argument(
        "--source",
        required=True,
        help="Path to a SQLite file to read. The file is opened read-only.",
    )
    parser.add_argument(
        "--replace",
        action="store_true",
        help="Drop existing remote tables before copying. Off by default.",
    )
    args = parser.parse_args(argv)
    copy_database(args.source, replace=args.replace)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
