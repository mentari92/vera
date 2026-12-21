/**
 * Vera. orchestration layer.
 *
 * Glues the pure engine (compile, evaluate, drift) to Confluence, Jira and KVS. Every
 * entry point used by the UI resolvers, the Confluence trigger, the async consumer and
 * the Rovo actions lives here so all surfaces share exactly the same behavior.
 */
import { compilePolicyDocument, lintStatus } from '../engine/adf-parser.js';
import { evaluateLaunch, VERDICT, STATUS } from '../engine/rule-evaluator.js';
import { detectDrift, diffPolicyVersions, pinRules } from '../engine/drift-detector.js';
import { SAMPLE_PACKS, DEMO_FACTS, POLICY_LABEL, buildPackDocument } from '../engine/sample-packs.js';
import { extraFields, sanitizeFacts } from '../engine/fact-catalog.js';
import { buildFixDescription, buildChecklistComment, buildReceiptComment, fixSummary } from '../engine/jira-adf.js';
import * as store from './store.js';
import * as confluence from './confluence.js';
import * as jira from './jira.js';

/** Thrown for problems the user can fix; resolvers return the message to the UI as-is. */
export class VeraError extends Error {
  constructor(message) {
    super(message);
    this.name = 'VeraError';
  }
}

const now = () => new Date().toISOString();

/** Bumped when the compiler output format changes so cached pages are recompiled. */
const COMPILER_VERSION = 1;

/* ------------------------------------------------------------------ */
/* Policies                                                            */
/* ------------------------------------------------------------------ */

/**
 * Fetches one Confluence page, compiles its rule table and stores the result.
 * When the version changed since the last sync, the row-level diff between the two
 * versions is stored as `lastChange` so the Console and Rovo can explain it.
 */
export async function syncPolicyPage(pageId) {
  const page = await confluence.getPage(pageId);
  const previous = await store.getCompiled(pageId);
  if (previous && previous.version === page.version && previous.compilerVersion === COMPILER_VERSION) {
    return previous; // Unchanged since last sync: skip re-compiling and re-writing KVS.
  }
  const compiled = compilePolicyDocument(page.adf);
  const record = {
    pageId: page.id,
    title: page.title,
    url: page.url,
    versionUrl: page.versionUrl,
    version: page.version,
    spaceId: page.spaceId,
    updatedAt: page.updatedAt,
    syncedAt: now(),
    compilerVersion: COMPILER_VERSION,
    rules: compiled.rules,
    warnings: compiled.warnings,
    lint: lintStatus(compiled),
    lastChange: previous ? previous.lastChange || null : null
  };

  if (previous && previous.version < page.version) {
    // Prefer the cached N-1 rules. If the cache is older than N-1, fetch version N-1 itself.
    let baseline = previous;
    if (previous.version !== page.version - 1) {
      try {
        const older = await confluence.getPage(pageId, page.version - 1);
        baseline = { version: older.version, rules: compilePolicyDocument(older.adf).rules };
      } catch (error) {
        console.warn(`Could not fetch v${page.version - 1} of page ${pageId}, diffing against cached v${previous.version}.`, error.message);
      }
    }
    const diffs = diffPolicyVersions(baseline.rules, record.rules, { pageId: page.id, fromVersion: baseline.version, toVersion: page.version });
    if (diffs.length) record.lastChange = { fromVersion: baseline.version, toVersion: page.version, detectedAt: now(), diffs };
  }
  await store.setCompiled(page.id, record);
  return record;
}

/**
 * Loads every tracked policy. Tracked = KVS policy index plus a CQL label search (the
 * index covers freshly seeded pages that the search index has not caught up with yet).
 * If Confluence is unreachable the last compiled copy in KVS is used (Path B fallback).
 */
export async function loadPolicies() {
  const status = await confluence.checkConnection();
  let ids = await store.getPolicyIndex();

  if (status.connected) {
    try {
      const labeled = await confluence.searchLabeledPageIds(POLICY_LABEL);
      const missing = labeled.filter((id) => !ids.includes(id));
      if (missing.length) ids = await store.addToPolicyIndex(missing);
    } catch (error) {
      console.warn('CQL label search failed, using the KVS policy index only.', error.message);
    }
  }

  const policies = await Promise.all(
    ids.map(async (pageId) => {
      if (status.connected) {
        try {
          return { ...(await syncPolicyPage(pageId)), source: 'live' };
        } catch (error) {
          if (error.status === 404) {
            await store.removeFromPolicyIndex(pageId); // Page deleted or archived: stop tracking it.
            return null;
          }
          console.warn(`Policy page ${pageId} could not be refreshed, using cached copy.`, error.message);
        }
      }
      const cached = await store.getCompiled(pageId);
      return cached ? { ...cached, source: 'cache' } : null;
    })
  );

  return {
    confluence: status,
    policies: policies.filter(Boolean).sort((a, b) => a.title.localeCompare(b.title))
  };
}

