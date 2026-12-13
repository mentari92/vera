/**
 * ADF builders for content Vera. writes into Jira (comments, sub-task descriptions).
 * Jira Cloud REST v3 only accepts ADF for rich text, never raw strings, so every
 * builder here returns a complete `{ type: 'doc', version: 1, content: [...] }`.
 */

const text = (value, marks) => {
  const node = { type: 'text', text: String(value) };
  if (marks && marks.length) node.marks = marks;
  return node;
};
const strong = (value) => text(value, [{ type: 'strong' }]);
const code = (value) => text(value, [{ type: 'code' }]);
const link = (value, href) => text(value, [{ type: 'link', attrs: { href } }]);
const paragraph = (...content) => ({ type: 'paragraph', content: content.filter(Boolean) });
const heading = (level, value) => ({ type: 'heading', attrs: { level }, content: [text(value)] });
const doc = (...content) => ({ type: 'doc', version: 1, content: content.filter(Boolean) });
const cell = (type, ...content) => ({ type, attrs: {}, content: [paragraph(...content)] });

const DISCLAIMER = 'Vera. flags conflicts against your Confluence policies. It does not certify legal compliance.';

/** Jira summaries are capped at 255 characters. */
export function fixSummary(finding) {
  const summary = `[Vera.] Fix ${finding.ruleId} (${finding.field}): ${finding.message}`;
  return summary.length > 255 ? `${summary.slice(0, 252)}...` : summary;
}

/** Citation paragraph: "Source: <page title> v3" linking to the exact page version. */
function citation(finding) {
  const label = `${finding.pageTitle || 'Confluence policy'} v${finding.pageVersion}`;
  return paragraph(text('Source: '), finding.versionUrl ? link(label, finding.versionUrl) : text(label), text(` (rule ${finding.ruleId}, owner ${finding.owner || 'unassigned'})`));
}

/** Description for a fix sub-task (or fallback Task): evidence, expected value and the clause link. */
export function buildFixDescription(finding, parentKey) {
  return doc(
    paragraph(strong(`${finding.ruleId} (${finding.severity})`), text(`: ${finding.message}`)),
    paragraph(strong('Ticket value: '), text(finding.actual || 'blank')),
    paragraph(strong('Policy expects: '), text(finding.expected || finding.limit || '')),
    finding.rationale ? paragraph(strong('Why: '), text(finding.rationale)) : null,
    citation(finding),
    paragraph(text(`Created by Vera. from the launch audit of ${parentKey}. Update the launch facts on ${parentKey} and re-audit when fixed.`)),
    paragraph(text(DISCLAIMER, [{ type: 'em' }]))
  );
}

/** Fallback when no issue type can be created: a single comment with one action item per finding. */
export function buildChecklistComment(findings) {
  return doc(
    heading(3, 'Vera. fix checklist'),
    {
      type: 'taskList',
      attrs: { localId: 'vera-fix-list' },
      content: findings.map((f, index) => ({
        type: 'taskItem',
        attrs: { localId: `vera-fix-${index}`, state: 'TODO' },
        content: [text(`${f.ruleId}: ${f.message} `), f.versionUrl ? link(`(${f.pageTitle} v${f.pageVersion})`, f.versionUrl) : text('')].filter((n) => n.text !== '')
      }))
    },
    paragraph(text(DISCLAIMER, [{ type: 'em' }]))
  );
}

const STATUS_LABEL = { PASS: 'Pass', FAIL: 'Conflict', NOT_ASSESSED: 'Not assessed' };

/**
 * Timestamped audit receipt comment. Lists the Confluence page versions used and the
 * SHA-256 hash of every rule row, so anyone can later prove which policy text the
 * verdict was based on.
 */
export function buildReceiptComment(clearance, { auditedBy } = {}) {
  const policyLines = (clearance.policies || []).map((p) =>
    ({ type: 'listItem', content: [paragraph(p.versionUrl ? link(`${p.title} v${p.version}`, p.versionUrl) : text(`${p.title} v${p.version}`), text(` (${p.ruleCount} rules)`))] })
  );
  const header = { type: 'tableRow', content: ['Rule', 'Result', 'Evidence', 'Policy', 'Rule SHA-256'].map((h) => cell('tableHeader', text(h))) };
  const rows = (clearance.findings || []).map((f) => ({
    type: 'tableRow',
    content: [
      cell('tableCell', strong(f.ruleId), text(` ${f.severity}`)),
      cell('tableCell', text(STATUS_LABEL[f.status] || f.status)),
      cell('tableCell', text(f.message)),
      cell('tableCell', text(`v${f.pageVersion}`)),
      cell('tableCell', code(f.rowHash))
    ]
  }));
  const content = [
    heading(3, 'Vera. Audit Receipt'),
    paragraph(strong('Verdict: '), text(clearance.verdict), text('   '), strong('Launch Confidence: '), text(`${clearance.score}/100`)),
    // A mention node renders the person's display name instead of a raw account ID.
    paragraph(strong('Audited at: '), text(clearance.auditedAt), auditedBy ? text(' by ') : null, auditedBy ? { type: 'mention', attrs: { id: auditedBy } } : null)
  ];
  if (clearance.driftDiffs && clearance.driftDiffs.length) {
    content.push(paragraph(strong('Policy Drift: ')));
    content.push({ type: 'bulletList', content: clearance.driftDiffs.map((d) => ({ type: 'listItem', content: [paragraph(text(d.summary))] })) });
  }
  if (policyLines.length) {
    content.push(paragraph(strong('Confluence policy versions used:')));
    content.push({ type: 'bulletList', content: policyLines });
  }
  if (rows.length) content.push({ type: 'table', attrs: { isNumberColumnEnabled: false, layout: 'default' }, content: [header, ...rows] });
  content.push(paragraph(text(DISCLAIMER, [{ type: 'em' }])));
  return doc(...content);
}
