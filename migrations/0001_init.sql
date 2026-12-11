-- Sewing Machine Auto Spy — initial schema (D1 / SQLite)
-- Additive migration. Integrity is enforced by the database, not by convention:
-- a row can never claim VERIFIED status without a source URL.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS manufacturers (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  slug          TEXT NOT NULL UNIQUE,
  country       TEXT,
  official_url  TEXT,
  brand_notes   TEXT,
  status        TEXT NOT NULL DEFAULT 'DISCOVERED'
                CHECK (status IN ('DISCOVERED','IMPORTED','UNDER_REVIEW','VERIFIED','PUBLISHED','REJECTED','OUTDATED')),
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS machine_categories (
  id         TEXT PRIMARY KEY,
  slug       TEXT NOT NULL UNIQUE,
  name_en    TEXT NOT NULL,
  name_bn    TEXT,
  parent_id  TEXT REFERENCES machine_categories(id)
);

CREATE TABLE IF NOT EXISTS machine_models (
  id              TEXT PRIMARY KEY,
  manufacturer_id TEXT NOT NULL REFERENCES manufacturers(id) ON DELETE RESTRICT,
  category_id     TEXT REFERENCES machine_categories(id),
  model_number    TEXT NOT NULL,
  model_family    TEXT,
  machine_type    TEXT,
  generation      TEXT,
  source_url      TEXT,
  notes           TEXT,
  status          TEXT NOT NULL DEFAULT 'DISCOVERED'
                  CHECK (status IN ('DISCOVERED','IMPORTED','UNDER_REVIEW','VERIFIED','PUBLISHED','REJECTED','OUTDATED')),
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (manufacturer_id, model_number)
);

CREATE TABLE IF NOT EXISTS model_variants (
  id          TEXT PRIMARY KEY,
  model_id    TEXT NOT NULL REFERENCES machine_models(id) ON DELETE CASCADE,
  variant_code TEXT NOT NULL,
  description TEXT,
  differences TEXT,
  source_url  TEXT,
  UNIQUE (model_id, variant_code)
);

CREATE TABLE IF NOT EXISTS technical_documents (
  id               TEXT PRIMARY KEY,
  manufacturer_id  TEXT REFERENCES manufacturers(id),
  model_id         TEXT REFERENCES machine_models(id),
  doc_type         TEXT NOT NULL CHECK (doc_type IN
                     ('CATALOG','USER_MANUAL','SERVICE_MANUAL','PARTS_CATALOG','EXPLODED_VIEW',
                      'WIRING_DIAGRAM','CIRCUIT_DIAGRAM','TECH_BULLETIN','MAINTENANCE_GUIDE',
                      'INSTALLATION_MANUAL','TROUBLESHOOTING_GUIDE','TIMING_MANUAL','LEAFLET','ADDITIONAL_MANUAL')),
  title            TEXT NOT NULL,
  doc_number       TEXT,
  version          TEXT,
  published_at     TEXT,
  url              TEXT,
  storage_key      TEXT,        -- R2 key when we are licensed to host the file
  license_status   TEXT NOT NULL DEFAULT 'LINK_ONLY'
                   CHECK (license_status IN ('LINK_ONLY','PUBLIC_DOMAIN','LICENSED_HOST','RESTRICTED')),
  checksum         TEXT,
  verification_status TEXT NOT NULL DEFAULT 'IMPORTED'
                   CHECK (verification_status IN ('DISCOVERED','IMPORTED','UNDER_REVIEW','VERIFIED','PUBLISHED','REJECTED','OUTDATED')),
  retrieved_at     TEXT,
  created_at       TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (verification_status <> 'VERIFIED' OR url IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS document_revisions (
  id            TEXT PRIMARY KEY,
  document_id   TEXT NOT NULL REFERENCES technical_documents(id) ON DELETE CASCADE,
  version       TEXT,
  published_at  TEXT,
  url           TEXT,
  checksum      TEXT,
  diff_summary  TEXT,
  detected_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS machine_specifications (
  id             TEXT PRIMARY KEY,
  model_id       TEXT NOT NULL REFERENCES machine_models(id) ON DELETE CASCADE,
  spec_key       TEXT NOT NULL,
  spec_value     TEXT NOT NULL,
  unit           TEXT,
  source_doc_id  TEXT REFERENCES technical_documents(id),
  source_url     TEXT,
  page_ref       TEXT,
  verification_status TEXT NOT NULL DEFAULT 'IMPORTED'
                 CHECK (verification_status IN ('DISCOVERED','IMPORTED','UNDER_REVIEW','VERIFIED','PUBLISHED','REJECTED','OUTDATED')),
  CHECK (verification_status <> 'VERIFIED' OR source_url IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS timing_specifications (
  id             TEXT PRIMARY KEY,
  model_id       TEXT NOT NULL REFERENCES machine_models(id) ON DELETE CASCADE,
  system         TEXT NOT NULL,   -- needle / hook / feed / looper / trimmer / ...
  operation      TEXT NOT NULL,   -- needle_to_hook_timing, feed_dog_height, ...
  spec_value     TEXT,            -- NULL when the official value is unknown -> must stay unverified
  unit           TEXT,
  reference_point TEXT,
  operating_position TEXT,
  required_tools TEXT,
  measurement_procedure TEXT,
  adjustment_procedure  TEXT,
  common_mistakes TEXT,
  verification_checklist TEXT,
  visual_ref     TEXT,
  source_doc_id  TEXT REFERENCES technical_documents(id),
  source_url     TEXT,
  page_ref       TEXT,
  model_compatibility TEXT,
  verification_status TEXT NOT NULL DEFAULT 'IMPORTED'
                 CHECK (verification_status IN ('DISCOVERED','IMPORTED','UNDER_REVIEW','VERIFIED','PUBLISHED','REJECTED','OUTDATED')),
  created_at     TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (model_id, system, operation),
  -- Hard integrity gate: no verified measurement without a measurement, a unit and a source.
  CHECK (verification_status <> 'VERIFIED' OR (spec_value IS NOT NULL AND unit IS NOT NULL AND source_url IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS adjustment_procedures (
  id          TEXT PRIMARY KEY,
  timing_id   TEXT REFERENCES timing_specifications(id) ON DELETE CASCADE,
  step_no     INTEGER NOT NULL,
  instruction_en TEXT NOT NULL,
  instruction_bn TEXT,
  safety_note TEXT,
  UNIQUE (timing_id, step_no)
);

CREATE TABLE IF NOT EXISTS control_boards (
  id              TEXT PRIMARY KEY,
  manufacturer_id TEXT REFERENCES manufacturers(id),
  board_model     TEXT NOT NULL,
  revision        TEXT,
  board_type      TEXT,   -- MAIN / MOTOR_DRIVER / SERVO / PSU / DISPLAY / ENCODER ...
  applies_to_models TEXT,
  source_url      TEXT,
  verification_status TEXT NOT NULL DEFAULT 'IMPORTED'
                  CHECK (verification_status IN ('DISCOVERED','IMPORTED','UNDER_REVIEW','VERIFIED','PUBLISHED','REJECTED','OUTDATED')),
  UNIQUE (board_model, revision)
);

CREATE TABLE IF NOT EXISTS error_codes (
  id              TEXT PRIMARY KEY,
  manufacturer_id TEXT REFERENCES manufacturers(id),
  board_id        TEXT REFERENCES control_boards(id),
  model_id        TEXT REFERENCES machine_models(id),
  code_raw        TEXT NOT NULL,
  code_norm       TEXT NOT NULL,
  code_format     TEXT,           -- E_CODE / ALARM / LED_BLINK / DISPLAY_TEXT
  description     TEXT,
  possible_causes TEXT,
  diagnostic_procedure TEXT,
  required_tools  TEXT,
  safe_inspection_steps TEXT,
  repair_procedure TEXT,
  wiring_diagram_doc_id TEXT REFERENCES technical_documents(id),
  connector_identification TEXT,
  component_test_procedure TEXT,
  replacement_part_info TEXT,
  reset_procedure TEXT,
  post_repair_verification TEXT,
  safety_class    TEXT NOT NULL DEFAULT 'MAINS_QUALIFIED_TECH'
                  CHECK (safety_class IN ('LOW_VOLTAGE_OK','MAINS_QUALIFIED_TECH','LOCKOUT_REQUIRED')),
  source_url      TEXT,
  verification_status TEXT NOT NULL DEFAULT 'IMPORTED'
                  CHECK (verification_status IN ('DISCOVERED','IMPORTED','UNDER_REVIEW','VERIFIED','PUBLISHED','REJECTED','OUTDATED')),
  CHECK (verification_status <> 'VERIFIED' OR source_url IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_error_norm ON error_codes(code_norm, manufacturer_id);

CREATE TABLE IF NOT EXISTS components (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  component_type TEXT,
  notes        TEXT
);

CREATE TABLE IF NOT EXISTS spare_parts (
  id           TEXT PRIMARY KEY,
  manufacturer_id TEXT REFERENCES manufacturers(id),
  part_number  TEXT NOT NULL,
  description  TEXT,
  component_id TEXT REFERENCES components(id),
  source_url   TEXT,
  UNIQUE (manufacturer_id, part_number)
);

CREATE TABLE IF NOT EXISTS compatibility_records (
  id         TEXT PRIMARY KEY,
  part_id    TEXT NOT NULL REFERENCES spare_parts(id) ON DELETE CASCADE,
  model_id   TEXT NOT NULL REFERENCES machine_models(id) ON DELETE CASCADE,
  note       TEXT,
  source_url TEXT,
  UNIQUE (part_id, model_id)
);

CREATE TABLE IF NOT EXISTS repair_videos (
  id            TEXT PRIMARY KEY,
  model_id      TEXT REFERENCES machine_models(id),
  error_id      TEXT REFERENCES error_codes(id),
  timing_id     TEXT REFERENCES timing_specifications(id),
  title         TEXT NOT NULL,
  channel       TEXT,
  platform      TEXT,
  url           TEXT NOT NULL CHECK (url LIKE 'http%'),
  video_id      TEXT,
  thumbnail_url TEXT,
  language      TEXT,
  operation     TEXT,
  verification_status TEXT NOT NULL DEFAULT 'DISCOVERED'
                CHECK (verification_status IN ('DISCOVERED','IMPORTED','UNDER_REVIEW','VERIFIED','PUBLISHED','REJECTED','OUTDATED'))
);

CREATE TABLE IF NOT EXISTS data_sources (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  url           TEXT NOT NULL,
  kind          TEXT,     -- OFFICIAL_SITE / DOC_PORTAL / DISTRIBUTOR / FEED
  cadence       TEXT NOT NULL DEFAULT 'daily' CHECK (cadence IN ('daily','weekly','monthly','manual')),
  enabled       INTEGER NOT NULL DEFAULT 1,
  last_checked_at TEXT,
  last_result   TEXT
);

CREATE TABLE IF NOT EXISTS source_monitoring_jobs (
  id          TEXT PRIMARY KEY,
  source_id   TEXT NOT NULL REFERENCES data_sources(id) ON DELETE CASCADE,
  schedule    TEXT NOT NULL,
  enabled     INTEGER NOT NULL DEFAULT 1,
  last_run_at TEXT,
  last_status TEXT
);

CREATE TABLE IF NOT EXISTS discovered_records (
  id          TEXT PRIMARY KEY,
  source_id   TEXT NOT NULL REFERENCES data_sources(id) ON DELETE CASCADE,
  url         TEXT,
  title       TEXT,
  kind        TEXT,             -- MODEL / DOCUMENT / ERROR_CODE / VIDEO / BULLETIN
  fingerprint TEXT NOT NULL,
  detected_at TEXT NOT NULL DEFAULT (datetime('now')),
  status      TEXT NOT NULL DEFAULT 'DISCOVERED'
              CHECK (status IN ('DISCOVERED','IMPORTED','UNDER_REVIEW','VERIFIED','PUBLISHED','REJECTED','OUTDATED')),
  review_notes TEXT,
  UNIQUE (fingerprint)
);

CREATE TABLE IF NOT EXISTS verification_records (
  id           TEXT PRIMARY KEY,
  entity_table TEXT NOT NULL,
  entity_id    TEXT NOT NULL,
  reviewer     TEXT NOT NULL,
  decision     TEXT NOT NULL CHECK (decision IN ('VERIFIED','REJECTED','OUTDATED')),
  evidence     TEXT,
  decided_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS user_submissions (
  id           TEXT PRIMARY KEY,
  kind         TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  evidence_urls TEXT,
  contributor  TEXT,
  status       TEXT NOT NULL DEFAULT 'PENDING'
               CHECK (status IN ('PENDING','UNDER_REVIEW','APPROVED','REJECTED')),
  reviewer     TEXT,
  decided_at   TEXT,
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  role          TEXT NOT NULL CHECK (role IN ('ADMIN','REVIEWER','CONTRIBUTOR')),
  password_hash TEXT NOT NULL,
  salt          TEXT NOT NULL,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id           TEXT PRIMARY KEY,
  actor        TEXT,
  action       TEXT NOT NULL,
  entity_table TEXT,
  entity_id    TEXT,
  before_json  TEXT,
  after_json   TEXT,
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Public read surface: only rows that passed verification.
CREATE VIEW IF NOT EXISTS v_public_timing AS
  SELECT * FROM timing_specifications WHERE verification_status IN ('VERIFIED','PUBLISHED');

CREATE VIEW IF NOT EXISTS v_public_errors AS
  SELECT * FROM error_codes WHERE verification_status IN ('VERIFIED','PUBLISHED');