/**
 * Flattens policies into one rule list, decorating each rule with its source page so
 * findings can cite "page title vN". A Rule ID used on two pages is only taken once.
 */
export function buildRuleSet(policies) {
  const seen = new Set();
  const rules = [];
  const duplicates = [];
  for (const policy of policies) {
    for (const rule of policy.rules || []) {
      if (seen.has(rule.ruleId)) {
        duplicates.push(`${rule.ruleId} (${policy.title})`);
        continue;
      }
      seen.add(rule.ruleId);
      rules.push({ ...rule, pageId: policy.pageId, pageTitle: policy.title, pageVersion: policy.version, pageUrl: policy.url, versionUrl: policy.versionUrl });
    }
  }
  return { rules, duplicates };
}

/** Short policy summary used by the UI and receipts. */
const policySummary = (p) => ({
  pageId: p.pageId,
  title: p.title,
  version: p.version,
  url: p.url,
  versionUrl: p.versionUrl,
  ruleCount: (p.rules || []).length,
  lint: p.lint,
  warnings: p.warnings || [],
  lastChange: p.lastChange || null,
  syncedAt: p.syncedAt,
  source: p.source
});

/** Policies that apply to a launch: the selected packs, or all tracked packs when none are selected. */
const applicablePolicies = (policies, facts) =>
  Array.isArray(facts.packs) && facts.packs.length ? policies.filter((p) => facts.packs.includes(p.pageId)) : policies;

/* ------------------------------------------------------------------ */
/* Audits and drift                                                    */
/* ------------------------------------------------------------------ */

/** Compact value written to the Jira issue entity property (searchable via JQL aliases). */
function propertyValue(clearance) {
  return {
    state: clearance.verdict,
    score: clearance.score,
    conflicts: clearance.counts ? clearance.counts.conflicts : 0,
    auditedAt: clearance.auditedAt,
    policyVersions: (clearance.policies || []).map((p) => `${p.pageId}@v${p.version}`).join(',')
  };
}

/** Saves a clearance, indexes the launch and mirrors the verdict to the Jira entity property. */
async function persistClearance(clearance, actor) {
  await store.setClearance(clearance.issueKey, clearance);
  await store.addToLaunchIndex(clearance.issueKey);
  try {
    await jira.setLaunchProperty(clearance.issueKey, propertyValue(clearance), actor);
  } catch (error) {
    // The KVS record is the source of truth; a failed property write only affects JQL search.
    console.error(`Could not update entity property on ${clearance.issueKey}`, error.message);
  }
}

/**
 * Runs the deterministic audit for one issue.
 * @param {string} issueKey
 * @param {object} options
 * @param {boolean} [options.persist=true] - false for read-only callers (Rovo GET actions)
 * @param {object} [options.loaded] - result of loadPolicies() when the caller already has it
 */
export async function runAudit(issueKey, { persist = true, loaded = null } = {}) {
  const facts = await store.getFacts(issueKey);
  const { policies, confluence: status } = loaded || (await loadPolicies());
  if (policies.length === 0) {
    throw new VeraError('No Confluence policy pages labeled "vera-policy" were found. Use Load Sample Workspace or label a policy page.');
  }
  const applicable = applicablePolicies(policies, facts);
  const { rules, duplicates } = buildRuleSet(applicable);
  const previous = await store.getClearance(issueKey);

  // Drift is measured against the rules pinned at the last CLEARED verdict.
  const driftDiffs = detectDrift(previous && previous.pinnedRules, rules, { pageIds: applicable.map((p) => p.pageId) });
  const evaluation = evaluateLaunch(rules, facts.values || {}, driftDiffs);
  const cleared = evaluation.verdict === VERDICT.CLEARED;
  const auditedAt = now();

  const clearance = {
    issueKey,
    verdict: evaluation.verdict,
    score: evaluation.score,
    counts: evaluation.counts,
    findings: evaluation.findings,
    auditedAt,
    policies: applicable.map(policySummary),
    pinnedRules: cleared ? pinRules(rules) : (previous && previous.pinnedRules) || null,
    clearedAt: cleared ? auditedAt : (previous && previous.clearedAt) || null,
    driftDiffs: cleared ? [] : driftDiffs,
    duplicates,
    fixTasks: (previous && previous.fixTasks) || {},
    receiptPostedAt: null, // A receipt describes one audit; a new audit needs a new receipt.
    source: applicable.some((p) => p.source === 'cache') ? 'cache' : 'live',
    confluence: status
  };
  if (persist) await persistClearance(clearance, 'user');
  return clearance;
}

