import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compilePolicyDocument } from '../src/engine/adf-parser.js';
import { detectDrift, diffPolicyVersions, pinRules } from '../src/engine/drift-detector.js';
import { evaluateLaunch, VERDICT } from '../src/engine/rule-evaluator.js';
import { doc, table, HEADER, onPage } from './helpers.js';

const compile = (rows) => compilePolicyDocument(doc(table(HEADER, rows))).rules;
const V1 = [
  ['FIN-01', 'ad_spend_usd', 'max', '10000', 'High', 'Finance', ''],
  ['FIN-02', 'discount_pct', 'max', '40', 'Blocker', 'Finance', '']
];

test('no drift when the policy is unchanged (owner/rationale edits do not count)', () => {
  const pins = pinRules(onPage(compile(V1), 'p1', 1));
  const reworded = V1.map((r) => [...r.slice(0, 5), 'Someone else', 'New wording']);
  assert.deepEqual(detectDrift(pins, onPage(compile(reworded), 'p1', 2)), []);
});

test('limit change produces an exact row-level diff', () => {
  const pins = pinRules(onPage(compile(V1), 'p1', 1));
  const v2 = onPage(compile([V1[0], ['FIN-02', 'discount_pct', 'max', '30', 'Blocker', 'Finance', '']]), 'p1', 2);
  const diffs = detectDrift(pins, v2);
  assert.equal(diffs.length, 1);
  assert.equal(diffs[0].type, 'changed');
  assert.deepEqual(diffs[0].changes, [{ prop: 'limit', from: '40', to: '30' }]);
  assert.equal(diffs[0].summary, 'FIN-02: limit changed from 40 to 30 in Policy v2');
  assert.equal(diffs[0].fromVersion, 1);
  assert.equal(diffs[0].toVersion, 2);
});

test('removed and added rules on a pinned page are reported', () => {
  const pins = pinRules(onPage(compile(V1), 'p1', 1));
  const v2 = onPage(compile([V1[1], ['FIN-04', 'promo_days', 'max', '14', 'High', 'Finance', '']]), 'p1', 2);
  const diffs = detectDrift(pins, v2);
  assert.deepEqual(diffs.map((d) => `${d.ruleId}:${d.type}`), ['FIN-01:removed', 'FIN-04:added']);
  assert.match(diffs[0].summary, /rule removed/);
  assert.match(diffs[1].summary, /new rule added in Policy v2 \(promo_days max 14\)/);
});

test('rules on unpinned pages and pages without fresh data are ignored', () => {
  const pins = pinRules(onPage(compile(V1), 'p1', 1));
  const otherPage = onPage(compile([['WEB-01', 'canonical_url', 'url_required', '', 'High', '', '']]), 'p2', 5);
  assert.deepEqual(detectDrift(pins, otherPage), []);
  assert.deepEqual(detectDrift(null, otherPage), []);
});

test('pageIds option scopes the comparison to the page that changed', () => {
  const pins = pinRules([...onPage(compile(V1), 'p1', 1), ...onPage(compile([['WEB-05', 'noindex', 'equals', 'no', 'Blocker', '', '']]), 'p2', 1)]);
  const v2 = onPage(compile([['WEB-05', 'noindex', 'equals', 'yes', 'Blocker', '', '']]), 'p2', 2);
  const diffs = detectDrift(pins, v2, { pageIds: ['p2'] });
  assert.deepEqual(diffs.map((d) => d.ruleId), ['WEB-05']);
});

test('end to end: cleared at v1, Finance lowers the cap, launch becomes DRIFTED', () => {
  const facts = { ad_spend_usd: '8000', discount_pct: '35' };
  const v1 = onPage(compile(V1), 'p1', 1);
  const first = evaluateLaunch(v1, facts);
  assert.equal(first.verdict, VERDICT.CLEARED);
  const pins = pinRules(v1);

  const v2 = onPage(compile([V1[0], ['FIN-02', 'discount_pct', 'max', '30', 'Blocker', 'Finance', '']]), 'p1', 2);
  const diffs = detectDrift(pins, v2);
  const second = evaluateLaunch(v2, facts, diffs);
  assert.equal(second.verdict, VERDICT.DRIFTED);
  assert.equal(second.findings[0].ruleId, 'FIN-02');
  assert.equal(second.findings[0].message, 'Ticket: 35 vs Policy limit: max 30.');
});

test('diffPolicyVersions compares version N-1 with N, including a first version', () => {
  const before = compile(V1);
  const after = compile([V1[0], ['FIN-02', 'discount_pct', 'max', '30', 'High', 'Finance', '']]);
  const diffs = diffPolicyVersions(before, after, { pageId: 'p1', fromVersion: 1, toVersion: 2 });
  assert.equal(diffs.length, 1);
  assert.equal(diffs[0].summary, 'FIN-02: limit changed from 40 to 30; severity changed from Blocker to High in Policy v2');
  const fromEmpty = diffPolicyVersions([], before, { pageId: 'p1', fromVersion: 1, toVersion: 2 });
  assert.deepEqual(fromEmpty.map((d) => d.type), ['added', 'added']);
});
