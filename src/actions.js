/**
 * Rovo actions for the "Vera." agent.
 *
 * The deterministic engine always decides verdicts. These actions return the engine's
 * output plus exact Confluence links and versions, and Rovo only narrates them.
 * Each action receives `(payload, context)`: `payload` holds the action inputs and a
 * `context` object describing where Rovo is running (e.g. the Jira issue in view).
 */
import * as vera from './services/vera.js';
import { getIssue } from './services/jira.js';

const ISSUE_KEY = /^[A-Z][A-Z0-9_]+-\d+$/;

/** Uses the explicit input, or falls back to the Jira issue Rovo is opened on. */
function resolveIssueKey(payload, context) {
  const fromInput = payload && payload.issueKey ? String(payload.issueKey).trim().toUpperCase() : '';
  const fromPayloadCtx =
    (payload && payload.context && payload.context.jira && payload.context.jira.issueKey) ||
    (payload && payload.context && payload.context.extension && payload.context.extension.issue && payload.context.extension.issue.key) ||
    '';
  const fromArgCtx =
    (context && context.jira && context.jira.issueKey) ||
    (context && context.extension && context.extension.issue && context.extension.issue.key) ||
    '';
  const key = String(fromInput || fromPayloadCtx || fromArgCtx || '').trim().toUpperCase();
  if (!ISSUE_KEY.test(key)) throw new vera.VeraError('Tell me which Jira issue to check, for example GROW-142.');
  return key;
}

/** The account that invoked the action (Rovo passes it in the invocation context). */
function accountIdFrom(payload, context) {
  return (context && context.principal && context.principal.accountId) || (payload && payload.context && payload.context.accountId) || (context && context.accountId) || null;
}

/** Turns errors into a plain message Rovo can relay instead of a stack trace. */
const safe = (handler) => async (payload, context) => {
  try {
    return await handler(payload || {}, context || {});
  } catch (error) {
    if (!(error instanceof vera.VeraError)) console.error('Vera. action failed', error);
    return { status: 'error', message: error.message };
  }
};

const findingLine = (f) =>
  `${f.ruleId} [${f.severity}] ${f.status === 'FAIL' ? 'CONFLICT' : f.status}: ${f.message} Source: ${f.pageTitle} v${f.pageVersion} ${f.versionUrl}`;

/** GET: audit a launch read-only (nothing is saved) and return findings with citations. */
export const auditLaunch = safe(async (payload, context) => {
  const issueKey = resolveIssueKey(payload, context);
  await getIssue(issueKey); // asUser: fails if the requester cannot browse the issue
  const result = await vera.runAudit(issueKey, { persist: false });
  const open = result.findings.filter((f) => f.status !== 'PASS');
  return {
    status: 'ok',
    issueKey,
    verdict: result.verdict,
    launchConfidence: result.score,
    counts: result.counts,
    policies: result.policies.map((p) => `${p.title} v${p.version}: ${p.versionUrl}`),
    policyDrift: result.driftDiffs.map((d) => d.summary),
    findings: open.map(findingLine),
    note: 'Verdict computed by the Vera. rule engine from the Confluence tables. Read-only preview: open the issue panel to save it.'
  };
});

/** GET: list launches that are DRIFTED or BLOCKED (or another verdict) for portfolio questions. */
export const listDrifted = safe(async (payload) => {
  const wanted = String(payload.verdict || 'DRIFTED,BLOCKED')
    .toUpperCase()
    .split(/[,\s]+/)
    .filter((v) => ['CLEARED', 'BLOCKED', 'DRIFTED', 'NEEDS_DATA'].includes(v));
  const rows = await vera.listLaunches(wanted.length ? wanted : ['DRIFTED', 'BLOCKED']);
  return {
    status: 'ok',
    count: rows.length,
    launches: rows.map(({ issue, clearance }) => ({
      issueKey: issue.key,
      summary: issue.summary,
      verdict: clearance.verdict,
      launchConfidence: clearance.score,
      auditedAt: clearance.auditedAt,
      policyDrift: (clearance.driftDiffs || []).map((d) => d.summary),
      blockingRules: (clearance.findings || []).filter((f) => f.blocking).map((f) => `${f.ruleId}: ${f.message}`),
      policies: (clearance.policies || []).map((p) => `${p.title} v${p.version}: ${p.versionUrl}`)
    }))
  };
});

/** GET: explain one rule with its Confluence source, version and latest change. */
export const explainRule = safe(async (payload) => {
  const ruleId = String(payload.ruleId || '').trim();
  if (!ruleId) throw new vera.VeraError('Tell me the Rule ID to explain, for example FIN-02.');
  const found = await vera.findRule(ruleId);
  if (!found.rule) {
    return { status: 'not_found', message: `No rule ${ruleId.toUpperCase()} in the tracked Confluence policies.`, trackedPolicies: found.policies };
  }
  const { rule, policy, change } = found;
  return {
    status: 'ok',
    ruleId: rule.ruleId,
    field: rule.field,
    check: rule.check,
    limit: rule.limit,
    severity: rule.severity,
    owner: rule.owner,
    rationale: rule.rationale,
    rowSha256: rule.rowHash,
    source: `${policy.title} v${policy.version}`,
    sourceUrl: policy.versionUrl,
    latestChange: change ? change.summary : 'No change recorded since Vera. started tracking this page.'
  };
});

/** CREATE: create fix sub-tasks for open conflicts. Runs as the requesting user. */
export const createFixSubtasks = safe(async (payload, context) => {
  const accountId = accountIdFrom(payload, context);
  if (!accountId) throw new vera.VeraError('Creating tasks needs a signed-in user.');
  const issueKey = resolveIssueKey(payload, context);
  await getIssue(issueKey); // asUser permission check before any write
  const outcome = await vera.createFixTasks(issueKey);
  return { status: 'ok', issueKey, mode: outcome.mode, created: outcome.created, message: outcome.message || `Created ${outcome.created.length} fix item(s) as ${outcome.mode}.` };
});
