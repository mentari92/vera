/**
 * ADF policy table compiler.
 *
 * Confluence stores page bodies as Atlassian Document Format (ADF): a JSON tree of
 * nodes such as `doc`, `table`, `tableRow`, `tableCell`, `paragraph` and `text`.
 * This module walks that tree, finds every table whose header row looks like a Vera.
 * rule table (`Rule ID | Field | Check | Limit | Severity | Owner | Rationale`) and turns
 * each data row into a normalized rule object.
 *
 * Everything here is pure (no network, no storage) so it can be unit tested with
 * `node --test` and reused by resolvers, triggers, queue consumers and Rovo actions.
 */
import { createHash } from 'node:crypto';

/** The 8 operators the deterministic rule engine understands. */
export const SUPPORTED_CHECKS = Object.freeze([
  'max',
  'min',
  'required',
  'forbid_terms',
  'require_terms',
  'max_length',
  'equals',
  'url_required'
]);

/** Checks whose Limit cell must hold a number. */
export const NUMERIC_CHECKS = Object.freeze(['max', 'min', 'max_length']);

/** Checks whose Limit cell must hold at least one value. */
export const LIMIT_REQUIRED_CHECKS = Object.freeze(['forbid_terms', 'require_terms', 'equals']);

/** Allowed severities, highest first. Unknown values fall back to Medium with a lint warning. */
export const SEVERITIES = Object.freeze(['Blocker', 'High', 'Medium', 'Low']);

/**
 * Header cell text (lower-cased, punctuation stripped) mapped to the rule property it fills.
 * Policy owners can reorder columns or use the short aliases below.
 */
const HEADER_ALIASES = {
  'rule id': 'ruleId',
  ruleid: 'ruleId',
  rule: 'ruleId',
  id: 'ruleId',
  field: 'field',
  fact: 'field',
  check: 'check',
  operator: 'check',
  limit: 'limit',
  value: 'limit',
  severity: 'severity',
  owner: 'owner',
  rationale: 'rationale',
  reason: 'rationale'
};

/** Columns that must exist for a table to count as a rule table. */
const REQUIRED_COLUMNS = ['ruleId', 'field', 'check'];

/**
 * Normalizes a Check cell such as "Max Length", "max-length" or "URL required"
 * into the canonical operator name (`max_length`, `url_required`).
 */
export function normalizeCheck(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
}

/** Normalizes a Field cell ("Discount %" -> "discount"). Fact keys are snake_case. */
export function normalizeField(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/%/g, ' pct')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/** Returns the canonical severity name, or null when the text is not a known severity. */
export function normalizeSeverity(value) {
  const text = String(value || '').trim().toLowerCase();
  if (text === 'critical') return 'Blocker';
  return SEVERITIES.find((s) => s.toLowerCase() === text) || null;
}

/** Collapses whitespace so cosmetic edits (double spaces, line breaks) never look like rule changes. */
function cleanText(value) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
}

/**
 * Extracts readable text from any ADF node.
 * - `text` nodes contribute their text.
 * - `inlineCard` / smart links contribute their URL.
 * - `mention`, `status`, `emoji` and `date` nodes contribute their visible label.
 * - Block nodes (paragraphs, list items) are separated by a space.
 */
export function nodeText(node) {
  if (!node || typeof node !== 'object') return '';
  switch (node.type) {
    case 'text':
      return node.text || '';
    case 'hardBreak':
      return ' ';
    case 'inlineCard':
    case 'blockCard':
      return (node.attrs && node.attrs.url) || '';
    case 'mention':
      return (node.attrs && node.attrs.text) || '';
    case 'status':
      return (node.attrs && node.attrs.text) || '';
    case 'emoji':
      return (node.attrs && (node.attrs.text || node.attrs.shortName)) || '';
    case 'date':
      return node.attrs && node.attrs.timestamp
        ? new Date(Number(node.attrs.timestamp)).toISOString().slice(0, 10)
        : '';
    default:
      break;
  }
  if (!Array.isArray(node.content)) return '';
  const isBlock = (child) => ['paragraph', 'heading', 'listItem', 'bulletList', 'orderedList'].includes(child.type);
  return node.content
    .map((child) => nodeText(child) + (isBlock(child) ? ' ' : ''))
    .join('');
}

/** Depth-first search for every `table` node (tables can sit inside layouts, expands or panels). */
export function findTables(node, found = []) {
  if (!node || typeof node !== 'object') return found;
  if (node.type === 'table') {
    found.push(node);
    return found; // Nested tables inside tables are not supported by Confluence.
  }
  if (Array.isArray(node.content)) node.content.forEach((child) => findTables(child, found));
  return found;
}

/** Converts an ADF table into a matrix of cleaned cell strings. */
export function tableToMatrix(table) {
  return (table.content || [])
    .filter((row) => row && row.type === 'tableRow')
    .map((row) => (row.content || []).map((cell) => cleanText(nodeText(cell))));
}

