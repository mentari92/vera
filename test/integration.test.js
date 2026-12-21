/**
 * End-to-end behavior of the orchestration layer, trigger, consumer, issue context status
 * and Rovo actions, running the production modules against an in-memory Atlassian fake.
 */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeAtlassian, setLimit } from './fake-atlassian.js';

const world0 = installFakeAtlassian();
const vera = await import('../src/services/vera.js');
const { onPolicyPageEvent, onDriftJob } = await import('../src/events.js');
const actions = await import('../src/actions.js');
const { contextStatus } = await import('../src/context-status.js');

let world = world0;
beforeEach(() => {
  world = installFakeAtlassian();
});

const adsPageId = () => [...world.pages.values()].find((p) => p.title.includes('Ads')).id;
const property = (key) => world.properties.get(`${key}:vera-launch-gate`);

test('Load Sample Workspace creates 3 labeled pages and clears the demo launch at 100', async () => {
  const result = await vera.loadSampleWorkspace({ issueKey: 'GROW-1' });
  assert.equal(result.pages.length, 3);
  assert.deepEqual(result.pages.map((p) => p.action), ['created', 'created', 'created']);
  assert.ok([...world.pages.values()].every((p) => p.labels.has('vera-policy')));
  assert.equal(result.clearance.verdict, 'CLEARED');
  assert.equal(result.clearance.score, 100);
  assert.equal(Object.keys(result.clearance.pinnedRules).length, 18);
  assert.equal(property('GROW-1').state, 'CLEARED');

  // Seeding again reuses the pages instead of duplicating them.
  const again = await vera.loadSampleWorkspace({});
  assert.deepEqual(again.pages.map((p) => p.action), ['reused', 'reused', 'reused']);
  assert.equal(world.pages.size, 3);
  // Reset is a no-op when the tables already hold the sample values.
  const reset = await vera.loadSampleWorkspace({ resetContent: true });
  assert.deepEqual(reset.pages.map((p) => p.action), ['unchanged', 'unchanged', 'unchanged']);
});

test('Confluence edit -> trigger -> queue -> consumer flips CLEARED to DRIFTED with the exact diff', async () => {
  await vera.loadSampleWorkspace({ issueKey: 'GROW-1' });
  const pageId = adsPageId();
  const version = world.editPage(pageId, (adf) => setLimit(adf, 'FIN-02', '30'));

  await onPolicyPageEvent({ content: { id: pageId, type: 'page', version: { number: version } } });
  assert.deepEqual(world.queue.map((e) => e.body), [{ pageId, version: 2 }]);
  await onDriftJob({ body: world.queue[0].body });

  const clearance = world.kv.get('launch:clearance:GROW-1');
  assert.equal(clearance.verdict, 'DRIFTED');
  assert.deepEqual(clearance.driftDiffs.map((d) => d.summary), ['FIN-02: limit changed from 40 to 30 in Policy v2']);
  const fin02 = clearance.findings.find((f) => f.ruleId === 'FIN-02');
  assert.equal(fin02.status, 'FAIL');
  assert.equal(fin02.message, 'Ticket: 35 vs Policy limit: max 30.');
  assert.equal(property('GROW-1').state, 'DRIFTED');
  assert.equal(world.kv.get(`policy:compiled:${pageId}`).lastChange.diffs[0].summary, 'FIN-02: limit changed from 40 to 30 in Policy v2');
  assert.deepEqual(await contextStatus({ extension: { issue: { key: 'GROW-1' } } }), { status: { type: 'lozenge', value: { label: 'Drifted', type: 'moved' } } });

  // Re-audit keeps DRIFTED while the changed rule fails; fixing the fact clears and re-pins.
  assert.equal((await vera.runAudit('GROW-1')).verdict, 'DRIFTED');
  const facts = world.kv.get('launch:facts:GROW-1');
  const fixed = await vera.saveFactsAndAudit('GROW-1', { ...facts.values, discount_pct: '25' }, null);
  assert.equal(fixed.verdict, 'CLEARED');
  assert.equal(fixed.pinnedRules['FIN-02'].limit, '30');
  assert.equal(fixed.pinnedRules['FIN-02'].pageVersion, 2);
});

test('pages that are neither tracked nor labeled are ignored by the trigger', async () => {
  world.pages.set('999', { id: '999', title: 'Team lunch', spaceId: '1', labels: new Set(), versions: ['{"type":"doc","content":[]}'] });
  await onPolicyPageEvent({ content: { id: '999', type: 'page', version: { number: 1 } } });
  await onPolicyPageEvent({ content: { id: '999', type: 'blogpost' } });
  await onPolicyPageEvent({});
  assert.equal(world.queue.length, 0);
});

test('a newly labeled page is picked up by the trigger and the panel without seeding', async () => {
  await vera.loadSampleWorkspace({});
  const id = adsPageId();
  world.kv.delete('policy:index'); // e.g. a policy someone labeled by hand
  await onPolicyPageEvent({ content: { id, type: 'page', version: { number: 1 } } });
  assert.equal(world.queue.length, 1);
  assert.deepEqual(world.kv.get('policy:index'), [id]);
});