/**
 * Flips a CLEARED launch to DRIFTED when any rule it was cleared against has changed.
 * Used by the async consumer (actor app) and on panel load (actor user), so the badge
 * updates even if the Confluence event arrives late. The findings are re-evaluated
 * against the new rules so the panel shows exactly which conflicts the change caused;
 * the pins stay on the old version until someone re-audits.
 * @param {object} clearance - stored clearance
 * @param {object[]} policies - compiled policies that apply to the launch (latest versions)
 * @param {object} facts - stored launch facts
 * @param {string} actor - 'user' or 'app' for the entity property write
 * @param {string[]} [scopePageIds] - only compare pins from these pages
 * @returns {object|null} the updated clearance, or null when nothing changed
 */
export async function applyDrift(clearance, policies, facts, actor, scopePageIds) {
  if (!clearance || clearance.verdict !== VERDICT.CLEARED || !clearance.pinnedRules) return null;
  const { rules } = buildRuleSet(policies);
  const diffs = detectDrift(clearance.pinnedRules, rules, { pageIds: scopePageIds || policies.map((p) => p.pageId) });
  if (diffs.length === 0) return null;
  const evaluation = evaluateLaunch(rules, (facts && facts.values) || {}, diffs);
  const updated = {
    ...clearance,
    verdict: VERDICT.DRIFTED,
    driftDiffs: diffs,
    driftDetectedAt: now(),
    score: evaluation.score,
    counts: evaluation.counts,
    findings: evaluation.findings,
    policies: policies.map(policySummary)
  };
  await persistClearance(updated, actor);
  return updated;
}

/**
 * Async consumer entry point: a policy page changed, so recompile it and re-check every
 * tracked launch that was cleared against it. Runs with up to 900s, outside the 25s UI limit.
 */
export async function processPolicyChange(pageId) {
  const record = await syncPolicyPage(pageId);
  const launches = await store.getLaunchIndex();
  const drifted = [];
  for (const issueKey of launches) {
    const clearance = await store.getClearance(issueKey);
    const pinnedToPage = clearance && clearance.pinnedRules && Object.values(clearance.pinnedRules).some((pin) => String(pin.pageId) === String(pageId));
    if (!pinnedToPage) continue;
    // Latest version of the changed page plus the cached compiled copy of the launch's other packs.
    const policies = (
      await Promise.all((clearance.policies || []).map((p) => (String(p.pageId) === String(pageId) ? record : store.getCompiled(p.pageId))))
    ).filter(Boolean);
    const facts = await store.getFacts(issueKey);
    const updated = await applyDrift(clearance, policies, facts, 'app', [String(pageId)]);
    if (updated) drifted.push(issueKey);
  }
  return { pageId, version: record.version, lint: record.lint, drifted };
}

/* ------------------------------------------------------------------ */
/* Surface state                                                       */
/* ------------------------------------------------------------------ */

/** Everything the issue panel and the issue context badge need, in one call. */
export async function getIssueState(issueKey) {
  const loaded = await loadPolicies();
  const facts = await store.getFacts(issueKey);
  let clearance = await store.getClearance(issueKey);
  if (clearance && loaded.policies.length) {
    const applicable = applicablePolicies(loaded.policies, facts);
    clearance = (await applyDrift(clearance, applicable, facts, 'user')) || clearance;
  }
  const { rules } = buildRuleSet(loaded.policies);
  return {
    issueKey,
    confluence: loaded.confluence,
    policies: loaded.policies.map(policySummary),
    facts,
    extraFields: extraFields(rules),
    clearance: clearance || null
  };
}

