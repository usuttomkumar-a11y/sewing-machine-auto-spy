// Pure, dependency-free domain logic. Everything here is unit-tested in tests/core.test.mjs.
// The guiding rule of this product: it must be impossible for the software to promote
// an unsourced number into a "verified specification".

export const UNIT_ALLOWLIST = ['mm', 'deg', 'rpm', 'N', 'bar', 'mm/stitch', 'count', 'g', 'N.m'];

/** Canonical error code: E-07 -> E07, "Err 01" -> E01, "Alarm 01" -> AL01, "AL-01" -> AL01 */
export function normalizeErrorCode(raw) {
  if (raw === null || raw === undefined) return null;
  let s = String(raw).toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!s) return null;
  s = s.replace(/^ERROR/, 'E').replace(/^ERR/, 'E').replace(/^ALARM/, 'AL');
  return s;
}

/** Split a normalized code into its letter prefix and numeric family. */
export function codeFamily(raw) {
  const norm = normalizeErrorCode(raw);
  if (!norm) return { norm: null, prefix: null, digits: null };
  const m = norm.match(/^([A-Z]+)?(\d+)$/);
  return m
    ? { norm, prefix: m[1] || '', digits: m[2] }
    : { norm, prefix: norm.replace(/\d+$/, ''), digits: null };
}

/**
 * Validate a measurement row. Returns { ok, errors[] }.
 * A measurement is only structurally valid when it has a numeric value, an
 * allowed unit and a stated reference point.
 */
export function validateMeasurement(row = {}) {
  const errors = [];
  const has = (v) => v !== null && v !== undefined && String(v).trim() !== '';

  if (!has(row.value)) {
    errors.push('MISSING_VALUE');
  } else {
    const n = Number(row.value);
    if (!Number.isFinite(n)) errors.push('NON_NUMERIC_VALUE');
    else if (n < 0) errors.push('NEGATIVE_VALUE');
  }
  if (!has(row.unit)) errors.push('MISSING_UNIT');
  else if (!UNIT_ALLOWLIST.includes(String(row.unit).trim())) errors.push('UNIT_NOT_ALLOWED');
  if (!has(row.reference_point)) errors.push('MISSING_REFERENCE_POINT');
  if (row.verification_status === 'VERIFIED' && !has(row.source_url)) errors.push('VERIFIED_WITHOUT_SOURCE');

  return { ok: errors.length === 0, errors };
}

/**
 * Publication gate. Decides what the UI is allowed to say.
 * Never returns a fabricated value: when data or evidence is missing it returns
 * an explicit "not verified" label instead.
 */
export function publicationGate(record = {}) {
  const status = record.verification_status || 'IMPORTED';
  const hasSpec = record.spec_value !== null && record.spec_value !== undefined && String(record.spec_value).trim() !== '';
  const hasSource = !!record.source_url;

  if (status === 'VERIFIED' || status === 'PUBLISHED') {
    if (!hasSpec || !hasSource) {
      return {
        publishable: false,
        level: 'CONFLICTING_DATA',
        label: 'DATA INCONSISTENT — VERIFICATION REVOKED PENDING REVIEW',
      };
    }
    return { publishable: true, level: 'MANUFACTURER_VERIFIED', label: 'MANUFACTURER-VERIFIED' };
  }
  if (!hasSpec) {
    return { publishable: false, level: 'NO_SPEC', label: 'OFFICIAL SPECIFICATION NOT VERIFIED — DO NOT ASSUME' };
  }
  return { publishable: false, level: 'UNVERIFIED', label: 'LEAD ONLY — NOT VERIFIED, DO NOT ADJUST TO THIS' };
}

const EVIDENCE_WEIGHT = {
  MANUFACTURER_MANUAL: 1.0,
  AUTHORIZED_DISTRIBUTOR: 0.8,
  EXPERT_REVIEW: 0.7,
  BOARD_PHOTO_OCR: 0.45,
  USER_PHOTO: 0.3,
  USER_TEXT: 0.2,
  FORUM: 0.15,
};

