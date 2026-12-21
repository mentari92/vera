/**
 * confluence:contentBylineItem: Vera. Policy Impact.
 *
 * Appears directly beneath a Confluence page title so Finance, Legal and SEO owners see
 * which Jira launches depend on this policy table before and after editing a rule.
 */
import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  DynamicTable,
  Heading,
  Inline,
  Link,
  LoadingButton,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Strong,
  Text,
  xcss
} from '@forge/react';
import { invoke } from '@forge/bridge';
import { VerdictLozenge, Disclaimer, formatTime, plural } from './shared.jsx';

const stripStyle = xcss({ padding: 'space.150', borderRadius: 'border.radius', backgroundColor: 'elevation.surface.sunken' });

const App = () => {
  const [state, setState] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);

  const load = async () => {
    const result = await invoke('getPolicyImpact');
    if (result.error) {
      setError(result.error);
      return;
    }
    setError(null);
    setState(result);
  };

  useEffect(() => {
    load();
  }, []);

  const refresh = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const result = await invoke('refreshPolicyImpact');
      if (result.error) {
        setNotice({ appearance: 'error', title: 'Re-check failed', text: result.error });
      } else {
        setState(result);
        const drifted = (result.recheck && result.recheck.drifted) || [];
        setNotice({
          appearance: drifted.length ? 'warning' : 'success',
          title: drifted.length ? `Policy Drift detected on ${plural(drifted.length, 'launch')}` : 'Policy table re-checked',
          text: drifted.length
            ? `Flipped to DRIFTED: ${drifted.join(', ')}.`
            : `Compiled v${result.policy.version} (${plural(result.policy.ruleCount, 'rule')}); no newly drifted launches.`
        });
      }
    } catch (err) {
      setNotice({ appearance: 'error', title: 'Re-check failed', text: err.message || String(err) });
    } finally {
      setBusy(false);
    }
  };

  if (error) {
    return (
      <SectionMessage appearance="error" title="Vera. Policy Impact could not load">
        <Text>{error}</Text>
        <Button onClick={load}>Try again</Button>
      </SectionMessage>
    );
  }
  if (!state) return <Spinner label="Checking Jira launches for this policy" />;

  if (!state.tracked) {
    return (
      <Stack space="space.150">
        <SectionMessage appearance="information" title="Not tracked by Vera. Launch Gate">
          <Text>
            Add the label <Strong>{state.label}</Strong> and a rule table (Rule ID, Field, Check, Limit, Severity, Owner, Rationale) to turn this Confluence page into a live Jira launch gate.
          </Text>
        </SectionMessage>
        <Disclaimer />
      </Stack>
    );
  }

  const { policy, summary, launches, siteUrl } = state;

  return (
    <Stack space="space.200">
      <Inline space="space.150" alignBlock="center" shouldWrap spread="space-between">
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Lozenge appearance={policy.lint === 'Valid' ? 'success' : 'moved'}>{policy.lint}</Lozenge>
          <Text>
            <Strong>{`v${policy.version}`}</Strong>{` · ${plural(policy.ruleCount, 'compiled rule')}`}
          </Text>
        </Inline>
        <LoadingButton appearance="primary" isLoading={busy} onClick={refresh}>
          Re-check launches
        </LoadingButton>
      </Inline>

      {notice && (
        <SectionMessage appearance={notice.appearance} title={notice.title}>
          <Text>{notice.text}</Text>
        </SectionMessage>
      )}

      <Box xcss={stripStyle}>
        <Inline space="space.250" shouldWrap alignBlock="center">
          <Text>
            Dependent launches <Strong>{String(summary.total)}</Strong>
          </Text>
          <Text>
            Cleared <Strong>{String(summary.cleared)}</Strong>
          </Text>
          <Text>
            Drifted <Strong>{String(summary.drifted)}</Strong>
          </Text>
          <Text>
            Blocked <Strong>{String(summary.blocked)}</Strong>
          </Text>
        </Inline>
      </Box>

      {summary.cleared > 0 && (
        <SectionMessage appearance="information" title="Edit blast radius">
          <Text>
            {`${plural(summary.cleared, 'cleared Jira launch')} depend on this policy. Editing a rule limit or severity will automatically flip affected clearances to DRIFTED.`}
          </Text>
        </SectionMessage>
      )}

      {policy.lastChange && policy.lastChange.diffs && policy.lastChange.diffs.length > 0 && (
        <SectionMessage appearance="warning" title={`Latest policy change (v${policy.lastChange.fromVersion} to v${policy.lastChange.toVersion})`}>
          <Stack space="space.050">
            {policy.lastChange.diffs.map((d) => (
              <Text key={`${d.ruleId}-${d.type}`}>
                <Strong>{d.summary}</Strong>
              </Text>
            ))}
          </Stack>
        </SectionMessage>
      )}

      {policy.warnings && policy.warnings.length > 0 && (
        <SectionMessage appearance="warning" title="Policy table lint warnings">
          <Stack space="space.050">
            {policy.warnings.map((w, i) => (
              <Text key={i}>{w}</Text>
            ))}
          </Stack>
        </SectionMessage>
      )}

      <Stack space="space.100">
        <Heading size="xsmall">Jira launches using this policy</Heading>
        {launches.length === 0 ? (
          <Text>No tracked Jira launches currently depend on this policy page.</Text>
        ) : (
          <DynamicTable
            head={{
              cells: [
                { key: 'issue', content: 'Issue' },
                { key: 'verdict', content: 'Verdict' },
                { key: 'pinned', content: 'Pinned' },
                { key: 'score', content: 'Score' }
              ]
            }}
            rows={launches.map((l) => ({
              key: l.issueKey,
              cells: [
                {
                  key: 'issue',
                  content: (
                    <Stack space="space.025">
                      <Link href={`${siteUrl}/browse/${l.issueKey}`} openNewTab>
                        {l.issueKey}
                      </Link>
                      <Text size="small">{l.summary}</Text>
                    </Stack>
                  )
                },
                {
                  key: 'verdict',
                  content: (
                    <Stack space="space.050">
                      <VerdictLozenge verdict={l.verdict} />
                      {l.driftDiffs.slice(0, 1).map((d) => (
                        <Text key={d.ruleId} size="small">
                          {d.summary}
                        </Text>
                      ))}
                    </Stack>
                  )
                },
                {
                  key: 'pinned',
                  content: <Text>{l.pinnedVersion ? `v${l.pinnedVersion}${l.pinnedRuleCount ? ` (${plural(l.pinnedRuleCount, 'rule')})` : ''}` : 'Unpinned'}</Text>
                },
                { key: 'score', content: <Text>{`${l.score}/100`}</Text> }
              ]
            }))}
          />
        )}
      </Stack>

      <Text size="small">{`Last synced ${formatTime(policy.syncedAt)}`}</Text>
      <Disclaimer />
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
