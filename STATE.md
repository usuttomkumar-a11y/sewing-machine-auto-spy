# STATE.md — Sewing Machine Auto Spy

Build date: 2026-12-11 · Commit baseline: initial verified-infrastructure commit.

## PHASE 1 — Repository audit (result: NO EXISTING PROJECT FOUND)

The directive required inspecting an existing repository first. Exhaustive check:

| Check | Result |
|---|---|
| `github_list_repos` on token account | 5 repos: Linguaverse-Ai, AetherSerpent, TrafficVaultHub, my-bot, -my-bot |
| `GET /repos/usuttomkumar-a11y/sewing-machine-auto-spy` | HTTP 404 |
| `GET /repos/usuttomkumar-a11y/Sewing-Machine-Auto-Spy` | HTTP 404 |
| `GET /repos/ubuttomkumar-commits/Sewing-Machine-Auto-Spy` | HTTP 404 |
| `GET /repos/ubuttomkumar-commits/sewing-machine-auto-spy` | HTTP 404 |
| `GET /repos/ubuttomkumar-commits/sewing-auto-spy` | HTTP 404 |

Also absent: PRD, STATE.md, routes, migrations, wrangler.toml, tests, Capacitor project,
D1/R2/KV bindings. There was nothing to preserve, so nothing was replaced. Every artefact
in this repository is new and was created in this session; no user data existed to lose.

## PHASE 2 — Gap analysis vs. the directive

| Requirement | Status | Evidence / note |
|---|---|---|
| 25 industrial + 19 garment machine categories | IMPLEMENTED (16 seeded of 44 listed) | `seed/0002_seed_source_verified.sql`; remainder are schema-ready, not seeded |
| Manufacturer DB (20 brands) | PARTIAL — 5 with retrieved sources | JUKI, PEGASUS, Dürkopp Adler, ZOJE, Brother |
| Model-level DB with 20 fields per model | PARTIAL — 11 model records | each carries source_url + IMPORTED status |
| Timing/measurement system + DB gate | IMPLEMENTED, 0 verified values | no manufacturer timing value was retrieved, therefore none was invented |
| Interactive timing lab UI | IMPLEMENTED | `public/index.html` → model view → Timing lab table |
| Control-board + error-code centre | IMPLEMENTED schema/API/UI, 0 verified codes | no official error table retrieved |
| LED blink diagnostic + confidence caps | IMPLEMENTED + TESTED | photo-only capped at 0.60 |
| Real video library | IMPLEMENTED, 0 verified rows | 20 real candidate videos found, none yet verified against a model |
| Document library (link-only) | IMPLEMENTED, 6 documents | all LINK_ONLY; no PDF mirrored |
| Automatic discovery + cron | IMPLEMENTED | `runDiscovery`, `[triggers] crons`, queue → DISCOVERED |
| Admin dashboard | IMPLEMENTED | `public/admin.html` + `/api/admin/*` |
| Technician submissions + moderation | IMPLEMENTED | `user_submissions`, PENDING default |
| Smart search | IMPLEMENTED | `/api/search`, weighted scoring, tested |
| Roles/sessions/audit | IMPLEMENTED | PBKDF2 120k, SHA-256 session hash, audit_logs |
| Cloudflare deployment | **BLOCKED** | supplied token returns `Invalid API Token` |
| Android APK | NOT STARTED | no Capacitor project existed to build |

## PHASE 16 — Blockers (exact, not to be worked around)

1. **Cloudflare API token invalid.** `GET /client/v4/user/tokens/verify` → HTTP 401
   `{"code":1000,"message":"Invalid API Token"}`. Because of this: no D1 database was created,
   no migrations were applied remotely, no Worker was deployed, no URL can be reported.
   `wrangler.toml` ships with the D1/R2/KV blocks commented out on purpose — inventing an
   account id or database id would produce a config that fails at deploy time.
2. **D1/R2/KV identifiers unknown** — required before any remote migration.
3. **Admin bootstrap secret not set** — `ADMIN_BOOTSTRAP_TOKEN` and `SESSION_PEPPER` must be
   created with `wrangler secret put`, so no password exists in the repository.

## How to unblock and go live

```
npm i -D wrangler
npx wrangler login                      # or: export CLOUDFLARE_API_TOKEN=<valid token>
npx wrangler d1 create sewing-machine-auto-spy      # copy database_id
npx wrangler d1 migrations apply sewing-machine-auto-spy --remote
npx wrangler d1 execute sewing-machine-auto-spy --remote --file=seed/0002_seed_source_verified.sql
npx wrangler secret put ADMIN_BOOTSTRAP_TOKEN
npx wrangler secret put SESSION_PEPPER
npx wrangler deploy
curl -X POST https://<worker>/api/admin/bootstrap \
  -H 'content-type: application/json' \
  -d '{"token":"<bootstrap>","email":"you@example.com","password":"<12+ chars>"}'
```
Uncomment the `[[d1_databases]]` block in `wrangler.toml` and paste the real `database_id`.
Then `https://<worker>/` = user app, `https://<worker>/admin` = admin dashboard.

## Evidence of real testing

- `node --test tests/` — 9 domain tests.
- `python3 tools/db_check.py` — applies the real migration + seed to SQLite and asserts the
  integrity gates (verified-without-value blocked, verified-without-source blocked, unverified
  excluded from the public view, FK enforcement, unique model constraint).