/**
 * Confidence for a diagnosis. Hard-capped: a photograph or a forum post alone can
 * never produce a "confirmed" diagnosis.
 */
export function confidenceFromEvidence(kinds = []) {
  if (!Array.isArray(kinds) || kinds.length === 0) {
    return { score: 0, verdict: 'INSUFFICIENT_EVIDENCE', capped: false };
  }
  const best = Math.max(...kinds.map((k) => EVIDENCE_WEIGHT[k] ?? 0));
  const bonus = Math.min(0.1, (kinds.length - 1) * 0.03);
  let score = Math.min(1, best + bonus);
  const documentBacked = kinds.some((k) => k === 'MANUFACTURER_MANUAL' || k === 'AUTHORIZED_DISTRIBUTOR');
  if (!documentBacked) score = Math.min(score, 0.6);
  const verdict = score >= 0.85 ? 'CONFIRMED_BY_DOCUMENTATION' : score >= 0.55 ? 'PROBABLE' : 'POSSIBLE_ONLY';
  return { score: Number(score.toFixed(2)), verdict, capped: !documentBacked };
}

/**
 * Decode a LED blink sequence such as [3,2] (3 blinks, pause, 2 blinks).
 * Repeated identical blink counts are normalised to counts, losing the pause
 * structure, so the result is flagged ambiguous when that collapse happens.
 */
export function decodeBlinkPattern(seq = []) {
  const clean = seq.map((n) => Number(n));
  const invalid = clean.some((n) => !Number.isInteger(n) || n < 1 || n > 20);
  if (invalid || clean.length === 0) {
    return { valid: false, reason: 'SEQUENCE_MUST_BE_INTEGERS_1_TO_20', canonical: null, ambiguous: true };
  }
  const canonical = clean.join('-');
  const groups = clean.length;
  const total = clean.reduce((a, b) => a + b, 0);
  const ambiguous = groups === 1;
  return {
    valid: true,
    canonical,
    groups,
    total,
    ambiguous,
    note: ambiguous
      ? 'Single-group blink patterns collide across manufacturers — board model required.'
      : 'Multi-group pattern: board model still required before any diagnosis is confirmed.',
  };
}

/** Weighted relevance score used by the unified search endpoint. */
export function scoreMatch(fields = {}, query = '') {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return 0;
  const weights = { model_number: 6, model_family: 4, brand: 5, error_code: 6, board_model: 5, category: 2, title: 2, text: 1 };
  const tokens = q.split(/\s+/).filter(Boolean);
  let score = 0;
  for (const [key, weight] of Object.entries(weights)) {
    const raw = fields[key];
    if (!raw) continue;
    const hay = String(raw).toLowerCase();
    if (hay === q) score += weight * 3;
    else if (hay.includes(q)) score += weight * 2;
    for (const t of tokens) if (t.length > 1 && hay.includes(t)) score += weight * 0.5;
  }
  return Number(score.toFixed(2));
}

/** Slug helper shared by seed data and the admin API. */
export function slugify(s) {
  return String(s)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/** Statuses a record may legally move to. */
export const STATUS_FLOW = {
  DISCOVERED: ['IMPORTED', 'REJECTED'],
  IMPORTED: ['UNDER_REVIEW', 'REJECTED', 'OUTDATED'],
  UNDER_REVIEW: ['VERIFIED', 'REJECTED'],
  VERIFIED: ['PUBLISHED', 'OUTDATED'],
  PUBLISHED: ['OUTDATED', 'UNDER_REVIEW'],
  REJECTED: ['IMPORTED'],
  OUTDATED: ['IMPORTED', 'REJECTED'],
};

export function canTransition(from, to) {
  return (STATUS_FLOW[from] || []).includes(to);
}
