// Sewing Machine Auto Spy — Cloudflare Worker (API + static assets + cron discovery)
// Design rule: read endpoints can only ever return VERIFIED/PUBLISHED records as facts;
// everything else is returned with an explicit "not verified" label.

import {
  normalizeErrorCode, publicationGate, validateMeasurement,
  confidenceFromEvidence, decodeBlinkPattern, scoreMatch, canTransition,
} from './lib/core.js';

const json = (data, status = 200, extra = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra },
  });
const bad = (message, status = 400, code = 'BAD_REQUEST') => json({ ok: false, error: code, message }, status);
const uid = (p) => `${p}_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;

async function sha256Hex(s) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/* ------------------------------- auth ---------------------------------- */
async function hashPassword(password, salt) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: new TextEncoder().encode(salt), iterations: 120000, hash: 'SHA-256' }, key, 256,
  );
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function currentUser(request, env) {
  const auth = request.headers.get('authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!token) return null;
  const th = await sha256Hex(token + (env.SESSION_PEPPER || ''));
  const row = await env.DB.prepare(
    `SELECT u.id,u.email,u.role,s.expires_at FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=?`,
  ).bind(th).first();
  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) return null;
  return row;
}

async function requireRole(request, env, roles) {
  const user = await currentUser(request, env);
  if (!user) return { error: bad('Authentication required', 401, 'UNAUTHENTICATED') };
  if (!roles.includes(user.role)) return { error: bad('Insufficient role', 403, 'FORBIDDEN') };
  return { user };
}

async function audit(env, actor, action, table, id, before, after) {
  await env.DB.prepare(
    `INSERT INTO audit_logs (id,actor,action,entity_table,entity_id,before_json,after_json) VALUES (?,?,?,?,?,?,?)`,
  ).bind(uid('log'), actor, action, table, id, before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null).run();
}

/* ------------------------------- routes -------------------------------- */
async function router(request, env) {
  const url = new URL(request.url);
  const p = url.pathname;
  const m = request.method;
  const q = Object.fromEntries(url.searchParams);

  if (p === '/api/health') {
    const db = await env.DB.prepare('SELECT 1 AS ok').first();
    return json({ ok: true, service: 'sewing-machine-auto-spy', db: db?.ok === 1, ts: new Date().toISOString() });
  }

  if (p === '/api/manufacturers') {
    const { results } = await env.DB.prepare(
      `SELECT m.id,m.name,m.slug,m.country,m.official_url,m.status,
              (SELECT COUNT(*) FROM machine_models x WHERE x.manufacturer_id=m.id) AS model_count
       FROM manufacturers m ORDER BY m.name`,
    ).all();
    return json({ ok: true, data: results });
  }

  if (p === '/api/categories') {
    const { results } = await env.DB.prepare(
      `SELECT c.*, (SELECT COUNT(*) FROM machine_models x WHERE x.category_id=c.id) AS model_count
       FROM machine_categories c ORDER BY c.parent_id IS NOT NULL, c.name_en`,
    ).all();
    return json({ ok: true, data: results });
  }

  if (p === '/api/models') {
    const where = [];
    const args = [];
    if (q.manufacturer) { where.push('mf.slug = ?'); args.push(q.manufacturer); }
    if (q.category) { where.push('c.slug = ?'); args.push(q.category); }
    if (q.q) { where.push('(mm.model_number LIKE ? OR mm.model_family LIKE ?)'); args.push(`%${q.q}%`, `%${q.q}%`); }
    const sql = `SELECT mm.id,mm.model_number,mm.model_family,mm.machine_type,mm.status,mm.source_url,
                        mf.name AS manufacturer, mf.slug AS manufacturer_slug, c.name_en AS category
                 FROM machine_models mm
                 JOIN manufacturers mf ON mf.id=mm.manufacturer_id
                 LEFT JOIN machine_categories c ON c.id=mm.category_id
                 ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
                 ORDER BY mf.name, mm.model_number LIMIT 200`;
    const { results } = await env.DB.prepare(sql).bind(...args).all();
    return json({ ok: true, count: results.length, data: results });
  }

  const modelMatch = p.match(/^\/api\/models\/([^/]+)$/);
  if (modelMatch) {
    const id = modelMatch[1];
    const model = await env.DB.prepare(
      `SELECT mm.*, mf.name AS manufacturer, mf.official_url AS manufacturer_url, c.name_en AS category
       FROM machine_models mm JOIN manufacturers mf ON mf.id=mm.manufacturer_id
       LEFT JOIN machine_categories c ON c.id=mm.category_id WHERE mm.id=? OR mm.model_number=?`,
    ).bind(id, id).first();
    if (!model) {
      return json({
        ok: false, error: 'MODEL_NOT_FOUND',
        message: 'This model is not in the verified index. We do not generate specifications for unknown models.',
        guidance: 'Submit the model with a photograph of the machine plate or an official catalog link.',
      }, 404);
    }
    const [specs, timing, docs, videos, errors, boards, variants] = await Promise.all([
      env.DB.prepare(`SELECT * FROM machine_specifications WHERE model_id=?`).bind(model.id).all(),
      env.DB.prepare(`SELECT * FROM timing_specifications WHERE model_id=? ORDER BY system,operation`).bind(model.id).all(),
      env.DB.prepare(`SELECT id,doc_type,title,version,published_at,url,license_status,verification_status FROM technical_documents WHERE model_id=?`).bind(model.id).all(),
      env.DB.prepare(`SELECT id,title,channel,platform,url,language,operation,verification_status FROM repair_videos WHERE model_id=?`).bind(model.id).all(),
      env.DB.prepare(`SELECT id,code_raw,code_norm,description,safety_class,verification_status FROM error_codes WHERE model_id=?`).bind(model.id).all(),
      env.DB.prepare(`SELECT * FROM control_boards WHERE applies_to_models LIKE ?`).bind(`%${model.model_number}%`).all(),
      env.DB.prepare(`SELECT * FROM model_variants WHERE model_id=?`).bind(model.id).all(),
    ]);
    const timingGated = timing.results.map((t) => {
      const gate = publicationGate(t);
      return {
        ...t,
        gate: gate.label,
        // the raw value is withheld on the server unless it is verified —
        // clients cannot leak what they never received
        spec_value: gate.publishable ? t.spec_value : null,
        unit: gate.publishable ? t.unit : null,
      };
    });
    return json({
      ok: true,
      data: {
        model,
        specifications: specs.results,
        timing: timingGated,
        documents: docs.results,
        videos: videos.results,
        error_codes: errors.results,
        control_boards: boards.results,
        variants: variants.results,
        honesty: {
          verified_specs: specs.results.filter((s) => s.verification_status === 'VERIFIED').length,
          total_specs: specs.results.length,
          notice: 'Unverified rows are shown as leads only. Do not adjust a machine to an unverified number.',
        },
      },
    });
  }

  if (p === '/api/search') {
    const query = (q.q || '').trim();
    if (!query) return bad('Query parameter q is required', 422, 'MISSING_QUERY');
    const like = `%${query}%`;
    const norm = normalizeErrorCode(query);
    const { results: models } = await env.DB.prepare(
      `SELECT mm.id,mm.model_number,mm.model_family,mm.machine_type,mf.name AS manufacturer,mm.status,mf.slug AS manufacturer_slug
       FROM machine_models mm JOIN manufacturers mf ON mf.id=mm.manufacturer_id
       WHERE mm.model_number LIKE ? OR mm.model_family LIKE ? OR mf.name LIKE ? LIMIT 40`,
    ).bind(like, like, like).all();
    const { results: errors } = await env.DB.prepare(
      `SELECT e.id,e.code_raw,e.code_norm,e.description,e.verification_status,mf.name AS manufacturer
       FROM error_codes e LEFT JOIN manufacturers mf ON mf.id=e.manufacturer_id
       WHERE e.code_norm LIKE ? OR e.code_raw LIKE ? LIMIT 40`,
    ).bind(norm ? `${norm}%` : like, like).all();
    const { results: docs } = await env.DB.prepare(
      `SELECT id,title,doc_type,url,verification_status FROM technical_documents
       WHERE title LIKE ? OR doc_number LIKE ? LIMIT 40`,
    ).bind(like, like).all();
    const ranked = [
      ...models.map((x) => ({ kind: 'MODEL', score: scoreMatch({ model_number: x.model_number, model_family: x.model_family, brand: x.manufacturer }, query), ...x })),
      ...errors.map((x) => ({ kind: 'ERROR_CODE', score: scoreMatch({ error_code: x.code_norm, brand: x.manufacturer }, query), ...x })),
      ...docs.map((x) => ({ kind: 'DOCUMENT', score: scoreMatch({ title: x.title }, query), ...x })),
    ].sort((a, b) => b.score - a.score).slice(0, 50);
    return json({ ok: true, query, normalized_query: norm, count: ranked.length, data: ranked });
  }

  if (p === '/api/errors') {
    const code = q.code ? normalizeErrorCode(q.code) : null;
    if (!code) return bad('code is required', 422, 'MISSING_CODE');
    const { results } = await env.DB.prepare(
      `SELECT e.*, mf.name AS manufacturer, mf.slug AS manufacturer_slug, b.board_model, b.revision
       FROM error_codes e LEFT JOIN manufacturers mf ON mf.id=e.manufacturer_id
       LEFT JOIN control_boards b ON b.id=e.board_id WHERE e.code_norm=?`,
    ).bind(code).all();
    if (!results.length) {
      return json({
        ok: false, error: 'ERROR_CODE_NOT_DOCUMENTED', normalized: code,
        message: 'This code is not documented for any board in our index. The same code differs between manufacturers — the board model is required before any diagnosis.',
        next_steps: ['Identify the control board model and revision', 'Upload a photograph of the control panel and the board', 'Submit a LED blink sequence'],
      }, 404);
    }
    return json({ ok: true, normalized: code, count: results.length, data: results });
  }

  if (p === '/api/diagnostics/led' && m === 'POST') {
    const body = await request.json().catch(() => ({}));
    const decoded = decodeBlinkPattern(body.sequence || []);
    if (!decoded.valid) return bad(decoded.reason, 422, 'INVALID_SEQUENCE');
    const evidence = ['USER_TEXT'];
    if (body.board_photo_url) evidence.push('USER_PHOTO');
    if (body.panel_photo_url) evidence.push('BOARD_PHOTO_OCR');
    const conf = confidenceFromEvidence(evidence);
    let matches = [];
    if (body.board_model) {
      const { results } = await env.DB.prepare(
        `SELECT e.code_raw,e.code_norm,e.description,e.verification_status FROM error_codes e
         JOIN control_boards b ON b.id=e.board_id
         WHERE b.board_model LIKE ? AND (e.code_norm LIKE ? OR e.code_format='LED_BLINK')`,
      ).bind(`%${body.board_model}%`, `%${decoded.canonical.replace(/-/g, '')}%`).all();
      matches = results;
    }
    return json({
      ok: true,
      decoded,
      confidence: conf,
      matches,
      disclaimer: conf.verdict === 'CONFIRMED_BY_DOCUMENTATION'
        ? 'Documentation-backed match. Confirm against the manual page before repair.'
        : 'NOT a confirmed diagnosis. A blink count alone is ambiguous across boards and revisions.',
    });
  }

  if (p === '/api/documents') {
    const { results } = await env.DB.prepare(
      `SELECT d.id,d.title,d.doc_type,d.version,d.published_at,d.url,d.license_status,d.verification_status,
              mf.name AS manufacturer, mm.model_number
       FROM technical_documents d LEFT JOIN manufacturers mf ON mf.id=d.manufacturer_id
       LEFT JOIN machine_models mm ON mm.id=d.model_id
       ${q.brand ? 'WHERE mf.slug=?' : ''} ORDER BY d.published_at DESC LIMIT 200`,
    ).bind(...(q.brand ? [q.brand] : [])).all();
    return json({ ok: true, count: results.length, data: results, copyright: 'Link-only records point to the manufacturer’s own server. No PDF is mirrored or re-hosted.' });
  }

  if (p === '/api/videos') {
    const { results } = await env.DB.prepare(
      `SELECT v.*, mm.model_number FROM repair_videos v LEFT JOIN machine_models mm ON mm.id=v.model_id
       ORDER BY v.verification_status, v.title LIMIT 200`,
    ).all();
    return json({ ok: true, count: results.length, data: results, notice: results.length ? undefined : 'VERIFIED VIDEO NOT AVAILABLE YET.' });
  }

  if (p === '/api/updates') {
    const { results } = await env.DB.prepare(
      `SELECT d.*, s.name AS source_name FROM discovered_records d JOIN data_sources s ON s.id=d.source_id
       ORDER BY d.detected_at DESC LIMIT 100`,
    ).all();
    return json({ ok: true, count: results.length, data: results });
  }

  if (p === '/api/submissions' && m === 'POST') {
    const body = await request.json().catch(() => ({}));
    if (!body.kind || !body.payload) return bad('kind and payload are required', 422, 'MISSING_FIELDS');
    const id = uid('sub');
    await env.DB.prepare(
      `INSERT INTO user_submissions (id,kind,payload_json,evidence_urls,contributor) VALUES (?,?,?,?,?)`,
    ).bind(id, String(body.kind).toUpperCase(), JSON.stringify(body.payload), JSON.stringify(body.evidence_urls || []), body.contributor || 'anonymous').run();
    return json({ ok: true, id, status: 'PENDING', message: 'Submitted for moderation. It will never become verified data automatically.' }, 201);
  }

  /* ----------------------------- admin -------------------------------- */
  if (p === '/api/admin/bootstrap' && m === 'POST') {
    const body = await request.json().catch(() => ({}));
    if (!env.ADMIN_BOOTSTRAP_TOKEN || body.token !== env.ADMIN_BOOTSTRAP_TOKEN) return bad('Invalid bootstrap token', 403, 'FORBIDDEN');
    const existing = await env.DB.prepare(`SELECT COUNT(*) AS c FROM users WHERE role='ADMIN'`).first();
    if (existing.c > 0) return bad('Admin already exists', 409, 'ALREADY_BOOTSTRAPPED');
    if (!body.email || !body.password || body.password.length < 12) return bad('email and a 12+ char password required', 422, 'WEAK_CREDENTIAL');
    const salt = crypto.randomUUID();
    const hash = await hashPassword(body.password, salt);
    const id = uid('usr');
    await env.DB.prepare(`INSERT INTO users (id,email,role,password_hash,salt) VALUES (?,?,'ADMIN',?,?)`).bind(id, body.email, hash, salt).run();
    await audit(env, body.email, 'ADMIN_BOOTSTRAP', 'users', id, null, { role: 'ADMIN' });
    return json({ ok: true, id }, 201);
  }

  if (p === '/api/admin/login' && m === 'POST') {
    const body = await request.json().catch(() => ({}));
    const u = await env.DB.prepare(`SELECT * FROM users WHERE email=?`).bind(body.email || '').first();
    if (!u) return bad('Invalid credentials', 401, 'INVALID_CREDENTIALS');
    const hash = await hashPassword(body.password || '', u.salt);
    if (hash !== u.password_hash) return bad('Invalid credentials', 401, 'INVALID_CREDENTIALS');
    const token = crypto.randomUUID() + crypto.randomUUID();
    const th = await sha256Hex(token + (env.SESSION_PEPPER || ''));
    const exp = new Date(Date.now() + 1000 * 60 * 60 * 12).toISOString();
    await env.DB.prepare(`INSERT INTO sessions (id,user_id,token_hash,expires_at) VALUES (?,?,?,?)`).bind(uid('ses'), u.id, th, exp).run();
    return json({ ok: true, token, expires_at: exp, role: u.role });
  }

  if (p === '/api/admin/review' && m === 'POST') {
    const guard = await requireRole(request, env, ['ADMIN', 'REVIEWER']);
    if (guard.error) return guard.error;
    const body = await request.json().catch(() => ({}));
    const { entity_table, entity_id, decision, evidence } = body;
    const allowed = { machine_models: 1, timing_specifications: 1, error_codes: 1, technical_documents: 1, discovered_records: 1, repair_videos: 1, machine_specifications: 1 };
    if (!allowed[entity_table]) return bad('entity_table not reviewable', 422, 'BAD_TABLE');
    if (!['VERIFIED', 'REJECTED', 'OUTDATED'].includes(decision)) return bad('bad decision', 422, 'BAD_DECISION');
    if (!evidence || String(evidence).trim().length < 5) return bad('evidence is mandatory for a review decision', 422, 'EVIDENCE_REQUIRED');

    const before = await env.DB.prepare(`SELECT * FROM ${entity_table} WHERE id=?`).bind(entity_id).first();
    if (!before) return bad('record not found', 404, 'NOT_FOUND');
    const statusCol = entity_table === 'discovered_records' ? 'status' : (entity_table === 'technical_documents' ? 'verification_status' : 'verification_status');
    const from = before[statusCol];
    if (!canTransition(from, decision) && from !== decision) {
      return bad(`Illegal transition ${from} -> ${decision}`, 409, 'ILLEGAL_TRANSITION');
    }
    if (decision === 'VERIFIED') {
      // server-side integrity: never verify a measurement with no source
      if (entity_table === 'timing_specifications') {
        const check = validateMeasurement({
          value: before.spec_value, unit: before.unit, reference_point: before.reference_point,
          source_url: before.source_url, verification_status: 'VERIFIED',
        });
        if (!check.ok) return json({ ok: false, error: 'VERIFICATION_BLOCKED', reasons: check.errors,
          message: 'This timing row cannot be verified: a measurement needs a value, an allowed unit, a reference point and a source URL.' }, 422);
      }
      if (!before.source_url) return bad('Cannot verify a record without a source_url', 422, 'SOURCE_REQUIRED');
    }
    await env.DB.prepare(`UPDATE ${entity_table} SET ${statusCol}=? WHERE id=?`).bind(decision, entity_id).run();
    await env.DB.prepare(
      `INSERT INTO verification_records (id,entity_table,entity_id,reviewer,decision,evidence) VALUES (?,?,?,?,?,?)`,
    ).bind(uid('ver'), entity_table, entity_id, guard.user.email, decision, String(evidence)).run();
    await audit(env, guard.user.email, `REVIEW_${decision}`, entity_table, entity_id, { status: from }, { status: decision });
    return json({ ok: true, entity_table, entity_id, from, to: decision });
  }

  if (p === '/api/admin/timing' && m === 'POST') {
    const guard = await requireRole(request, env, ['ADMIN', 'REVIEWER']);
    if (guard.error) return guard.error;
    const b = await request.json().catch(() => ({}));
    if (!b.model_id || !b.system || !b.operation) return bad('model_id, system, operation required', 422, 'MISSING_FIELDS');
    const check = validateMeasurement({ value: b.spec_value, unit: b.unit, reference_point: b.reference_point, source_url: b.source_url });
    if (b.spec_value != null && !check.ok) return json({ ok: false, error: 'INVALID_MEASUREMENT', reasons: check.errors }, 422);
    const id = uid('tim');
    await env.DB.prepare(
      `INSERT INTO timing_specifications (id,model_id,system,operation,spec_value,unit,reference_point,operating_position,required_tools,measurement_procedure,adjustment_procedure,common_mistakes,verification_checklist,source_url,page_ref,verification_status)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'IMPORTED')`,
    ).bind(id, b.model_id, b.system, b.operation, b.spec_value ?? null, b.unit ?? null, b.reference_point ?? null,
      b.operating_position ?? null, b.required_tools ?? null, b.measurement_procedure ?? null,
      b.adjustment_procedure ?? null, b.common_mistakes ?? null, b.verification_checklist ?? null,
      b.source_url ?? null, b.page_ref ?? null).run();
    await audit(env, guard.user.email, 'CREATE_TIMING', 'timing_specifications', id, null, b);
    return json({ ok: true, id, verification_status: 'IMPORTED', note: 'Created as IMPORTED. It is invisible as a spec until a reviewer verifies it.' }, 201);
  }

  if (p === '/api/admin/discovered') {
    const guard = await requireRole(request, env, ['ADMIN', 'REVIEWER']);
    if (guard.error) return guard.error;
    const { results } = await env.DB.prepare(
      `SELECT d.*, s.name AS source_name, s.url AS source_url FROM discovered_records d
       JOIN data_sources s ON s.id=d.source_id ORDER BY d.detected_at DESC LIMIT 200`,
    ).all();
    return json({ ok: true, count: results.length, data: results });
  }

  if (p === '/api/admin/audit') {
    const guard = await requireRole(request, env, ['ADMIN']);
    if (guard.error) return guard.error;
    const { results } = await env.DB.prepare(`SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 200`).all();
    return json({ ok: true, count: results.length, data: results });
  }

  if (p === '/api/admin/stats') {
    const guard = await requireRole(request, env, ['ADMIN', 'REVIEWER']);
    if (guard.error) return guard.error;
    const counts = {};
    for (const t of ['manufacturers', 'machine_models', 'timing_specifications', 'error_codes', 'control_boards', 'technical_documents', 'repair_videos', 'discovered_records', 'user_submissions']) {
      counts[t] = (await env.DB.prepare(`SELECT COUNT(*) AS c FROM ${t}`).first()).c;
    }
    counts.verified_timing = (await env.DB.prepare(`SELECT COUNT(*) AS c FROM timing_specifications WHERE verification_status='VERIFIED'`).first()).c;
    counts.verified_errors = (await env.DB.prepare(`SELECT COUNT(*) AS c FROM error_codes WHERE verification_status='VERIFIED'`).first()).c;
    return json({ ok: true, counts });
  }

  if (p.startsWith('/api/admin/run-discovery') && m === 'POST') {
    const guard = await requireRole(request, env, ['ADMIN']);
    if (guard.error) return guard.error;
    const result = await runDiscovery(env, 'manual');
    return json({ ok: true, ...result });
  }

  return bad('Not found', 404, 'NOT_FOUND');
}

/* --------------------------- discovery --------------------------------- */
// Fetching a URL is allowed; *parsing a manufacturer catalogue into technical
// values* is not automated without human review. This job only registers change
// fingerprints and pushes them into the review queue as DISCOVERED.
async function runDiscovery(env, trigger) {
  const { results: sources } = await env.DB.prepare(`SELECT * FROM data_sources WHERE enabled=1`).all();
  let found = 0;
  let failed = 0;
  for (const s of sources) {
    try {
      const res = await fetch(s.url, { headers: { 'user-agent': 'SewingMachineAutoSpy/0.1 (+discovery)' }, cf: { cacheTtl: 900 } });
      const text = await res.text();
      const title = (text.match(/<title[^>]*>([^<]{3,200})<\/title>/i) || [, s.name])[1].trim();
      const len = text.length;
      const fp = await sha256Hex(`${s.id}|${res.status}|${len}|${title}`);
      const dup = await env.DB.prepare(`SELECT id FROM discovered_records WHERE fingerprint=?`).bind(fp).first();
      if (!dup) {
        await env.DB.prepare(
          `INSERT INTO discovered_records (id,source_id,url,title,kind,fingerprint,status) VALUES (?,?,?,?,'PAGE',?,'DISCOVERED')`,
        ).bind(uid('disc'), s.id, s.url, title, fp).run();
        found++;
      }
      await env.DB.prepare(`UPDATE data_sources SET last_checked_at=datetime('now'), last_result=? WHERE id=?`)
        .bind(`HTTP ${res.status} · ${len} bytes · ${trigger}`, s.id).run();
    } catch (e) {
      failed++;
      await env.DB.prepare(`UPDATE data_sources SET last_checked_at=datetime('now'), last_result=? WHERE id=?`)
        .bind(`ERROR ${String(e.message).slice(0, 160)}`, s.id).run();
    }
  }
  return { trigger, sources: sources.length, new_records: found, failed };
}

/* ------------------------------ assets -------------------------------- */
const ASSET_MAP = {
  '/': { file: 'public/index.html', type: 'text/html; charset=utf-8' },
  '/admin': { file: 'public/index.html', type: 'text/html; charset=utf-8' },
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      try {
        return await router(request, env);
      } catch (e) {
        return json({ ok: false, error: 'SERVER_ERROR', message: String(e.message).slice(0, 200) }, 500);
      }
    }
    // Static assets via Workers Assets when bound, else single-file fallback.
    if (env.ASSETS) return env.ASSETS.fetch(request);
    const asset = ASSET_MAP[url.pathname];
    if (asset && env.__STATIC_HTML) {
      return new Response(env.__STATIC_HTML, { headers: { 'content-type': asset.type } });
    }
    return bad('Not found', 404, 'NOT_FOUND');
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(runDiscovery(env, `cron:${event.cron}`));
  },
};