/** Saves launch facts from the editor (only fields known to the catalog or the policies) and re-audits. */
export async function saveFactsAndAudit(issueKey, values, packs) {
  const loaded = await loadPolicies();
  const { rules } = buildRuleSet(loaded.policies);
  const validPacks = Array.isArray(packs) ? packs.map(String).filter((id) => loaded.policies.some((p) => p.pageId === id)) : null;
  await store.setFacts(issueKey, {
    values: sanitizeFacts(values, rules.map((r) => r.field)),
    packs: validPacks && validPacks.length ? validPacks : null,
    updatedAt: now()
  });
  return runAudit(issueKey, { loaded });
}

/** Global page data: setup health, tracked launches the user can see and policy health. */
export async function getConsoleState() {
  const loaded = await loadPolicies();
  const keys = await store.getLaunchIndex();
  const visible = await jira.bulkFetchIssues(keys); // asUser: hides issues the viewer cannot browse
  const launches = [];
  for (const issue of visible) {
    const clearance = await store.getClearance(issue.key);
    if (!clearance) continue;
    launches.push({
      issueKey: issue.key,
      summary: issue.summary,
      verdict: clearance.verdict,
      score: clearance.score,
      conflicts: clearance.counts ? clearance.counts.conflicts : 0,
      policyVersions: (clearance.policies || []).map((p) => `${p.title.replace(/^Vera\. Policy: /, '')} v${p.version}`),
      auditedAt: clearance.auditedAt,
      driftDiffs: clearance.driftDiffs || []
    });
  }
  let spaces = [];
  if (loaded.confluence.connected) {
    try {
      spaces = await confluence.listSpaces();
    } catch (error) {
      console.warn('Could not list Confluence spaces', error.message);
    }
  }
  return {
    confluence: loaded.confluence,
    policies: loaded.policies.map(policySummary),
    launches: launches.sort((a, b) => String(b.auditedAt).localeCompare(String(a.auditedAt))),
    spaces,
    // Absolute site URL so the Console can link to issues from any rendering context.
    siteUrl: (await confluence.getWikiBase()).replace(/\/wiki$/, '')
  };
}

/* ------------------------------------------------------------------ */
/* One-click actions                                                   */
/* ------------------------------------------------------------------ */

/**
 * Creates (or reuses) the 3 sample policy pages in a Confluence space, labels them, and
 * optionally seeds demo facts on an issue and audits it.
 * @param {object} options
 * @param {string} [options.spaceId] - target space; defaults to the first available space
 * @param {string} [options.issueKey] - issue that receives the demo facts
 * @param {boolean} [options.resetContent] - overwrite existing sample pages with the original values
 */
export async function loadSampleWorkspace({ spaceId, issueKey, resetContent = false } = {}) {
  const status = await confluence.checkConnection();
  if (!status.connected) throw new VeraError(status.reason);
  const spaces = await confluence.listSpaces();
  const space = spaceId ? spaces.find((s) => s.id === String(spaceId)) : spaces[0];
  if (!space) throw new VeraError('No Confluence space is available. Create a space in Confluence first, then try again.');

  const pages = await Promise.all(
    SAMPLE_PACKS.map(async (pack) => {
      const adf = buildPackDocument(pack);
      const existing = await confluence.findPageByTitle(space.id, pack.title);
      let pageId;
      let action;
      if (!existing) {
        pageId = String((await confluence.createPage(space.id, pack.title, adf)).id);
        action = 'created';
      } else if (resetContent) {
        // Only write a new version when the rules actually differ, so a reset never creates noise versions.
        const current = await confluence.getPage(existing.id);
        const hashes = (rules) => rules.map((r) => r.rowHash).join(',');
        pageId = existing.id;
        if (hashes(compilePolicyDocument(current.adf).rules) === hashes(compilePolicyDocument(adf).rules)) {
          action = 'unchanged';
        } else {
          await confluence.updatePage(existing.id, pack.title, adf, current.version, 'Reset to Vera. sample values');
          action = 'reset';
        }
      } else {
        pageId = existing.id;
        action = 'reused';
      }
      await confluence.addLabel(pageId, POLICY_LABEL);
      return { pageId, title: pack.title, action };
    })
  );
  await store.addToPolicyIndex(pages.map((p) => p.pageId));

  let clearance = null;
  if (issueKey) {
    await store.setFacts(issueKey, { values: { ...DEMO_FACTS }, packs: null, updatedAt: now() });
    clearance = await runAudit(issueKey);
  }
  return { space: { id: space.id, name: space.name, key: space.key }, pages, clearance };
}