test('drift on a rule that still passes only flips CLEARED launches and re-audit clears again', async () => {
  await vera.loadSampleWorkspace({ issueKey: 'GROW-1' });
  world.editPage(adsPageId(), (adf) => setLimit(adf, 'FIN-02', '50'));
  const state = await vera.getIssueState('GROW-1'); // panel load detects drift even without the event
  assert.equal(state.clearance.verdict, 'DRIFTED');
  assert.equal(state.clearance.counts.conflicts, 0);
  const reaudit = await vera.runAudit('GROW-1');
  assert.equal(reaudit.verdict, 'CLEARED');
  assert.deepEqual(reaudit.driftDiffs, []);
});

test('Confluence unavailable: audits fall back to the compiled policies cached in KVS', async () => {
  await vera.loadSampleWorkspace({ issueKey: 'GROW-1' });
  world.confluenceInstalled = false;
  const clearance = await vera.runAudit('GROW-1');
  assert.equal(clearance.verdict, 'CLEARED');
  assert.equal(clearance.source, 'cache');
  assert.equal(clearance.confluence.connected, false);
  await assert.rejects(vera.loadSampleWorkspace({}), /not installed in Confluence/);
});

test('no policies yet: audit explains how to get started', async () => {
  await assert.rejects(vera.runAudit('GROW-1'), /Load Sample Workspace/);
  const state = await vera.getIssueState('GROW-1');
  assert.equal(state.policies.length, 0);
  assert.equal(state.clearance, null);
});

/** Seeds the workspace and makes GROW-1 fail FIN-02 and ADS-01. */
async function blockedLaunch() {
  await vera.loadSampleWorkspace({ issueKey: 'GROW-1' });
  const facts = world.kv.get('launch:facts:GROW-1');
  return vera.saveFactsAndAudit('GROW-1', { ...facts.values, discount_pct: '45', ad_copy: 'Guaranteed results. Terms apply.' }, null);
}

test('Create Fix Sub-tasks uses createmeta and never duplicates tickets', async () => {
  const clearance = await blockedLaunch();
  assert.equal(clearance.verdict, 'BLOCKED');
  const outcome = await vera.createFixTasks('GROW-1');
  assert.equal(outcome.mode, 'subtask');
  assert.deepEqual(outcome.created.map((c) => c.ruleId).sort(), ['ADS-01', 'FIN-02']);
  assert.ok(world.created.every((c) => c.fields.parent.key === 'GROW-1' && c.fields.issuetype.id === '10008'));
  assert.equal(world.created[0].fields.description.type, 'doc');
  const second = await vera.createFixTasks('GROW-1');
  assert.equal(second.mode, 'none');
  assert.equal(world.created.length, 2);
});

test('Create Fix Sub-tasks falls back to linked Tasks, then to a checklist comment', async () => {
  await blockedLaunch();
  world.issueTypes = world.issueTypes.filter((t) => !t.subtask);
  const tasks = await vera.createFixTasks('GROW-1');
  assert.equal(tasks.mode, 'task');
  assert.equal(world.links.length, 2);
  assert.ok(world.created.every((c) => !c.fields.parent));

  world = installFakeAtlassian();
  await blockedLaunch();
  world.requiredFields['10008'] = [{ fieldId: 'customfield_1', name: 'Budget code', required: true, hasDefaultValue: false }];
  world.failCreate = true;
  const checklist = await vera.createFixTasks('GROW-1');
  assert.equal(checklist.mode, 'checklist');
  assert.equal(world.comments.length, 1);
  assert.equal(world.comments[0].body.content[1].type, 'taskList');
});

test('Post Audit Receipt writes an ADF comment with page versions and SHA-256 hashes', async () => {
  const clearance = await blockedLaunch();
  await vera.postReceipt('GROW-1', 'acc-1');
  const text = JSON.stringify(world.comments[0].body);
  assert.ok(text.includes('Vera. Audit Receipt'));
  assert.ok(text.includes(clearance.findings[0].rowHash));
  assert.ok(text.includes('pageVersion=1'));
  assert.ok(world.kv.get('launch:clearance:GROW-1').receiptPostedAt);
  // The receipt names the user in Jira, but the app itself stores no account IDs (no personal data in KVS).
  assert.ok(text.includes('"mention"'));
  assert.ok(!JSON.stringify([...world.kv.values()]).includes('acc-1'));
});

test('Console lists only launches the viewer can see, with policy health', async () => {
  await blockedLaunch();
  world.kv.set('launch:index', ['GROW-1', 'SECRET-9']);
  world.kv.set('launch:clearance:SECRET-9', { issueKey: 'SECRET-9', verdict: 'BLOCKED' });
  const consoleState = await vera.getConsoleState();
  assert.deepEqual(consoleState.launches.map((l) => l.issueKey), ['GROW-1']);
  assert.equal(consoleState.policies.length, 3);
  assert.ok(consoleState.policies.every((p) => p.lint === 'Valid'));
  assert.equal(consoleState.siteUrl, 'https://vera.example');
});

