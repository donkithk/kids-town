# Kids Town

Family town / chore-reward game. Flask (`backend_v2.py`) + `index.html`.

## Setup

```bash
python -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
python -m playwright install chromium
```

On Linux CI or a fresh desktop, Chromium also needs OS libraries. If `playwright install` warns about missing deps:

```bash
python -m playwright install-deps chromium   # may require sudo
```

## Run the app

```bash
python backend_v2.py
# then open http://127.0.0.1:9123/kids/
```

Or `./scripts/start-app.sh` (see below). Use a **fresh / empty** SQLite file for local security checks. Tests never copy `kids_town.db`.

## 本機、公網、更新 main / Local run, public ngrok, update main

三步方便本機示範與公網預覽。**不要**把 `NGROK_AUTHTOKEN`、`.env`、或本機／示範用的 `kids_town.db` 提交進 git。
Three steps for a local demo and an optional public preview. **Never** commit tokens, `.env`, or a machine-local `kids_town.db`.

### Preview demo kid

`python backend_v2.py` and `./scripts/seed_preview_kid.py` ensure one demo account. Other kids stay on the normal 120-gold starter pack.

| | |
| --- | --- |
| Username | `preview_kid` |
| PIN | `2468` only when this seed **creates** the account. An existing PIN is left as-is. |
| Gold | at least **200** (never lowered if they already have more) |
| Level | at least **6**, so wilderness regions 1–3 can start |
| Explored | regions **1** and **2** marked, so 雪山 / 沙漠 unlock in the battle lobby |
| Guild | **探險公會** placed on the town (not stored) |
| Bag | wood×8 and brick×5 when the seed creates the account |
| Soft-v1 | Preview-only battle lobby buttons + `preview_monster` on `battle-start` for 野豬 / 野狼 / 白熊 / 巨蠍 |

Log in at `/kids/` with that username → **荒野** → **戰鬥**. Use the dashed **Preview soft-v1 身體** buttons to see each body sprite (including 野豬, which is not a production region monster). Or start the normal region fights: 靜謐森林→野狼, 雪山→白熊, 沙漠→巨蠍.

公網／ngrok 示範前，**Phase 0 及以上**已鎖定測試必須保持全綠（至少 `python -m pytest tests/ -m phase0 -v`）。未綠不要轉發 `0.0.0.0` 或 ngrok。
Keep **Phase 0+** green before any public demo. Do not expose the app until that gate passes.

### 1. 本機跑 / Run locally

```bash
./scripts/start-app.sh
# http://127.0.0.1:9123/kids/
# http://127.0.0.1:9123/api/health
```

有 `.venv` 會自動啟用；埠 9123 已被占用則拒絕啟動並印出原因。背景跑：`./scripts/start-app.sh --background`（日誌在 `logs/`）。
Activates `.venv` when present. Refuses to start if port 9123 is busy. Use `--background` to daemonize (logs under `logs/`).

### 2. 公網 ngrok / Public tunnel

```bash
export NGROK_AUTHTOKEN=...          # required; never commit
# optional reserved domain (example hostname only — not a token):
export NGROK_DOMAIN=moody-faction-spoken.ngrok-free.dev
./scripts/start-ngrok.sh
```

有設 `NGROK_DOMAIN` 時用 `ngrok http 9123 --domain=$NGROK_DOMAIN`，否則拿隨機免費 URL，並印出公開網址。
Uses a reserved domain when `NGROK_DOMAIN` is set; otherwise a random free URL. Prints the public https URL.

一次做完兩步：`./scripts/dev-up.sh`（先確保本機 9123，再開 ngrok）。
Or run both: `./scripts/dev-up.sh`.

### 3. 更新 main / Update to latest main

```bash
./scripts/update-main.sh
```

`git fetch` + `git reset --hard origin/main`，**備份／還原 `kids_town.db`**（示範進度不會被 repo 內的樣本庫蓋掉），`requirements.txt` 有變才重裝，然後殺掉舊的 9123 行程並重啟。
Fetches and hard-resets to `origin/main`, **preserves** `kids_town.db`, reinstalls requirements only if they changed, then restarts the app on 9123.

腳本說明：[`scripts/start-app.sh`](scripts/start-app.sh)、[`scripts/start-ngrok.sh`](scripts/start-ngrok.sh)、[`scripts/update-main.sh`](scripts/update-main.sh)、[`scripts/dev-up.sh`](scripts/dev-up.sh)（各支援 `--help`）。

## Vercel trial / 遠端資料庫

本機與現有 ngrok Preview **預設仍用**程式旁邊的 `kids_town.db`。只有設定了 `TURSO_DATABASE_URL`（或 `LIBSQL_URL`）才改連遠端 libSQL。Vercel 試用所需的環境變數與一次性資料複製步驟見 [`docs/VERCEL_TRIAL.md`](docs/VERCEL_TRIAL.md)。不要把 token、密碼、PIN、或含憑證的資料庫副本提交進 git。

## Tests


API (Phase 0 security, no browser):

```bash
python -m pytest tests/ -m phase0 -v
```

Phase 1.5 onboarding pack (TDD; currently RED until the guild-cost / starter-pack product PR):

```bash
python -m pytest tests/ -m phase1_5 -v
```

Frontend E2E (Playwright + Chromium, empty seeded DB):

```bash
python -m playwright install chromium   # once per machine
python -m pytest tests/test_frontend.py -v
```

If Chromium is not installed, those tests **skip** with a message that includes `python -m playwright install chromium`. They no longer require a Windows-only Python path.

Full suite:

```bash
python -m pytest tests/ -v
```

Case catalogs: [`docs/test-cases/PHASE0_SECURITY.md`](docs/test-cases/PHASE0_SECURITY.md), [`docs/test-cases/PHASE1_GAMEPLAY.md`](docs/test-cases/PHASE1_GAMEPLAY.md), [`docs/test-cases/PHASE1_5_ONBOARD.md`](docs/test-cases/PHASE1_5_ONBOARD.md), [`docs/test-cases/FRONTEND_E2E.md`](docs/test-cases/FRONTEND_E2E.md). Engineering process: [`docs/TDD_PROCESS.md`](docs/TDD_PROCESS.md).
