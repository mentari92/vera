/**
 * Deterministic rule evaluator.
 *
 * Takes compiled Confluence rules plus the launch facts saved on a Jira issue and
 * returns one finding per rule and an overall verdict. There is no randomness, no
 * network and no AI here: the same rules and facts always produce the same verdict.
 *
 * Honesty rule: a blank fact is NEVER a pass. It produces NOT_ASSESSED, which keeps
 * the launch at NEEDS_DATA until someone supplies the value.
 */
import { parseLimitNumber } from './adf-parser.js';

export const STATUS = Object.freeze({ PASS: 'PASS', FAIL: 'FAIL', NOT_ASSESSED: 'NOT_ASSESSED' });

export const VERDICT = Object.freeze({
  CLEARED: 'CLEARED',
  BLOCKED: 'BLOCKED',
  DRIFTED: 'DRIFTED',
  NEEDS_DATA: 'NEEDS_DATA'
});

/** Score weights per severity. Low severity conflicts are advisory and never block. */
export const SEVERITY_WEIGHT = Object.freeze({ Blocker: 5, High: 3, Medium: 2, Low: 1 });

const AFFIRMATIVE = ['yes', 'y', 'true', '1', 'done', 'pass', 'passed', 'approved'];
const NEGATIVE = ['no', 'n', 'false', '0', 'none', 'missing', 'fail', 'failed'];

/** True when a fact has no usable value (undefined, null, empty or whitespace). */
export function isBlank(value) {
  return value === undefined || value === null || String(value).trim() === '';
}

/** Maps yes/no style answers onto "yes" / "no" so "True", "Y" and "yes" compare equal. */
export function normalizeAnswer(value) {
  const text = String(value == null ? '' : value).trim().toLowerCase();
  if (AFFIRMATIVE.includes(text)) return 'yes';
  if (NEGATIVE.includes(text)) return 'no';
  return text.replace(/\s+/g, ' ');
}

/** Splits a terms limit ("guaranteed; clinically proven, risk-free") into clean terms. */
export function parseTerms(limit) {
  return String(limit || '')
    .split(/[;,\n|]/)
    .map((term) => term.trim().replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim())
    .filter(Boolean);
}

/** Escapes a literal string for use inside a RegExp. */
function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Case-insensitive whole-term search. "guaranteed" matches "Guaranteed results" but
 * "pro" does not match "proven". Terms that start or end with symbols ("#1") still work
 * because the boundary only rejects adjacent letters and digits.
 */
