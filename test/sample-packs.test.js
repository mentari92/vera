import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compilePolicyDocument, SUPPORTED_CHECKS } from '../src/engine/adf-parser.js';
import { evaluateLaunch, VERDICT } from '../src/engine/rule-evaluator.js';
import { SAMPLE_PACKS, DEMO_FACTS, buildPackDocument } from '../src/engine/sample-packs.js';
import { FACT_GROUPS, extraFields, sanitizeFacts } from '../src/engine/fact-catalog.js';
import { buildFixDescription, buildChecklistComment, buildReceiptComment, fixSummary } from '../src/engine/jira-adf.js';
import { onPage } from './helpers.js';

const compiledPacks = SAMPLE_PACKS.map((pack, i) => ({ pack, compiled: compilePolicyDocument(buildPackDocument(pack)), pageId: String(100 + i) }));
const allRules = compiledPacks.flatMap(({ compiled, pageId, pack }) => onPage(compiled.rules, pageId, 1, pack.title));

/** Walks an ADF tree and returns every node, to validate structure. */
const walk = (node, out = []) => {
  out.push(node);
  (node.content || []).forEach((child) => walk(child, out));
  return out;
};

test('every seeded pack compiles cleanly through the real compiler', () => {
  assert.equal(SAMPLE_PACKS.length, 3);
  for (const { pack, compiled } of compiledPacks) {
    assert.deepEqual(compiled.warnings, [], pack.title);
    assert.equal(compiled.rules.length, pack.rows.length, pack.title);
  }
  assert.equal(allRules.length, 18);
  // The packs exercise all 8 operators except `required`, which the docs table demonstrates.
  const used = new Set(allRules.map((r) => r.check));
  for (const check of SUPPORTED_CHECKS.filter((c) => c !== 'required')) assert.ok(used.has(check), check);
});

test('demo facts clear every sample rule (first audit is CLEARED at 100)', () => {
  const result = evaluateLaunch(allRules, DEMO_FACTS);
  assert.equal(result.verdict, VERDICT.CLEARED);
  assert.equal(result.score, 100);
});

test('every sample field has a facts editor input, and unknown fields are surfaced', () => {
  assert.deepEqual(extraFields(allRules), []);
  assert.deepEqual(extraFields([...allRules, { field: 'promo_days' }]), ['promo_days']);
  const catalog = FACT_GROUPS.flatMap((g) => g.facts.map((f) => f.field)).sort();
  assert.deepEqual(catalog, Object.keys(DEMO_FACTS).sort());
});

test('sanitizeFacts drops unknown keys and blank values', () => {
  const clean = sanitizeFacts({ discount_pct: ' 35 ', evil: 'x', ad_copy: '', promo_days: 3 }, ['promo_days']);
  assert.deepEqual(clean, { discount_pct: '35', promo_days: '3' });
});

test('Jira ADF builders produce valid docs without empty text nodes', () => {
  const facts = { ...DEMO_FACTS, discount_pct: '45', ad_copy: 'Guaranteed results' };
  const result = evaluateLaunch(allRules, facts);
  const conflicts = result.findings.filter((f) => f.status === 'FAIL');
  assert.deepEqual(conflicts.map((f) => f.ruleId).sort(), ['ADS-01', 'ADS-02', 'FIN-02']);

  const clearance = { ...result, auditedAt: '2026-12-14T00:00:00.000Z', driftDiffs: [{ summary: 'FIN-02: limit changed from 40 to 30 in Policy v2' }], policies: [{ title: 'P', version: 2, versionUrl: 'https://x', ruleCount: 18 }] };
  const docs = [buildReceiptComment(clearance, { auditedBy: 'abc' }), buildChecklistComment(conflicts), ...conflicts.map((f) => buildFixDescription(f, 'GROW-142'))];
  for (const adf of docs) {
    assert.equal(adf.type, 'doc');
    assert.equal(adf.version, 1);
    for (const node of walk(adf)) {
      if (node.type === 'text') assert.ok(node.text.length > 0, 'empty text node');
      assert.ok(node.type, 'node without type');
    }
  }
  const receiptText = JSON.stringify(docs[0]);
  assert.ok(receiptText.includes(conflicts[0].rowHash), 'receipt includes SHA-256 row hash');
  assert.ok(receiptText.includes('does not certify legal compliance'));
  assert.ok(fixSummary({ ruleId: 'X', message: 'y'.repeat(400) }).length <= 255);
});

test('UI copy avoids em-dashes', () => {
  const copy = JSON.stringify([SAMPLE_PACKS, FACT_GROUPS, SAMPLE_PACKS.map(buildPackDocument)]);
  assert.ok(!copy.includes('\u2014'));
});
