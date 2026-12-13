/**
 * jira:issueContext: the always-visible glance badge in the issue sidebar.
 * Reads only the stored clearance (no Confluence calls), so it renders instantly.
 */
import React, { useEffect, useState } from 'react';
import ForgeReconciler, { Inline, Spinner, Stack, Text } from '@forge/react';
import { invoke } from '@forge/bridge';
import { VerdictLozenge, formatTime, packName } from './shared.jsx';

const App = () => {
  const [badge, setBadge] = useState(null);

  useEffect(() => {
    invoke('getBadge').then(setBadge);
  }, []);

  if (!badge) return <Spinner size="small" label="Loading launch status" />;
  if (badge.error) return <Text>{badge.error}</Text>;
  if (!badge.verdict) {
    return (
      <Stack space="space.050">
        <VerdictLozenge verdict={null} />
        <Text size="small">Open the Vera. Launch Gate panel to audit this launch.</Text>
      </Stack>
    );
  }

  let detail;
  if (badge.verdict === 'DRIFTED') detail = `${badge.driftCount} policy ${badge.driftCount === 1 ? 'change' : 'changes'} since clearance`;
  else if (badge.conflicts > 0) detail = `${badge.conflicts} ${badge.conflicts === 1 ? 'conflict' : 'conflicts'}`;
  else if (badge.notAssessed > 0) detail = `${badge.notAssessed} not assessed`;
  else detail = 'No conflicts';

  return (
    <Stack space="space.050">
      <Inline space="space.100" alignBlock="center">
        <VerdictLozenge verdict={badge.verdict} />
        <Text>{detail}</Text>
      </Inline>
      <Text size="small">{`Score ${badge.score}/100 · ${badge.policies.map((p) => `${packName(p.title)} v${p.version}`).join(', ')}`}</Text>
      <Text size="small">{`Audited ${formatTime(badge.auditedAt)}`}</Text>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
