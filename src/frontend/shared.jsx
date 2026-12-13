/**
 * Shared UI Kit helpers for the Vera. surfaces. Only @forge/react components are used,
 * so every surface follows the Jira light and dark themes automatically.
 */
import React from 'react';
import { Lozenge, Text, Em } from '@forge/react';

/** Verdict -> Lozenge appearance (see docs/DESIGN.md, section 2). */
export const VERDICT_APPEARANCE = {
  CLEARED: 'success',
  BLOCKED: 'removed',
  DRIFTED: 'moved',
  NEEDS_DATA: 'default',
  NOT_AUDITED: 'default'
};

export const VERDICT_LABEL = {
  CLEARED: 'Cleared',
  BLOCKED: 'Blocked',
  DRIFTED: 'Drifted',
  NEEDS_DATA: 'Needs data',
  NOT_AUDITED: 'Not audited'
};

export const VerdictLozenge = ({ verdict }) => {
  const key = verdict || 'NOT_AUDITED';
  return (
    <Lozenge appearance={VERDICT_APPEARANCE[key] || 'default'} isBold>
      {VERDICT_LABEL[key] || key}
    </Lozenge>
  );
};

/** Finding status -> Lozenge. Blank facts are always shown as "Not assessed", never as a pass. */
export const FindingLozenge = ({ finding }) => {
  if (finding.status === 'PASS') return <Lozenge appearance="success">Pass</Lozenge>;
  if (finding.status === 'NOT_ASSESSED') return <Lozenge appearance="default">Not assessed</Lozenge>;
  return <Lozenge appearance={finding.blocking ? 'removed' : 'inprogress'}>{finding.blocking ? 'Conflict' : 'Advisory'}</Lozenge>;
};

export const SEVERITY_APPEARANCE = { Blocker: 'removed', High: 'moved', Medium: 'inprogress', Low: 'default' };

/** Formats an ISO timestamp in the viewer's locale. */
export const formatTime = (iso) => {
  if (!iso) return 'never';
  try {
    return new Date(iso).toLocaleString();
  } catch (error) {
    return iso;
  }
};

/** Short pack name: "Vera. Policy: Web, SEO & GEO Launch" -> "Web, SEO & GEO Launch". */
export const shortTitle = (title) => String(title || '').replace(/^Vera\. Policy: /, '');

/** One-word pack name for compact tags: "Web, SEO & GEO Launch" -> "Web". */
export const packName = (title) => shortTitle(title).split(/[\s,]/)[0];

/** "1 conflict" / "3 conflicts". */
export const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

export const Disclaimer = () => (
  <Text size="small">
    <Em>Flags conflicts against your Confluence policies. Vera. does not certify legal compliance.</Em>
  </Text>
);

export const RovoNote = () => (
  <Text size="small">
    <Em>Vera Launch Gate works on any Jira plan; Rovo Agent requires Standard+.</Em>
  </Text>
);
