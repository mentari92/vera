/**
 * The 3 built-in policy packs and the demo launch facts.
 *
 * "Load Sample Workspace" writes these packs as REAL, editable Confluence pages labeled
 * `vera-policy`. After seeding, nothing is read from this file during an audit: verdicts
 * come only from whatever the Confluence tables say at audit time. Changing a number in
 * Confluence changes the verdict.
 */

export const POLICY_LABEL = 'vera-policy';

export const TABLE_HEADER = ['Rule ID', 'Field', 'Check', 'Limit', 'Severity', 'Owner', 'Rationale'];

/** Each pack: a page title, a short intro and its rule rows (in TABLE_HEADER order). */
export const SAMPLE_PACKS = Object.freeze([
  {
    key: 'web',
    title: 'Vera. Policy: Web, SEO & GEO Launch',
    intro: 'Launch gate for new or changed web pages. Owners: SEO and Web Performance.',
    rows: [
      ['WEB-01', 'redirect_map_url', 'url_required', '', 'High', 'SEO Lead', 'Every changed URL needs a 301 redirect map before launch.'],
      ['WEB-02', 'canonical_url', 'url_required', '', 'High', 'SEO Lead', 'The canonical tag must point at the final launch URL.'],
      ['WEB-03', 'jsonld_schema_valid', 'equals', 'yes', 'Medium', 'SEO Lead', 'JSON-LD structured data validates with zero errors.'],
      ['WEB-04', 'llms_txt_published', 'equals', 'yes', 'Medium', 'GEO Lead', 'llms.txt lists the new pages so AI answer engines can find them.'],
      ['WEB-05', 'noindex_present', 'equals', 'no', 'Blocker', 'SEO Lead', 'Production pages must not ship with a noindex tag.'],
      ['WEB-06', 'lcp_ms', 'max', '2500', 'Medium', 'Web Performance', 'Largest Contentful Paint budget on mobile, in milliseconds.'],
      ['WEB-07', 'cls_score', 'max', '0.1', 'Low', 'Web Performance', 'Cumulative Layout Shift budget.']
    ]
  },
  {
    key: 'mobile',
    title: 'Vera. Policy: Mobile App & ASO Release',
    intro: 'Release gate for mobile app updates and store listing changes. Owners: ASO and Release Management.',
    rows: [
      ['ASO-01', 'store_title', 'max_length', '30', 'High', 'ASO Lead', 'Store listing title character cap.'],
      ['ASO-02', 'store_subtitle', 'max_length', '30', 'Medium', 'ASO Lead', 'Store listing subtitle character cap.'],
      ['ASO-03', 'trial_price_disclosed', 'equals', 'yes', 'High', 'Legal', 'Screenshots that mention a trial must show the price charged after the trial.'],
      ['ASO-04', 'privacy_manifest_matches_sdks', 'equals', 'yes', 'Blocker', 'Mobile Engineering', 'The privacy manifest must match the shipped SDK inventory.'],
      ['ASO-05', 'build_lead_time_hours', 'min', '48', 'High', 'Release Manager', 'Submit the build for store review at least 48 hours before launch.']
    ]
  },
  {
    key: 'ads',
    title: 'Vera. Policy: Ads, Marketing, Legal & Finance Gate',
    intro: 'Campaign gate for paid ads, promotions and discounts. Owners: Legal and Finance.',
    rows: [
      ['ADS-01', 'ad_copy', 'forbid_terms', 'guaranteed; clinically proven; risk-free; #1', 'Blocker', 'Legal', 'Claims we cannot substantiate are not allowed in ad copy.'],
      ['ADS-02', 'ad_copy', 'require_terms', 'Terms apply', 'High', 'Legal', 'Promotional copy must carry the disclaimer.'],
      ['ADS-03', 'substantiation_url', 'url_required', '', 'Medium', 'Legal', 'Link to the evidence behind every performance claim.'],
      ['FIN-01', 'ad_spend_usd', 'max', '10000', 'High', 'Finance', 'Spend above this cap needs a separate Finance approval.'],
      ['FIN-02', 'discount_pct', 'max', '40', 'Blocker', 'Finance', 'Maximum discount Finance has approved this quarter.'],
      ['FIN-03', 'finance_signoff', 'equals', 'yes', 'High', 'Finance', 'Finance has signed off on the campaign budget.']
    ]
  }
]);

/** Demo facts seeded on the Jira issue. They pass every sample rule, so the first audit is CLEARED. */
export const DEMO_FACTS = Object.freeze({
  redirect_map_url: 'https://example.com/launch/spring-sale/redirects.csv',
  canonical_url: 'https://example.com/spring-sale',
  jsonld_schema_valid: 'yes',
  llms_txt_published: 'yes',
  noindex_present: 'no',
  lcp_ms: '2100',
  cls_score: '0.05',
  store_title: 'Budget Planner by Mentarich',
  store_subtitle: 'Plan spend in two minutes',
  trial_price_disclosed: 'yes',
  privacy_manifest_matches_sdks: 'yes',
  build_lead_time_hours: '72',
  ad_copy: 'Spring sale: save 35% on annual plans. Terms apply.',
  substantiation_url: 'https://example.com/claims/spring-sale',
  ad_spend_usd: '8000',
  discount_pct: '35',
  finance_signoff: 'yes'
});

/** Minimal ADF helpers for building Confluence page bodies. */
const text = (value, marks) => (marks ? { type: 'text', text: value, marks } : { type: 'text', text: value });
const paragraph = (...content) => ({ type: 'paragraph', content: content.filter(Boolean) });
const cell = (type, value) => ({ type, attrs: {}, content: [value ? paragraph(text(value)) : paragraph()] });

/** Builds the ADF document for one pack: intro, editable rule table and how-to notes. */
export function buildPackDocument(pack) {
  const header = { type: 'tableRow', content: TABLE_HEADER.map((h) => cell('tableHeader', h)) };
  const rows = pack.rows.map((row) => ({ type: 'tableRow', content: row.map((value) => cell('tableCell', value)) }));
  return {
    type: 'doc',
    version: 1,
    content: [
      paragraph(text(pack.intro)),
      paragraph(
        text('How this page works: ', [{ type: 'strong' }]),
        text('Vera. reads the table below on every audit. Edit any Limit or Severity and the next Jira audit uses the new value. Launches cleared against the old value are flagged as Policy Drift.')
      ),
      { type: 'table', attrs: { isNumberColumnEnabled: false, layout: 'default' }, content: [header, ...rows] },
      { type: 'heading', attrs: { level: 3 }, content: [text('Supported checks')] },
      paragraph(text('max, min, required, forbid_terms, require_terms, max_length, equals, url_required. Separate terms with semicolons. Severity: Blocker, High, Medium or Low (Low is advisory).')),
      paragraph(text('Vera. flags conflicts against your Confluence policies. It does not certify legal compliance.', [{ type: 'em' }]))
    ]
  };
}
