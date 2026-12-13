// Small ADF builders for tests: mirrors what the Confluence REST API returns.
export const text = (value, marks) => (marks ? { type: 'text', text: value, marks } : { type: 'text', text: value });
export const cell = (type, ...content) => ({ type, attrs: {}, content: [{ type: 'paragraph', content }] });
export const row = (type, values) => ({ type: 'tableRow', content: values.map((v) => (typeof v === 'string' ? cell(type, ...(v ? [text(v)] : [])) : cell(type, v))) });
export const table = (header, rows) => ({ type: 'table', content: [row('tableHeader', header), ...rows.map((r) => row('tableCell', r))] });
export const doc = (...content) => ({ type: 'doc', version: 1, content });
export const HEADER = ['Rule ID', 'Field', 'Check', 'Limit', 'Severity', 'Owner', 'Rationale'];

/** Decorates compiled rules with page metadata the way vera.buildRuleSet does. */
export const onPage = (rules, pageId, pageVersion, pageTitle = 'Policy') =>
  rules.map((r) => ({ ...r, pageId, pageVersion, pageTitle, versionUrl: `https://x.atlassian.net/wiki/pages/viewpage.action?pageId=${pageId}&pageVersion=${pageVersion}` }));
