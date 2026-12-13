/**
 * Policy Drift detection.
 *
 * When a launch is CLEARED, Vera. pins every rule it was judged against:
 *   pinnedRules[ruleId] = { pageId, pageVersion, rowHash, field, check, limit, severity }
 * Later, the latest compiled rules are compared against those pins. Any rule whose
 * row hash changed, disappeared, or any new rule on a pinned page is reported as a diff
 * such as "FIN-02: limit changed from 40 to 30 in Policy v2".
 *
 * Pure functions only, so the same code runs in resolvers, the async consumer and tests.
 */

/** Properties compared field by field when a rule row changes. */
const TRACKED_PROPS = ['field', 'check', 'limit', 'severity'];

/** Builds the pin map stored with a clearance from the rules the launch was evaluated against. */
export function pinRules(rules) {
  const pins = {};
  for (const rule of rules) {
    pins[rule.ruleId] = {
      pageId: rule.pageId,
      pageTitle: rule.pageTitle,
      pageVersion: rule.pageVersion,
      rowHash: rule.rowHash,
      field: rule.field,
      check: rule.check,
      limit: rule.limit,
      severity: rule.severity
    };
  }
  return pins;
}

/** Human readable one-liner for a diff (no em-dashes, per the Vera. copy rules). */
export function describeDiff(diff) {
  const where = diff.toVersion ? ` in Policy v${diff.toVersion}` : '';
  if (diff.type === 'removed') return `${diff.ruleId}: rule removed from the policy${where}`;
  if (diff.type === 'added') return `${diff.ruleId}: new rule added${where} (${diff.field} ${diff.check} ${diff.limit || ''})`.replace(/ \)/, ')');
  const parts = diff.changes.map((c) => `${c.prop} changed from ${c.from || 'blank'} to ${c.to || 'blank'}`);
  return `${diff.ruleId}: ${parts.join('; ')}${where}`;
}

/** Field-by-field comparison between an old and a new version of the same rule. */
function compareRule(before, after) {
  return TRACKED_PROPS.filter((prop) => String(before[prop] ?? '') !== String(after[prop] ?? '')).map((prop) => ({
    prop,
    from: before[prop] ?? '',
    to: after[prop] ?? ''
  }));
}

/**
 * Compares a clearance's pinned rules with the latest compiled rules.
 *
 * @param {object} pinnedRules - map ruleId -> pin (see pinRules)
 * @param {object[]} currentRules - latest rules, each with pageId and pageVersion
 * @param {object} [options]
 * @param {string[]} [options.pageIds] - only compare pins from these pages (used by the
 *        async consumer, which only knows about the page that just changed)
 * @returns {object[]} diffs sorted by ruleId
 */
export function detectDrift(pinnedRules, currentRules, options = {}) {
  if (!pinnedRules) return [];
  const scope = options.pageIds ? new Set(options.pageIds.map(String)) : null;
  const inScope = (pageId) => !scope || scope.has(String(pageId));
  const current = new Map(currentRules.filter((r) => inScope(r.pageId)).map((r) => [r.ruleId, r]));
  const pinnedPages = new Set(Object.values(pinnedRules).map((pin) => String(pin.pageId)));
  const diffs = [];

  for (const [ruleId, pin] of Object.entries(pinnedRules)) {
    if (!inScope(pin.pageId)) continue;
    const now = current.get(ruleId);
    if (!now) {
      // Only call it "removed" when we actually have fresh rules for the pin's page.
      const pageSeen = currentRules.some((r) => String(r.pageId) === String(pin.pageId));
      if (pageSeen) {
        diffs.push({ ruleId, type: 'removed', pageId: pin.pageId, pageTitle: pin.pageTitle, fromVersion: pin.pageVersion, toVersion: latestVersion(currentRules, pin.pageId), changes: [] });
      }
      continue;
    }
    if (now.rowHash === pin.rowHash) continue;
    diffs.push({
      ruleId,
      type: 'changed',
      pageId: now.pageId,
      pageTitle: now.pageTitle,
      pageUrl: now.pageUrl,
      fromVersion: pin.pageVersion,
      toVersion: now.pageVersion,
      changes: compareRule(pin, now)
    });
  }

  for (const rule of current.values()) {
    if (pinnedRules[rule.ruleId] || !pinnedPages.has(String(rule.pageId))) continue;
    diffs.push({
      ruleId: rule.ruleId,
      type: 'added',
      pageId: rule.pageId,
      pageTitle: rule.pageTitle,
      pageUrl: rule.pageUrl,
      fromVersion: null,
      toVersion: rule.pageVersion,
      field: rule.field,
      check: rule.check,
      limit: rule.limit,
      changes: []
    });
  }

  return diffs
    .map((diff) => ({ ...diff, summary: describeDiff(diff) }))
    .sort((a, b) => a.ruleId.localeCompare(b.ruleId));
}

/** Highest version seen for a page among the current rules. */
function latestVersion(rules, pageId) {
  return rules.filter((r) => String(r.pageId) === String(pageId)).reduce((max, r) => Math.max(max, r.pageVersion || 0), 0) || null;
}

/**
 * Row-level diff between two compiled versions of the same policy page (N-1 vs N).
 * Used to show "what changed in this policy" in the Console and Rovo answers.
 */
export function diffPolicyVersions(previousRules, nextRules, meta = {}) {
  const pins = pinRules(previousRules.map((r) => ({ ...r, pageId: meta.pageId, pageVersion: meta.fromVersion })));
  const next = nextRules.map((r) => ({ ...r, pageId: meta.pageId, pageVersion: meta.toVersion }));
  // Every pin belongs to this page, so "added" rules are reported even when the page was empty before.
  const diffs = detectDrift(pins, next, { pageIds: [meta.pageId] });
  if (previousRules.length === 0) {
    return next.map((rule) => ({ ruleId: rule.ruleId, type: 'added', pageId: meta.pageId, fromVersion: meta.fromVersion, toVersion: meta.toVersion, field: rule.field, check: rule.check, limit: rule.limit, changes: [] }))
      .map((diff) => ({ ...diff, summary: describeDiff(diff) }));
  }
  return diffs;
}