export function containsTerm(text, term) {
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(term)}(?![\\p{L}\\p{N}])`, 'iu');
  return pattern.test(String(text || ''));
}

/** Accepts only absolute http(s) URLs with a dotted host name. */
export function isValidUrl(value) {
  try {
    const url = new URL(String(value).trim());
    return (url.protocol === 'https:' || url.protocol === 'http:') && url.hostname.includes('.');
  } catch (error) {
    return false;
  }
}

/** Formats a value for evidence text without ever printing "undefined". */
function show(value) {
  return isBlank(value) ? 'blank' : String(value).trim();
}

/**
 * Evaluates one rule against the facts.
 * @returns {{status: string, actual: string, expected: string, message: string}}
 */
function check(rule, rawValue) {
  const value = isBlank(rawValue) ? '' : String(rawValue).trim();
  const notAssessed = (expected) => ({
    status: STATUS.NOT_ASSESSED,
    actual: 'blank',
    expected,
    message: `Not assessed: launch fact "${rule.field}" is blank.`
  });

  switch (rule.check) {
    case 'max':
    case 'min': {
      const limit = parseLimitNumber(rule.limit);
      const expected = `${rule.check} ${rule.limit}`;
      if (!value) return notAssessed(expected);
      const actual = parseLimitNumber(value);
      if (!Number.isFinite(actual)) {
        return { status: STATUS.FAIL, actual: value, expected, message: `Ticket value "${value}" is not a number. Policy limit: ${expected}.` };
      }
      const ok = rule.check === 'max' ? actual <= limit : actual >= limit;
      return {
        status: ok ? STATUS.PASS : STATUS.FAIL,
        actual: value,
        expected,
        message: `Ticket: ${value} vs Policy limit: ${expected}.`
      };
    }
    case 'max_length': {
      const limit = parseLimitNumber(rule.limit);
      const expected = `max ${limit} characters`;
      if (!value) return notAssessed(expected);
      const length = [...value].length; // Counts emoji and accented letters as one character.
      return {
        status: length <= limit ? STATUS.PASS : STATUS.FAIL,
        actual: `${length} characters`,
        expected,
        message: `Ticket: ${length} characters vs Policy limit: ${limit}.`
      };
    }
    case 'required': {
      const expected = 'value provided';
      if (!value) return notAssessed(expected);
      const ok = normalizeAnswer(value) !== 'no';
      return {
        status: ok ? STATUS.PASS : STATUS.FAIL,
        actual: value,
        expected,
        message: ok ? `Provided: ${value}.` : `Ticket answers "${value}" but the policy requires this item.`
      };
    }
    case 'equals': {
      const expected = rule.limit;
      if (!value) return notAssessed(expected);
      const ok = normalizeAnswer(value) === normalizeAnswer(rule.limit);
      return {
        status: ok ? STATUS.PASS : STATUS.FAIL,
        actual: value,
        expected,
        message: `Ticket: ${value} vs Policy expects: ${rule.limit}.`
      };
    }
    case 'url_required': {
      const expected = 'valid https URL';
      if (!value) return notAssessed(expected);
      const ok = isValidUrl(value);
      return {
        status: ok ? STATUS.PASS : STATUS.FAIL,
        actual: value,
        expected,
        message: ok ? `Link provided: ${value}.` : `"${value}" is not a valid http(s) URL.`
      };
    }
    case 'forbid_terms': {
      const terms = parseTerms(rule.limit);
      const expected = `none of: ${terms.join(', ')}`;
      if (!value) return notAssessed(expected);
      const hits = terms.filter((term) => containsTerm(value, term));
      return {
        status: hits.length === 0 ? STATUS.PASS : STATUS.FAIL,
        actual: hits.length ? `contains: ${hits.join(', ')}` : 'no prohibited terms',
        expected,
        message: hits.length
          ? `Ticket copy contains prohibited term(s): ${hits.join(', ')}.`
          : 'No prohibited terms found.'
      };
    }
    case 'require_terms': {
      const terms = parseTerms(rule.limit);
      const expected = `all of: ${terms.join(', ')}`;
      if (!value) return notAssessed(expected);
      const missing = terms.filter((term) => !containsTerm(value, term));
      return {
        status: missing.length === 0 ? STATUS.PASS : STATUS.FAIL,
        actual: missing.length ? `missing: ${missing.join(', ')}` : 'all required terms present',
        expected,
        message: missing.length
          ? `Ticket copy is missing required term(s): ${missing.join(', ')}.`
          : 'All required terms present.'
      };
    }
    default:
      return {
        status: STATUS.NOT_ASSESSED,
        actual: show(rawValue),
        expected: rule.limit,
        message: `Not assessed: check "${rule.check}" is not supported.`
      };
  }
}

/**
 * Evaluates a single rule and returns a finding that keeps the rule's source metadata
 * (page id, version, URL, row hash) so every finding can cite its Confluence clause.
 */
export function evaluateRule(rule, facts = {}) {
  const result = check(rule, facts[rule.field]);
  return {
    ...rule,
    status: result.status,
    actual: result.actual,
    expected: result.expected,
    message: result.message,
    blocking: result.status === STATUS.FAIL && rule.severity !== 'Low'
  };
}

/**
 * Picks the overall verdict.
 * - BLOCKED: at least one blocking conflict.
 * - DRIFTED: a blocking conflict comes from a rule that changed since the launch was cleared.
 * - NEEDS_DATA: no blocking conflicts, but some rules could not be assessed (or no rules exist).
 * - CLEARED: every rule was assessed and nothing blocks.
 */
export function computeVerdict(findings, driftDiffs = []) {
  const driftedIds = new Set(driftDiffs.map((diff) => diff.ruleId));
  const blocking = findings.filter((f) => f.blocking);
  if (blocking.length > 0) {
    return blocking.some((f) => driftedIds.has(f.ruleId)) ? VERDICT.DRIFTED : VERDICT.BLOCKED;
  }
  if (findings.length === 0 || findings.some((f) => f.status === STATUS.NOT_ASSESSED)) return VERDICT.NEEDS_DATA;
  return VERDICT.CLEARED;
}

/** Launch Confidence Score: severity-weighted share of rules that passed (NOT_ASSESSED earns nothing). */
export function computeScore(findings) {
  let total = 0;
  let passed = 0;
  for (const f of findings) {
    const weight = SEVERITY_WEIGHT[f.severity] || SEVERITY_WEIGHT.Medium;
    total += weight;
    if (f.status === STATUS.PASS) passed += weight;
  }
  return total === 0 ? 0 : Math.round((100 * passed) / total);
}

/** Sort order for findings: blocking conflicts first, then advisory, then not assessed, then passes. */
function rank(f) {
  const statusRank = f.blocking ? 0 : f.status === STATUS.FAIL ? 1 : f.status === STATUS.NOT_ASSESSED ? 2 : 3;
  return statusRank * 10 + Object.keys(SEVERITY_WEIGHT).indexOf(f.severity);
}

/**
 * Evaluates every rule for a launch.
 * @param {object[]} rules - compiled rules (each may carry pageId/pageVersion/pageUrl metadata)
 * @param {object} facts - launch facts keyed by rule Field
 * @param {object[]} driftDiffs - output of detectDrift() for this launch
 */
export function evaluateLaunch(rules, facts = {}, driftDiffs = []) {
  const findings = rules.map((rule) => evaluateRule(rule, facts)).sort((a, b) => rank(a) - rank(b));
  const counts = {
    total: findings.length,
    passed: findings.filter((f) => f.status === STATUS.PASS).length,
    conflicts: findings.filter((f) => f.status === STATUS.FAIL).length,
    blocking: findings.filter((f) => f.blocking).length,
    notAssessed: findings.filter((f) => f.status === STATUS.NOT_ASSESSED).length
  };
  return {
    verdict: computeVerdict(findings, driftDiffs),
    score: computeScore(findings),
    findings,
    counts
  };
}