/** Maps header cells to rule properties, returning null when the row is not a rule table header. */
function mapHeader(cells) {
  const mapping = {};
  cells.forEach((cell, index) => {
    const key = HEADER_ALIASES[cell.toLowerCase().replace(/[^a-z ]/g, '').trim()];
    if (key && mapping[key] === undefined) mapping[key] = index;
  });
  return REQUIRED_COLUMNS.every((col) => mapping[col] !== undefined) ? mapping : null;
}

/**
 * Deterministic SHA-256 of the decision-relevant columns of a rule.
 * Owner and Rationale are excluded on purpose: rewording an explanation must not
 * invalidate an existing launch clearance, but changing a limit must.
 */
export function hashRule(rule) {
  const canonical = JSON.stringify([rule.ruleId, rule.field, rule.check, rule.limit, rule.severity]);
  return createHash('sha256').update(canonical).digest('hex');
}

/**
 * Compiles a Confluence ADF document into structured rules plus lint warnings.
 *
 * @param {object|string} adf - ADF document (object or JSON string as returned by the REST API).
 * @returns {{ rules: object[], warnings: object[], tablesFound: number }}
 */
export function compilePolicyDocument(adf) {
  let doc = adf;
  if (typeof doc === 'string') {
    try {
      doc = JSON.parse(doc);
    } catch (error) {
      return { rules: [], warnings: [{ row: 0, ruleId: null, message: 'Page body is not valid ADF JSON.' }], tablesFound: 0 };
    }
  }

  const rules = [];
  const warnings = [];
  const seenIds = new Set();
  let tablesFound = 0;
  let rowNumber = 0; // Global data-row counter so warnings point at a findable row.

  for (const table of findTables(doc)) {
    const matrix = tableToMatrix(table);
    if (matrix.length === 0) continue;
    const mapping = mapHeader(matrix[0]);
    if (!mapping) continue; // Not a Vera. rule table (pages may contain other tables).
    tablesFound += 1;

    for (const cells of matrix.slice(1)) {
      rowNumber += 1;
      const read = (key) => (mapping[key] === undefined ? '' : cells[mapping[key]] || '');
      if (cells.every((cell) => cell === '')) continue; // Blank spacer rows are fine.

      const ruleId = read('ruleId').toUpperCase();
      const field = normalizeField(read('field'));
      const check = normalizeCheck(read('check'));
      const limit = read('limit');
      const rawSeverity = read('severity');
      const severity = normalizeSeverity(rawSeverity);
      const warn = (message) => warnings.push({ row: rowNumber, ruleId: ruleId || null, message });

      if (!ruleId) {
        warn('Row has no Rule ID, so it was skipped.');
        continue;
      }
      if (seenIds.has(ruleId)) {
        warn(`Duplicate Rule ID ${ruleId}. Only the first row is used.`);
        continue;
      }
      if (!field) {
        warn(`${ruleId} has no Field, so it was skipped.`);
        continue;
      }
      if (!SUPPORTED_CHECKS.includes(check)) {
        warn(`${ruleId} uses unknown Check "${read('check')}". Use one of: ${SUPPORTED_CHECKS.join(', ')}.`);
        continue;
      }
      if (NUMERIC_CHECKS.includes(check) && !Number.isFinite(parseLimitNumber(limit))) {
        warn(`${ruleId} needs a numeric Limit for "${check}", found "${limit}".`);
        continue;
      }
      if (LIMIT_REQUIRED_CHECKS.includes(check) && !limit) {
        warn(`${ruleId} needs a Limit value for "${check}".`);
        continue;
      }
      if (!severity && rawSeverity) warn(`${ruleId} has unknown Severity "${rawSeverity}". Treated as Medium.`);

      seenIds.add(ruleId);
      const rule = {
        ruleId,
        field,
        check,
        limit,
        severity: severity || 'Medium',
        owner: read('owner'),
        rationale: read('rationale')
      };
      rule.rowHash = hashRule(rule);
      rules.push(rule);
    }
  }

  if (tablesFound === 0) {
    warnings.push({
      row: 0,
      ruleId: null,
      message: 'No rule table found. Add a table with the header: Rule ID | Field | Check | Limit | Severity | Owner | Rationale.'
    });
  }
  return { rules, warnings, tablesFound };
}

/** Parses a limit or fact such as "40%", "$10,000", "48h" or "0.1" into a number (NaN when absent). */
export function parseLimitNumber(value) {
  if (typeof value === 'number') return value;
  const match = String(value == null ? '' : value).replace(/,/g, '').match(/-?\d+(\.\d+)?/);
  return match ? Number(match[0]) : NaN;
}

/** "Valid" when the page compiled at least one rule and produced no warnings, otherwise "Needs Fix". */
export function lintStatus(compiled) {
  return compiled.rules.length > 0 && compiled.warnings.length === 0 ? 'Valid' : 'Needs Fix';
}
