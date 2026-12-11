# Sewing Machine Auto Spy

Global garment machinery intelligence, timing, diagnostics and repair platform.
Cloudflare-native: Worker + D1 (+ R2/KV optional).

Built evidence-first: the database, not the UI, refuses to store a "verified" specification that has no source.

- `docs`/UI: `public/index.html` (EN + বাংলা)
- Admin: `public/admin.html` -> `/admin`
- API: `/api/health`, `/api/manufacturers`, `/api/categories`, `/api/models`, `/api/models/:id`, `/api/search`, `/api/errors`, `/api/diagnostics/led`, `/api/documents`, `/api/videos`, `/api/updates`, `/api/submissions`, `/api/admin/*`

See `STATE.md` for the audit, gap analysis, blockers and go-live steps.
