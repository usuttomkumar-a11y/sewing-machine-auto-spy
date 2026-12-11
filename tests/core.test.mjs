import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  normalizeErrorCode, codeFamily, validateMeasurement, publicationGate,
  confidenceFromEvidence, decodeBlinkPattern, scoreMatch, canTransition,
} from '../src/lib/core.js';

test('error code normalisation is format-independent', () => {
  const cases = [['E01', 'E01'], ['E-01', 'E01'], ['Err 01', 'E01'], ['ERROR 7', 'E7'],
                 ['AL-01', 'AL01'], ['Alarm 01', 'AL01'], ['alarm-12', 'AL12'], ['  e 07 ', 'E07']];
  for (const [raw, expected] of cases) assert.equal(normalizeErrorCode(raw), expected, raw);
  assert.equal(normalizeErrorCode(''), null);
  assert.equal(normalizeErrorCode(null), null);
});

test('code family separates prefix from numeric part', () => {
  assert.deepEqual(codeFamily('E-07'), { norm: 'E07', prefix: 'E', digits: '07' });
  assert.deepEqual(codeFamily('LED3'), { norm: 'LED3', prefix: 'LED', digits: '3' });
});

test('measurement validation rejects structurally useless rows', () => {
  const good = validateMeasurement({ value: 12, unit: 'mm', reference_point: 'needle bar top', verification_status: 'IMPORTED' });
  assert.equal(good.ok, true);

  assert.deepEqual(validateMeasurement({ unit: 'mm', reference_point: 'x' }).errors, ['MISSING_VALUE']);
  assert.deepEqual(validateMeasurement({ value: 'n/a', unit: 'mm', reference_point: 'x' }).errors, ['NON_NUMERIC_VALUE']);
  assert.deepEqual(validateMeasurement({ value: -1, unit: 'mm', reference_point: 'x' }).errors, ['NEGATIVE_VALUE']);
  assert.deepEqual(validateMeasurement({ value: 1, reference_point: 'x' }).errors, ['MISSING_UNIT']);
  assert.deepEqual(validateMeasurement({ value: 1, unit: 'furlong', reference_point: 'x' }).errors, ['UNIT_NOT_ALLOWED']);
  assert.deepEqual(validateMeasurement({ value: 1, unit: 'mm' }).errors, ['MISSING_REFERENCE_POINT']);
  assert.ok(validateMeasurement({ value: 1, unit: 'mm', reference_point: 'x', verification_status: 'VERIFIED' })
    .errors.includes('VERIFIED_WITHOUT_SOURCE'));
});

test('publication gate never promotes unsourced data', () => {
  const missing = publicationGate({ verification_status: 'IMPORTED' });
  assert.equal(missing.publishable, false);
  assert.equal(missing.label, 'OFFICIAL SPECIFICATION NOT VERIFIED — DO NOT ASSUME');

  const lead = publicationGate({ verification_status: 'IMPORTED', spec_value: '1.2', source_url: 'https://x' });
  assert.equal(lead.publishable, false);
  assert.equal(lead.level, 'UNVERIFIED');

  const ok = publicationGate({ verification_status: 'VERIFIED', spec_value: '1.2', source_url: 'https://x' });
  assert.equal(ok.publishable, true);
  assert.equal(ok.level, 'MANUFACTURER_VERIFIED');

  const tampered = publicationGate({ verification_status: 'VERIFIED', spec_value: '1.2' });
  assert.equal(tampered.publishable, false);
  assert.equal(tampered.level, 'CONFLICTING_DATA');
});

test('confidence is hard-capped without documentation', () => {
  assert.equal(confidenceFromEvidence([]).verdict, 'INSUFFICIENT_EVIDENCE');
  const photoOnly = confidenceFromEvidence(['USER_PHOTO', 'BOARD_PHOTO_OCR']);
  assert.equal(photoOnly.capped, true);
  assert.ok(photoOnly.score <= 0.6, `photo-only score was ${photoOnly.score}`);
  assert.notEqual(photoOnly.verdict, 'CONFIRMED_BY_DOCUMENTATION');

  const documented = confidenceFromEvidence(['MANUFACTURER_MANUAL', 'EXPERT_REVIEW']);
  assert.equal(documented.capped, false);
  assert.equal(documented.verdict, 'CONFIRMED_BY_DOCUMENTATION');
});

test('LED blink decoding flags collisions instead of guessing', () => {
  assert.equal(decodeBlinkPattern([3, 2]).canonical, '3-2');
  assert.equal(decodeBlinkPattern([3]).ambiguous, true);
  assert.equal(decodeBlinkPattern([0, 2]).valid, false);
  assert.equal(decodeBlinkPattern([99]).valid, false);
  assert.equal(decodeBlinkPattern([]).valid, false);
});

test('search scoring ranks exact model matches above narrative text', () => {
  const a = scoreMatch({ model_number: 'LK-1900C' }, 'lk-1900c');
  const b = scoreMatch({ text: 'the lk-1900c is a bartacker' }, 'lk-1900c');
  assert.ok(a > b, `${a} should beat ${b}`);
  assert.equal(scoreMatch({ model_number: 'X' }, ''), 0);
});

test('status machine forbids skipping verification', () => {
  assert.equal(canTransition('IMPORTED', 'VERIFIED'), false);
  assert.equal(canTransition('IMPORTED', 'UNDER_REVIEW'), true);
  assert.equal(canTransition('UNDER_REVIEW', 'VERIFIED'), true);
  assert.equal(canTransition('DISCOVERED', 'PUBLISHED'), false);
});

test('seed data contains zero fabricated measurements or error codes', () => {
  const sql = readFileSync(new URL('../seed/0002_seed_source_verified.sql', import.meta.url), 'utf8');
  assert.equal(/INSERT INTO timing_specifications/i.test(sql), false, 'seed must not invent timing values');
  assert.equal(/INSERT INTO error_codes/i.test(sql), false, 'seed must not invent error codes');
  // every seeded document must be a link-only reference and must carry its source URL
  const docRows = [...sql.matchAll(/INSERT INTO technical_documents[\s\S]*?;/gi)];
  for (const row of docRows) assert.ok(/https:\/\//.test(row[0]), 'seeded document without a real URL');
  assert.ok(/LINK_ONLY/.test(sql), 'seeded documents must be link-only (copyright)');
});