/** Open conflicts that do not have a fix ticket yet. */
const openConflicts = (clearance) => (clearance.findings || []).filter((f) => f.status === STATUS.FAIL && !(clearance.fixTasks || {})[f.ruleId]);

/**
 * Creates one fix ticket per open conflict.
 * Strategy: Sub-task (via createmeta) -> linked Task -> single checklist comment.
 */
export async function createFixTasks(issueKey) {
  const clearance = await store.getClearance(issueKey);
  if (!clearance) throw new VeraError('Run an audit first. There are no findings to turn into tasks yet.');
  const findings = openConflicts(clearance);
  if (findings.length === 0) return { mode: 'none', created: [], message: 'Every open conflict already has a fix task, or there are no conflicts.' };

  const issue = await jira.getIssue(issueKey);
  let types = [];
  try {
    types = await jira.getCreatableIssueTypes(issue.projectKey);
  } catch (error) {
    console.warn('createmeta lookup failed, falling back to a checklist comment.', error.message);
  }

  const attempt = async (mode, makeFields, after) => {
    const created = [];
    for (const finding of findings) {
      const result = await jira.createIssue(makeFields(finding));
      if (after) await after(result.key);
      created.push({ ruleId: finding.ruleId, key: result.key });
    }
    return { mode, created };
  };
  const baseFields = (finding, typeId) => ({
    project: { id: issue.projectId },
    issuetype: { id: typeId },
    summary: fixSummary(finding),
    description: buildFixDescription(finding, issueKey),
    labels: ['vera-fix']
  });

  let outcome = null;
  const subtaskType = !issue.isSubtask && types.find((t) => t.subtask);
  if (subtaskType) {
    try {
      const blockers = await jira.getBlockingRequiredFields(issue.projectKey, subtaskType.id);
      if (blockers.length === 0) {
        outcome = await attempt('subtask', (f) => ({ ...baseFields(f, subtaskType.id), parent: { key: issueKey } }));
      } else {
        console.warn(`Sub-task needs fields Vera. cannot fill: ${blockers.join(', ')}`);
      }
    } catch (error) {
      console.warn('Sub-task creation failed, trying linked Tasks.', error.message);
    }
  }
  const taskType = types.find((t) => !t.subtask && /^task$/i.test(t.name)) || types.find((t) => !t.subtask && t.hierarchyLevel === 0);
  if (!outcome && taskType) {
    try {
      const blockers = await jira.getBlockingRequiredFields(issue.projectKey, taskType.id);
      if (blockers.length === 0) {
        outcome = await attempt('task', (f) => baseFields(f, taskType.id), (key) => jira.linkIssues(issueKey, key));
      }
    } catch (error) {
      console.warn('Linked Task creation failed, posting a checklist comment.', error.message);
    }
  }
  if (!outcome) {
    await jira.addComment(issueKey, buildChecklistComment(findings));
    outcome = { mode: 'checklist', created: findings.map((f) => ({ ruleId: f.ruleId, key: null })) };
  }

  // Remember what was created so the button never duplicates tickets.
  const fixTasks = { ...(clearance.fixTasks || {}) };
  for (const item of outcome.created) fixTasks[item.ruleId] = item.key || 'checklist';
  await store.setClearance(issueKey, { ...clearance, fixTasks });
  return outcome;
}

/** Posts the timestamped ADF audit receipt comment on the issue. */
export async function postReceipt(issueKey, accountId) {
  const clearance = await store.getClearance(issueKey);
  if (!clearance) throw new VeraError('Run an audit first. There is nothing to put on the receipt yet.');
  const comment = await jira.addComment(issueKey, buildReceiptComment(clearance, { auditedBy: accountId }));
  const receiptPostedAt = now();
  await store.setClearance(issueKey, { ...clearance, receiptPostedAt });
  return { commentId: comment.id, receiptPostedAt };
}

/* ------------------------------------------------------------------ */
/* Rovo helpers                                                        */
/* ------------------------------------------------------------------ */

