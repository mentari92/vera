/**
 * Launch fact catalog: friendly labels and input types for the facts used by the
 * sample packs. The facts editor ALSO renders a generic text field for any Field a
 * policy owner adds in Confluence that is not listed here, so new rules never need a
 * code change.
 */

/** Input types understood by the facts editor: text, longtext, url, number, yesno. */
export const FACT_GROUPS = Object.freeze([
  {
    key: 'web',
    title: 'Web, SEO & GEO',
    facts: [
      { field: 'redirect_map_url', label: '301 redirect map URL', type: 'url' },
      { field: 'canonical_url', label: 'Canonical URL', type: 'url' },
      { field: 'jsonld_schema_valid', label: 'JSON-LD schema validates', type: 'yesno' },
      { field: 'llms_txt_published', label: 'llms.txt updated', type: 'yesno' },
      { field: 'noindex_present', label: 'noindex tag present', type: 'yesno' },
      { field: 'lcp_ms', label: 'Mobile LCP (ms)', type: 'number' },
      { field: 'cls_score', label: 'CLS score', type: 'number' }
    ]
  },
  {
    key: 'mobile',
    title: 'Mobile App & ASO',
    facts: [
      { field: 'store_title', label: 'Store listing title', type: 'text' },
      { field: 'store_subtitle', label: 'Store listing subtitle', type: 'text' },
      { field: 'trial_price_disclosed', label: 'Trial price shown in screenshots', type: 'yesno' },
      { field: 'privacy_manifest_matches_sdks', label: 'Privacy manifest matches SDK inventory', type: 'yesno' },
      { field: 'build_lead_time_hours', label: 'Build review lead time (hours)', type: 'number' }
    ]
  },
  {
    key: 'ads',
    title: 'Ads, Legal & Finance',
    facts: [
      { field: 'ad_copy', label: 'Ad copy', type: 'longtext' },
      { field: 'substantiation_url', label: 'Claim substantiation URL', type: 'url' },
      { field: 'discount_pct', label: 'Discount (%)', type: 'number' },
      { field: 'ad_spend_usd', label: 'Ad spend (USD)', type: 'number' },
      { field: 'finance_signoff', label: 'Finance sign-off', type: 'yesno' }
    ]
  }
]);

const KNOWN = new Set(FACT_GROUPS.flatMap((g) => g.facts.map((f) => f.field)));

/** Fields referenced by policy rules that have no catalog entry (rendered as plain text inputs). */
export function extraFields(rules) {
  return [...new Set(rules.map((r) => r.field))].filter((field) => !KNOWN.has(field)).sort();
}

/** Keeps only string values for known or policy-referenced fields, trimmed and capped in size. */
export function sanitizeFacts(values, allowedFields) {
  const allowed = new Set([...KNOWN, ...(allowedFields || [])]);
  const clean = {};
  for (const [key, value] of Object.entries(values || {})) {
    if (!allowed.has(key) || value === undefined || value === null) continue;
    const text = String(value).trim().slice(0, 2000);
    if (text) clean[key] = text;
  }
  return clean;
}