test('Rovo actions: audit, list, explain and create return engine output with citations', async () => {
  await vera.loadSampleWorkspace({ issueKey: 'GROW-1' });
  world.editPage(adsPageId(), (adf) => setLimit(adf, 'FIN-02', '30'));

  const audit = await actions.auditLaunch({ context: { jira: { issueKey: 'GROW-1' } } });
  assert.equal(audit.status, 'ok');
  assert.equal(audit.verdict, 'DRIFTED');
  assert.ok(audit.findings[0].startsWith('FIN-02 [Blocker] CONFLICT'));
  assert.ok(audit.findings[0].includes('pageVersion=2'));
  assert.equal(world.kv.get('launch:clearance:GROW-1').verdict, 'CLEARED', 'audit-launch is read-only');

  await vera.getIssueState('GROW-1'); // persists the drift
  const list = await actions.listDrifted({});
  assert.equal(list.count, 1);
  assert.deepEqual(list.launches[0].policyDrift, ['FIN-02: limit changed from 40 to 30 in Policy v2']);
  assert.equal((await actions.listDrifted({ verdict: 'CLEARED' })).count, 0);

  const explain = await actions.explainRule({ ruleId: 'fin-02' });
  assert.equal(explain.limit, '30');
  assert.equal(explain.latestChange, 'FIN-02: limit changed from 40 to 30 in Policy v2');
  assert.match(explain.sourceUrl, /pageVersion=2$/);
  assert.equal((await actions.explainRule({ ruleId: 'NOPE-1' })).status, 'not_found');

  assert.equal((await actions.createFixSubtasks({ issueKey: 'GROW-1' }, {})).status, 'error', 'requires a signed-in user');
  const created = await actions.createFixSubtasks({ issueKey: 'grow-1' }, { principal: { accountId: 'acc-1' } });
  assert.equal(created.status, 'ok');
  assert.equal(created.mode, 'subtask');

  assert.equal((await actions.auditLaunch({ issueKey: 'not a key' })).status, 'error');
  assert.equal((await actions.auditLaunch({ issueKey: 'NOPE-1' })).status, 'error');

  // Issue key passed via Forge 2nd-arg context (jira.issueKey and extension.issue.key)
  const auditFromCtx = await actions.auditLaunch({}, { jira: { issueKey: 'grow-1' } });
  assert.equal(auditFromCtx.status, 'ok');
  assert.equal(auditFromCtx.issueKey, 'GROW-1');
  const auditFromExt = await actions.auditLaunch({}, { extension: { issue: { key: 'GROW-1' } } });
  assert.equal(auditFromExt.status, 'ok');
  assert.equal(auditFromExt.issueKey, 'GROW-1');
  const createFromCtx = await actions.createFixSubtasks({}, { jira: { issueKey: 'GROW-1' }, principal: { accountId: 'acc-1' } });
  assert.equal(createFromCtx.status, 'ok');
  assert.equal(createFromCtx.issueKey, 'GROW-1');
});

test('Confluence Policy Impact byline shows blast radius before and after a policy edit', async () => {
  world.pages.set('999', { id: '999', title: 'Notes', spaceId: '1', labels: new Set(), versions: ['{"type":"doc","content":[]}'] });
  const untracked = await vera.getPolicyImpact('999');
  assert.equal(untracked.tracked, false);
  assert.deepEqual(untracked.launches, []);

  await vera.loadSampleWorkspace({ issueKey: 'GROW-1' });
  world.kv.set('launch:index', ['GROW-1', 'SECRET-9']);
  world.kv.set('launch:clearance:SECRET-9', { issueKey: 'SECRET-9', verdict: 'CLEARED', policies: [{ pageId: adsPageId(), version: 1 }] });

  const before = await vera.getPolicyImpact(adsPageId());
  assert.equal(before.tracked, true);
  assert.equal(before.policy.version, 1);
  assert.equal(before.summary.total, 1, 'respects Jira browse permissions');
  assert.equal(before.summary.cleared, 1);
  assert.equal(before.summary.drifted, 0);
  assert.equal(before.launches[0].issueKey, 'GROW-1');
  assert.equal(before.launches[0].pinnedVersion, 1);

  world.editPage(adsPageId(), (adf) => setLimit(adf, 'FIN-02', '30'));
  await vera.processPolicyChange(adsPageId());

  const after = await vera.getPolicyImpact(adsPageId());
  assert.equal(after.policy.version, 2);
  assert.equal(after.summary.cleared, 0);
  assert.equal(after.summary.drifted, 1);
  assert.equal(after.launches[0].verdict, 'DRIFTED');
  assert.equal(after.launches[0].driftDiffs[0].summary, 'FIN-02: limit changed from 40 to 30 in Policy v2');
});