/** Launches visible to the current user, optionally filtered by verdict. */
export async function listLaunches(verdicts) {
  const keys = await store.getLaunchIndex();
  const visible = await jira.bulkFetchIssues(keys);
  const rows = [];
  for (const issue of visible) {
    const clearance = await store.getClearance(issue.key);
    if (!clearance || (verdicts && !verdicts.includes(clearance.verdict))) continue;
    rows.push({ issue, clearance });
  }
  return rows;
}

/** Finds a rule by ID across all tracked policies, with its source page and latest change. */
export async function findRule(ruleId) {
  const { policies } = await loadPolicies();
  const wanted = String(ruleId || '').trim().toUpperCase();
  for (const policy of policies) {
    const rule = (policy.rules || []).find((r) => r.ruleId === wanted);
    if (rule) {
      const change = policy.lastChange && policy.lastChange.diffs.find((d) => d.ruleId === wanted);
      return { rule, policy: policySummary(policy), change: change ? { ...change, fromVersion: policy.lastChange.fromVersion, toVersion: policy.lastChange.toVersion } : null };
    }
  }
  return { rule: null, policies: policies.map((p) => p.title) };
}

/* ------------------------------------------------------------------ */
/* Confluence Policy Impact byline                                     */
/* ------------------------------------------------------------------ */

/**
 * Blast-radius view for a Confluence page: shows whether the page is a tracked
 * vera-policy table, its compiled rule count and lint health, and every Jira launch
 * the viewer can browse that depends on or is pinned to this page.
 */
export async function getPolicyImpact(pageId) {
  const id = String(pageId || '').trim();
  if (!id) throw new VeraError('This view only works on a Confluence page.');

  const index = await store.getPolicyIndex();
  let tracked = index.includes(id);
  if (!tracked) {
    try {
      tracked = await confluence.pageHasLabel(id, POLICY_LABEL);
      if (tracked) await store.addToPolicyIndex([id]);
    } catch (error) {
      console.warn(`Could not check labels on Confluence page ${id}`, error.message);
    }
  }
  if (!tracked) {
    return { tracked: false, pageId: id, label: POLICY_LABEL, launches: [] };
  }

  let record;
  try {
    record = { ...(await syncPolicyPage(id)), source: 'live' };
  } catch (error) {
    const cached = await store.getCompiled(id);
    if (!cached) throw new VeraError(`Could not read this policy page: ${error.message}`);
    record = { ...cached, source: 'cache' };
  }

  const keys = await store.getLaunchIndex();
  const visible = await jira.bulkFetchIssues(keys);
  const launches = [];
  const summary = { total: 0, cleared: 0, drifted: 0, blocked: 0, needsData: 0 };

  for (const issue of visible) {
    const clearance = await store.getClearance(issue.key);
    if (!clearance) continue;
    const pinnedForPage = Object.values(clearance.pinnedRules || {}).filter((pin) => String(pin.pageId) === id);
    const listedPolicy = (clearance.policies || []).find((p) => String(p.pageId) === id);
    if (pinnedForPage.length === 0 && !listedPolicy) continue;

    const pinnedVersion = pinnedForPage.length ? pinnedForPage[0].pageVersion : listedPolicy ? listedPolicy.version : null;
    const pageDrifts = (clearance.driftDiffs || []).filter((d) => !d.pageId || String(d.pageId) === id);
    launches.push({
      issueKey: issue.key,
      summary: issue.summary,
      verdict: clearance.verdict,
      score: clearance.score,
      conflicts: clearance.counts ? clearance.counts.conflicts : 0,
      pinnedVersion,
      pinnedRuleCount: pinnedForPage.length,
      driftDiffs: pageDrifts,
      auditedAt: clearance.auditedAt
    });
    summary.total += 1;
    if (clearance.verdict === VERDICT.CLEARED) summary.cleared += 1;
    else if (clearance.verdict === VERDICT.DRIFTED) summary.drifted += 1;
    else if (clearance.verdict === VERDICT.BLOCKED) summary.blocked += 1;
    else if (clearance.verdict === VERDICT.NEEDS_DATA) summary.needsData += 1;
  }

  return {
    tracked: true,
    pageId: id,
    policy: policySummary(record),
    summary,
    launches: launches.sort((a, b) => String(b.auditedAt).localeCompare(String(a.auditedAt))),
    siteUrl: (await confluence.getWikiBase()).replace(/\/wiki$/, '')
  };
}
