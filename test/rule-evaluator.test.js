import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateRule, evaluateLaunch, computeScore, containsTerm, STATUS, VERDICT } from '../src/engine/rule-evaluator.js';

const rule = (check, limit, extra = {}) => ({ ruleId: 'R-1', field: 'f', check, limit, severity: 'High', ...extra });
const status = (check, limit, value) => evaluateRule(rule(check, limit), { f: value }).status;

test('max and min compare numbers, including units and currency', () => {
  assert.equal(status('max', '40', '35%'), STATUS.PASS);
  assert.equal(status('max', '40', '40'), STATUS.PASS);
  assert.equal(status('max', '30', '35'), STATUS.FAIL);
  assert.equal(status('max', '10000', '$12,500'), STATUS.FAIL);
  assert.equal(status('min', '48', '72h'), STATUS.PASS);
  assert.equal(status('min', '48', '24'), STATUS.FAIL);
  assert.equal(status('max', '40', 'lots'), STATUS.FAIL);
});

test('missing facts are NOT_ASSESSED for every operator, never PASS', () => {
  for (const [check, limit] of [['max', '1'], ['min', '1'], ['required', ''], ['forbid_terms', 'x'], ['require_terms', 'x'], ['max_length', '3'], ['equals', 'yes'], ['url_required', '']]) {
    for (const blank of [undefined, null, '', '   ']) {
      assert.equal(status(check, limit, blank), STATUS.NOT_ASSESSED, `${check} with ${JSON.stringify(blank)}`);
    }
  }
});

test('required fails on explicit negative answers', () => {
  assert.equal(status('required', '', 'https://x.y/map'), STATUS.PASS);
  assert.equal(status('required', '', 'No'), STATUS.FAIL);
});

test('forbid_terms matches whole terms case-insensitively', () => {
  assert.equal(status('forbid_terms', 'guaranteed; clinically proven', 'Results GUARANTEED in 7 days'), STATUS.FAIL);
  assert.equal(status('forbid_terms', 'guaranteed; clinically proven', 'Clinically  proven? no: clinically proven!'), STATUS.FAIL);
  assert.equal(status('forbid_terms', 'pro', 'A proven approach'), STATUS.PASS);
  assert.equal(status('forbid_terms', '#1', 'The #1 planner'), STATUS.FAIL);
  const finding = evaluateRule(rule('forbid_terms', 'guaranteed, risk-free'), { f: 'Risk-free and guaranteed' });
  assert.match(finding.message, /guaranteed, risk-free/);
});

test('require_terms needs every term', () => {
  assert.equal(status('require_terms', 'Terms apply', 'Save 35%. Terms apply.'), STATUS.PASS);
  assert.equal(status('require_terms', 'Terms apply; 18+', 'Save 35%. Terms apply.'), STATUS.FAIL);
});

test('max_length counts characters, not bytes', () => {
  assert.equal(status('max_length', '5', 'héllo'), STATUS.PASS);
  assert.equal(status('max_length', '5', 'hello!'), STATUS.FAIL);
  assert.equal(evaluateRule(rule('max_length', '30'), { f: 'x'.repeat(31) }).actual, '31 characters');
});

test('equals normalizes yes/no style answers', () => {
  assert.equal(status('equals', 'yes', 'True'), STATUS.PASS);
  assert.equal(status('equals', 'no', 'N'), STATUS.PASS);
  assert.equal(status('equals', 'yes', 'no'), STATUS.FAIL);
  assert.equal(status('equals', 'EU', 'eu'), STATUS.PASS);
});

test('url_required accepts only absolute http(s) URLs', () => {
  assert.equal(status('url_required', '', 'https://example.com/a'), STATUS.PASS);
  assert.equal(status('url_required', '', 'example.com/a'), STATUS.FAIL);
  assert.equal(status('url_required', '', 'javascript:alert(1)'), STATUS.FAIL);
  assert.equal(status('url_required', '', 'http://localhost'), STATUS.FAIL);
});

test('unknown operators are not assessed rather than passed', () => {
  assert.equal(status('between', '1', '5'), STATUS.NOT_ASSESSED);
});

test('verdicts: CLEARED, BLOCKED, NEEDS_DATA, DRIFTED and advisory Low severity', () => {
  const rules = [rule('max', '40', { ruleId: 'FIN-02', field: 'discount' }), rule('equals', 'yes', { ruleId: 'FIN-03', field: 'signoff' })];
  assert.equal(evaluateLaunch(rules, { discount: '35', signoff: 'yes' }).verdict, VERDICT.CLEARED);
  assert.equal(evaluateLaunch(rules, { discount: '45', signoff: 'yes' }).verdict, VERDICT.BLOCKED);
  assert.equal(evaluateLaunch(rules, { discount: '35' }).verdict, VERDICT.NEEDS_DATA);
  assert.equal(evaluateLaunch(rules, { discount: '45', signoff: 'yes' }, [{ ruleId: 'FIN-02' }]).verdict, VERDICT.DRIFTED);
  // Drift on a rule that still passes does not make the launch DRIFTED on re-audit.
  assert.equal(evaluateLaunch(rules, { discount: '35', signoff: 'yes' }, [{ ruleId: 'FIN-02' }]).verdict, VERDICT.CLEARED);
  // A failing Low severity rule is advisory and does not block.
  const low = [rule('max', '0.1', { ruleId: 'WEB-07', field: 'cls', severity: 'Low' })];
  const result = evaluateLaunch(low, { cls: '0.3' });
  assert.equal(result.verdict, VERDICT.CLEARED);
  assert.equal(result.counts.conflicts, 1);
  assert.equal(result.counts.blocking, 0);
  assert.equal(evaluateLaunch([], {}).verdict, VERDICT.NEEDS_DATA);
});

test('findings are sorted blocking first and score is severity weighted', () => {
  const rules = [
    rule('max', '10', { ruleId: 'A', field: 'a', severity: 'Low' }),
    rule('max', '10', { ruleId: 'B', field: 'b', severity: 'Blocker' }),
    rule('max', '10', { ruleId: 'C', field: 'c', severity: 'Medium' })
  ];
  const result = evaluateLaunch(rules, { a: '1', b: '99' });
  assert.deepEqual(result.findings.map((f) => f.ruleId), ['B', 'C', 'A']);
  // Pass weight: Low 1 of total 1 + 5 + 2 = 8 -> 13
  assert.equal(result.score, 13);
  assert.equal(computeScore([]), 0);
});

test('containsTerm escapes regex characters', () => {
  assert.equal(containsTerm('cost (USD) only', '(USD)'), true);
  assert.equal(containsTerm('a.b', 'a*b'), false);
});
