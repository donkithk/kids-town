# Vercel trial (not a live deployment)

This note is for a **review-only** trial of Kids Town on Vercel. It does not
deploy the app, change the current ngrok Preview, or replace local
`kids_town.db` behaviour.

Local default: when `TURSO_DATABASE_URL` and `LIBSQL_URL` are unset, the app
opens the SQLite file next to the code, same as today.

Vercel functions do not keep that file across requests. A trial on Vercel
therefore needs a durable remote libSQL database (Turso Cloud is the usual
host). Existing SQLite SQL stays in `backend_v2.py`.

## Environment variables

Set these in the Vercel project. Do not commit the values.

| Variable | Required on Vercel | Purpose |
| --- | --- | --- |
| `TURSO_DATABASE_URL` | yes | Remote libSQL URL, for example `libsql://<db>-<org>.turso.io` |
| `TURSO_AUTH_TOKEN` | yes for Turso Cloud | Database auth token |
| `KIDS_TOWN_SECRET_KEY` | yes | Flask session secret. Use a long random value. |
| `KIDS_TOWN_BOOTSTRAP_ADMIN_PASSWORD` | optional | Creates one admin on an empty database. Do not use `admin123`. |
| `KIDS_TOWN_BOOTSTRAP_ADMIN_USERNAME` | optional | Defaults to `site-admin`. |
| `LIBSQL_URL` / `LIBSQL_AUTH_TOKEN` | optional aliases | Used only when the `TURSO_*` names are unset. |

`VERCEL` is set by the platform. If the app is imported on Vercel without a
remote URL, startup fails instead of writing an ephemeral local SQLite file.

Local Preview (`python backend_v2.py`, ngrok) needs none of the Turso
variables.

## Remote cold-start bootstrap

Vercel imports `app.py` on every cold start. A full schema migrate and seed
is many sequential statements. When the function is far from the Turso
region, that first-run work can exceed the initialization timeout.

A brand-new empty remote database still runs the full first bootstrap. After
that succeeds, the app writes `schema_bootstrap_version` into `system_config`.
Later API cold starts read that marker and skip the slow setup when it matches
`SCHEMA_BOOTSTRAP_VERSION` in `backend_v2.py` (currently `1`).

Importing the app does not open Turso. `/kids/` pictures, CSS, and JS are
served without a database connection or stale-expedition cleanup. The first
`/api/` request on that process bootstraps if needed. API failures return
JSON so a 500 is not shown as a wrong PIN.

If you change remote schema, seeds, or catalogs and existing trial databases
must pick up the change, bump `SCHEMA_BOOTSTRAP_VERSION` so the next API
cold start runs bootstrap again. Local `kids_town.db` startup does not use this
marker and is unchanged.

## One-time data copy

Copy from a **backup** of the play database, not by committing
`kids_town.db`. The copy script opens the source read-only and never prints
PINs, passwords, or tokens.

1. Create an empty Turso/libSQL database and a token.
2. Export the URL and token in your shell. Do not put them in git.
3. Run:

```bash
export TURSO_DATABASE_URL=...    # no value belongs in this file
export TURSO_AUTH_TOKEN=...
python scripts/copy_sqlite_to_remote.py --source /path/to/backup/kids_town.db
```

4. If the remote database already has tables, the script stops. Pass
   `--replace` only when you intend to overwrite that trial database.

During the copy:

- Plaintext kid PINs are rewritten as bcrypt.
- Legacy SHA-256 parent/admin hashes stay as they are. They cannot be turned
  into bcrypt without the original password. The app already upgrades a
  SHA-256 hash after a successful login.
- bcrypt PINs and passwords are copied unchanged.

Do not copy the tracked repository `kids_town.db` into the pull request, and
do not paste real credentials into issues or docs.

## What a later Vercel deploy still needs

This repository change does not create accounts or deploy. A real trial still needs:

- A Vercel account, and a project linked to this GitHub repo
- A Turso (or other libSQL) account, database URL, and auth token
- The environment variables above, including `KIDS_TOWN_SECRET_KEY`

Until those exist, keep using the current local app and ngrok Preview.
