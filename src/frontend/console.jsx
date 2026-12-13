/**
 * jira:globalPage: the Vera. Console.
 *   1. Setup health strip
 *   2. Tracked launches with a verdict filter
 *   3. Connected Confluence policies with lint status
 *   4. Quick sample seeder
 */
import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  ButtonGroup,
  DynamicTable,
  Heading,
  Inline,
  Link,
  LoadingButton,
  Lozenge,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Strong,
  Text,
  xcss
} from '@forge/react';
import { invoke } from '@forge/bridge';
import { VerdictLozenge, Disclaimer, RovoNote, formatTime, shortTitle } from './shared.jsx';

const FILTERS = ['ALL', 'DRIFTED', 'BLOCKED', 'CLEARED', 'NEEDS_DATA'];
const FILTER_LABEL = { ALL: 'All', DRIFTED: 'Drifted', BLOCKED: 'Blocked', CLEARED: 'Cleared', NEEDS_DATA: 'Needs data' };

const stripStyle = xcss({ padding: 'space.150', borderRadius: 'border.radius', backgroundColor: 'elevation.surface.sunken' });

const App = () => {
  const [state, setState] = useState(null);
  const [error, setError] = useState(null);
  const [filter, setFilter] = useState('ALL');
  const [space, setSpace] = useState(null);
  const [busy, setBusy] = useState(null);
  const [notice, setNotice] = useState(null);

  const load = async () => {
    const result = await invoke('getConsoleState');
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

  const seed = async (reset) => {
    setBusy(reset ? 'reset' : 'seed');
    setNotice(null);
    const result = await invoke('seedSamples', { spaceId: space ? space.value : undefined, reset });
    if (result.error) setNotice({ appearance: 'error', title: 'Seeding failed', text: result.error });
    else setNotice({ appearance: 'success', title: reset ? 'Sample packs reset' : 'Sample packs ready', text: `Space "${result.space.name}": ${result.pages.map((p) => `${shortTitle(p.title)} (${p.action})`).join(', ')}.` });
    await load();
    setBusy(null);
  };

  if (error) {
    return (
      <SectionMessage appearance="error" title="Vera. Console could not load">
        <Text>{error}</Text>
        <Button onClick={load}>Try again</Button>
      </SectionMessage>
    );
  }
  if (!state) return <Spinner label="Loading Vera. Console" />;

  const { confluence, policies, launches, spaces } = state;
  const drifted = launches.filter((l) => l.verdict === 'DRIFTED').length;
  const shown = filter === 'ALL' ? launches : launches.filter((l) => l.verdict === filter);
  const spaceOptions = spaces.map((s) => ({ label: `${s.name} (${s.type})`, value: s.id }));

  return (
    <Stack space="space.300">
      {/* Jira already renders the page title "Vera. Console" above the app. */}
      <Text>Version-pinned launch gate built from your Confluence policy tables.</Text>

      {/* 1. Setup health strip */}
      <Box xcss={stripStyle}>
        <Inline space="space.300" shouldWrap alignBlock="center">
          <Inline space="space.050" alignBlock="center">
            <Text>Jira</Text>
            <Lozenge appearance="success">Connected ✓</Lozenge>
          </Inline>
          <Inline space="space.050" alignBlock="center">
            <Text>Confluence</Text>
            <Lozenge appearance={confluence.connected ? 'success' : 'removed'}>{confluence.connected ? 'Connected ✓' : 'Not connected ✗'}</Lozenge>
          </Inline>
          <Text>
            Tracked Policies <Strong>{String(policies.length)}</Strong>
          </Text>
          <Text>
            Drifted Launches <Strong>{String(drifted)}</Strong>
          </Text>
        </Inline>
      </Box>
      {!confluence.connected && (
        <SectionMessage appearance="warning" title="Confluence is not connected">
          <Text>{confluence.reason}</Text>
        </SectionMessage>
      )}
      {notice && (
        <SectionMessage appearance={notice.appearance} title={notice.title}>
          <Text>{notice.text}</Text>
        </SectionMessage>
      )}

      {/* 2. Tracked launches */}
      <Stack space="space.100">
        <Heading size="medium">Tracked launches</Heading>
        <ButtonGroup label="Filter launches by verdict">
          {FILTERS.map((f) => (
            <Button key={f} isSelected={filter === f} onClick={() => setFilter(f)}>
              {`${FILTER_LABEL[f]} (${f === 'ALL' ? launches.length : launches.filter((l) => l.verdict === f).length})`}
            </Button>
          ))}
        </ButtonGroup>
        <DynamicTable
          head={{
            cells: [
              { key: 'issue', content: 'Issue' },
              { key: 'title', content: 'Title' },
              { key: 'verdict', content: 'Verdict' },
              { key: 'score', content: 'Score' },
              { key: 'policy', content: 'Pinned Policy Versions' },
              { key: 'audited', content: 'Last Audited' }
            ]
          }}
          rows={shown.map((l) => ({
            key: l.issueKey,
            cells: [
              { key: 'issue', content: <Link href={`${state.siteUrl}/browse/${l.issueKey}`}>{l.issueKey}</Link> },
              { key: 'title', content: <Text>{l.summary}</Text> },
              {
                key: 'verdict',
                content: (
                  <Stack space="space.050">
                    <VerdictLozenge verdict={l.verdict} />
                    {l.driftDiffs.slice(0, 2).map((d) => (
                      <Text key={d.ruleId} size="small">
                        {d.summary}
                      </Text>
                    ))}
                  </Stack>
                )
              },
              { key: 'score', content: <Text>{`${l.score}/100`}</Text> },
              { key: 'policy', content: <Text>{l.policyVersions.join(', ')}</Text> },
              { key: 'audited', content: <Text>{formatTime(l.auditedAt)}</Text> }
            ]
          }))}
          emptyView="No launches match this filter. Audit an issue from its Vera. Launch Gate panel."
          rowsPerPage={20}
        />
      </Stack>

      {/* 3. Connected Confluence policies */}
      <Stack space="space.100">
        <Heading size="medium">Connected Confluence policies</Heading>
        <DynamicTable
          head={{
            cells: [
              { key: 'title', content: 'Page' },
              { key: 'version', content: 'Version' },
              { key: 'rules', content: 'Compiled Rules' },
              { key: 'lint', content: 'Lint Status' },
              { key: 'change', content: 'Latest Change' },
              { key: 'synced', content: 'Last Synced' }
            ]
          }}
          rows={policies.map((p) => ({
            key: p.pageId,
            cells: [
              {
                key: 'title',
                content: (
                  <Link href={p.url} openNewTab>
                    {p.title}
                  </Link>
                )
              },
              { key: 'version', content: <Text>{`v${p.version}`}</Text> },
              { key: 'rules', content: <Text>{String(p.ruleCount)}</Text> },
              {
                key: 'lint',
                content: (
                  <Stack space="space.050">
                    <Lozenge appearance={p.lint === 'Valid' ? 'success' : 'moved'}>{p.lint}</Lozenge>
                    {p.warnings.slice(0, 3).map((w, i) => (
                      <Text key={`${p.pageId}-w-${i}`} size="small">
                        {w.message}
                      </Text>
                    ))}
                  </Stack>
                )
              },
              {
                key: 'change',
                content: (
                  <Stack space="space.025">
                    {p.lastChange ? (
                      p.lastChange.diffs.slice(0, 3).map((d) => (
                        <Text key={`${p.pageId}-${d.ruleId}`} size="small">
                          {d.summary}
                        </Text>
                      ))
                    ) : (
                      <Text size="small">No rule changes recorded</Text>
                    )}
                  </Stack>
                )
              },
              { key: 'synced', content: <Text>{formatTime(p.syncedAt)}</Text> }
            ]
          }))}
          emptyView="No Confluence pages labeled vera-policy yet. Use the sample seeder below."
        />
      </Stack>

      {/* 4. Quick sample seeder */}
      <Stack space="space.100">
        <Heading size="medium">Sample policy packs</Heading>
        <Text>
          Creates 3 editable Confluence pages labeled vera-policy: Web, SEO & GEO Launch; Mobile App & ASO Release; Ads, Marketing, Legal & Finance Gate. Existing sample pages are reused. Reset restores their original values as a new page version.
        </Text>
        {confluence.connected && (
          <Inline space="space.100" alignBlock="end" shouldWrap>
            <Box xcss={xcss({ width: '320px' })}>
              <Select options={spaceOptions} value={space} placeholder={spaceOptions[0] ? `Default: ${spaceOptions[0].label}` : 'No spaces found'} onChange={setSpace} />
            </Box>
            <LoadingButton appearance="primary" isLoading={busy === 'seed'} isDisabled={Boolean(busy)} onClick={() => seed(false)}>
              Create sample packs
            </LoadingButton>
            <LoadingButton isLoading={busy === 'reset'} isDisabled={Boolean(busy)} onClick={() => seed(true)}>
              Reset sample values
            </LoadingButton>
          </Inline>
        )}
      </Stack>

      <Stack space="space.050">
        <Disclaimer />
        <RovoNote />
      </Stack>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
