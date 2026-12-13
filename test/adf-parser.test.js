import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compilePolicyDocument, hashRule, nodeText, normalizeField, parseLimitNumber, lintStatus } from '../src/engine/adf-parser.js';
import { doc, table, text, HEADER } from './helpers.js';

test('compiles a rule table into normalized rules with sha256 row hashes', () => {
  const adf = doc(table(HEADER, [['fin-02', 'Discount %', 'Max', '40', 'blocker', 'Finance', 'Approved cap']]));
  const { rules, warnings, tablesFound } = compilePolicyDocument(adf);
  assert.equal(tablesFound, 1);
  assert.deepEqual(warnings, []);
  assert.equal(rules.length, 1);
  const [rule] = rules;
  assert.equal(rule.ruleId, 'FIN-02');
  assert.equal(rule.field, 'discount_pct');
  assert.equal(rule.check, 'max');
  assert.equal(rule.limit, '40');
  assert.equal(rule.severity, 'Blocker');
  assert.match(rule.rowHash, /^[a-f0-9]{64}$/);
  assert.equal(rule.rowHash, hashRule(rule));
});

test('accepts the ADF body as a JSON string, as returned by the REST API', () => {
  const adf = JSON.stringify(doc(table(HEADER, [['A-1', 'x', 'required', '', 'High', '', '']])));
  assert.equal(compilePolicyDocument(adf).rules.length, 1);
});

test('invalid JSON body produces a lint warning instead of throwing', () => {
  const result = compilePolicyDocument('{not json');
  assert.equal(result.rules.length, 0);
  assert.match(result.warnings[0].message, /not valid ADF/);
});

test('header columns can be reordered and aliased', () => {
  const adf = doc(table(['Severity', 'Operator', 'Fact', 'ID', 'Value'], [['High', 'max length', 'Store Title', 'aso-01', '30']]));
  const { rules } = compilePolicyDocument(adf);
  assert.deepEqual(
    { id: rules[0].ruleId, field: rules[0].field, check: rules[0].check, limit: rules[0].limit, severity: rules[0].severity },
    { id: 'ASO-01', field: 'store_title', check: 'max_length', limit: '30', severity: 'High' }
  );
});

test('ignores tables that are not rule tables and finds tables nested in layouts', () => {
  const nested = { type: 'layoutSection', content: [{ type: 'layoutColumn', content: [table(HEADER, [['N-1', 'f', 'equals', 'yes', 'Low', '', '']])] }] };
  const adf = doc(table(['Name', 'Notes'], [['a', 'b']]), nested);
  const result = compilePolicyDocument(adf);
  assert.equal(result.tablesFound, 1);
  assert.equal(result.rules[0].ruleId, 'N-1');
});

test('reports lint warnings for malformed rows and keeps valid ones', () => {
  const adf = doc(
    table(HEADER, [
      ['', 'field', 'max', '1', 'High', '', ''],
      ['R-1', '', 'max', '1', 'High', '', ''],
      ['R-2', 'f', 'between', '1', 'High', '', ''],
      ['R-3', 'f', 'max', 'forty', 'High', '', ''],
      ['R-4', 'f', 'forbid_terms', '', 'High', '', ''],
      ['R-5', 'f', 'max', '10', 'Urgent', '', ''],
      ['R-5', 'g', 'max', '10', 'High', '', ''],
      ['', '', '', '', '', '', '']
    ])
  );
  const { rules, warnings } = compilePolicyDocument(adf);
  assert.deepEqual(rules.map((r) => r.ruleId), ['R-5']);
  assert.equal(rules[0].severity, 'Medium');
  const messages = warnings.map((w) => w.message).join('\n');
  assert.match(messages, /no Rule ID/);
  assert.match(messages, /R-1 has no Field/);
  assert.match(messages, /unknown Check "between"/);
  assert.match(messages, /numeric Limit/);
  assert.match(messages, /R-4 needs a Limit/);
  assert.match(messages, /unknown Severity "Urgent"/);
  assert.match(messages, /Duplicate Rule ID R-5/);
  assert.equal(lintStatus({ rules, warnings }), 'Needs Fix');
});

test('page without a rule table gets a helpful warning', () => {
  const result = compilePolicyDocument(doc({ type: 'paragraph', content: [text('hello')] }));
  assert.equal(result.tablesFound, 0);
  assert.match(result.warnings[0].message, /No rule table found/);
});

test('cell text includes links, smart links, mentions, and collapses whitespace', () => {
  const cellNode = {
    type: 'tableCell',
    content: [
      { type: 'paragraph', content: [text('see  '), text('policy', [{ type: 'link', attrs: { href: 'https://a.b' } }])] },
      { type: 'paragraph', content: [{ type: 'inlineCard', attrs: { url: 'https://c.d/x' } }, { type: 'mention', attrs: { text: '@Legal' } }] }
    ]
  };
  assert.equal(nodeText(cellNode).replace(/\s+/g, ' ').trim(), 'see policy https://c.d/x@Legal');
});

test('row hash ignores owner and rationale but tracks limit changes', () => {
  const base = { ruleId: 'F-1', field: 'd', check: 'max', limit: '40', severity: 'High', owner: 'A', rationale: 'x' };
  assert.equal(hashRule(base), hashRule({ ...base, owner: 'B', rationale: 'y' }));
  assert.notEqual(hashRule(base), hashRule({ ...base, limit: '30' }));
});

test('number and field normalization', () => {
  assert.equal(parseLimitNumber('$10,000'), 10000);
  assert.equal(parseLimitNumber('48h'), 48);
  assert.equal(parseLimitNumber('0.1'), 0.1);
  assert.ok(Number.isNaN(parseLimitNumber('none')));
  assert.equal(normalizeField('  Build Lead-Time (hours) '), 'build_lead_time_hours');
});
