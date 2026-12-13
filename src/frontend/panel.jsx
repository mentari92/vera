/**
 * jira:issuePanel: the main Vera. Launch Gate surface.
 *
 * Layout (docs/DESIGN.md, section 3B):
 *   1. Header: verdict, Launch Confidence, pinned policy versions, Run Audit / Re-audit
 *   2. Drift banner (only when DRIFTED) with the exact rule diff and a link to the page
 *   3. Findings table with evidence and clause citations
 *   4. Action bar: Create Fix Sub-tasks, Post Audit Receipt, Ask Vera in Rovo
 *   5. Collapsible launch facts editor with Save & Audit
 *   6. Empty state with Load Sample Workspace for brand-new sites
 */
import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  Checkbox,
  DynamicTable,
  Heading,
  Inline,
  Label,
  Link,
  LoadingButton,
  Lozenge,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Strong,
  Tag,
  TagGroup,
  Text,
  TextArea,
  Textfield,
  xcss
} from '@forge/react';
import { invoke, rovo } from '@forge/bridge';
import { FACT_GROUPS } from '../engine/fact-catalog.js';
import { VerdictLozenge, FindingLozenge, SEVERITY_APPEARANCE, Disclaimer, RovoNote, formatTime, shortTitle, packName, plural } from './shared.jsx';

const YES_NO = [
  { label: 'Yes', value: 'yes' },
  { label: 'No', value: 'no' }
];

const cardStyle = xcss({ padding: 'space.150', borderRadius: 'border.radius', backgroundColor: 'elevation.surface.sunken' });

/**
 * One launch fact input. Blank stays blank: the engine reports it as Not assessed.
 * Inputs are uncontrolled (defaultValue) because UI Kit renders through an async bridge:
 * feeding `value` back on every keystroke drops characters when people type quickly.
 */
const FactInput = ({ fact, value, onChange }) => {
  const id = `fact-${fact.field}`;
  if (fact.type === 'yesno') {
    const selected = YES_NO.find((o) => o.value === String(value || '').toLowerCase()) || null;
    return (
      <Stack space="space.050">
        <Label labelFor={id}>{fact.label}</Label>
        <Select inputId={id} options={YES_NO} defaultValue={selected} isClearable placeholder="Not set" onChange={(option) => onChange(option ? option.value : '')} />
      </Stack>
    );
  }
  if (fact.type === 'longtext') {
    return (
      <Stack space="space.050">
        <Label labelFor={id}>{fact.label}</Label>
        <TextArea id={id} defaultValue={value || ''} minimumRows={2} onChange={(e) => onChange(e.target.value)} />
      </Stack>
    );
  }
  return (
    <Stack space="space.050">
      <Label labelFor={id}>{fact.label}</Label>
      <Textfield id={id} defaultValue={value || ''} placeholder={fact.type === 'url' ? 'https://' : ''} onChange={(e) => onChange(e.target.value)} />
    </Stack>
  );
};

/** Findings table: Severity | Rule ID & Finding | Source Policy | Owner. */
const FindingsTable = ({ findings }) => (
  <DynamicTable
    head={{
      cells: [
        { key: 'severity', content: 'Severity' },
        { key: 'finding', content: 'Rule ID & Finding' },
        { key: 'source', content: 'Source Policy' },
        { key: 'owner', content: 'Owner' }
      ]
    }}
    rows={findings.map((f) => ({
      key: f.ruleId,
      cells: [
        {
          key: 'severity',
          content: (
            <Stack space="space.050">
              <Lozenge appearance={SEVERITY_APPEARANCE[f.severity] || 'default'}>{f.severity}</Lozenge>
              <FindingLozenge finding={f} />
            </Stack>
          )
        },
        {
          key: 'finding',
          content: (
            <Stack space="space.025">
              <Text>
                <Strong>{f.ruleId}</Strong> {f.field}
              </Text>
              <Text>{f.message}</Text>
            </Stack>
          )
        },
        {
          key: 'source',
          content: (
            <Link href={f.versionUrl} openNewTab>
              {`${shortTitle(f.pageTitle)} v${f.pageVersion}`}
            </Link>
          )
        },
        { key: 'owner', content: <Text>{f.owner || 'Unassigned'}</Text> }
      ]
    }))}
  />
);

const App = () => {
  const [state, setState] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [busy, setBusy] = useState(null); // name of the action in flight
  const [notice, setNotice] = useState(null); // { appearance, title, text }
  const [showFacts, setShowFacts] = useState(false);
  const [showPassing, setShowPassing] = useState(false);
  const [draft, setDraft] = useState({});
  const [draftPacks, setDraftPacks] = useState(null);
  const [rovoEnabled, setRovoEnabled] = useState(false);

  /** Loads panel state; also syncs drift so a stale CLEARED badge flips on open. */
  const load = async () => {
    const result = await invoke('getIssueState');
    if (result.error) {
      setLoadError(result.error);
      return;
    }
    setLoadError(null);
    setState(result);
    setDraft((result.facts && result.facts.values) || {});
    setDraftPacks((result.facts && result.facts.packs) || null);
  };

  useEffect(() => {
    load();
    // Rovo is optional (Standard+ plans). Hide the Rovo button when it is not available.
    rovo
      .isEnabled()
      .then((enabled) => setRovoEnabled(Boolean(enabled)))
      .catch(() => setRovoEnabled(false));
  }, []);

  /** Runs a resolver action, shows its outcome and refreshes state. */
  const run = async (name, payload, describe) => {
    setBusy(name);
    setNotice(null);
    try {
      const result = await invoke(name, payload);
      if (result && result.error) {
        setNotice({ appearance: 'error', title: 'Action failed', text: result.error });
      } else if (describe) {
        setNotice(describe(result));
      }
      await load();
    } catch (error) {
      setNotice({ appearance: 'error', title: 'Action failed', text: error.message || String(error) });
    } finally {
      setBusy(null);
    }
  };

  if (loadError) {
    return (
      <SectionMessage appearance="error" title="Vera. could not load">
        <Text>{loadError}</Text>
        <Button onClick={load}>Try again</Button>
      </SectionMessage>
    );
  }
  if (!state) return <Spinner label="Loading Vera. Launch Gate" />;

  const { confluence, policies, clearance } = state;
  const noticeBlock = notice ? (
    <SectionMessage appearance={notice.appearance} title={notice.title}>
      <Text>{notice.text}</Text>
    </SectionMessage>
  ) : null;

  /* ---------- Empty / onboarding state ---------- */
  if (!confluence.connected && policies.length === 0) {
    return (
      <Stack space="space.200">
        <SectionMessage appearance="warning" title="Setup status: Jira ✓ · Confluence ✗">
          <Text>{confluence.reason}</Text>
          <Text>A site admin can add the Confluence part from the app installation, then reload this issue.</Text>
        </SectionMessage>
        <Disclaimer />
      </Stack>
    );
  }
  if (policies.length === 0) {
    return (
      <Stack space="space.200">
        {noticeBlock}
        <SectionMessage appearance="information" title="Setup status: Jira ✓ · Confluence ✓ · Confluence Policies 0">
          <Text>
            Vera. turns Confluence policy tables into a launch gate. No page labeled vera-policy exists yet. Load the sample workspace to create 3 editable policy pages in your first Confluence space and fill this issue with demo launch facts.
          </Text>
        </SectionMessage>
        <Box>
          <LoadingButton appearance="primary" isLoading={busy === 'loadSampleWorkspace'} onClick={() => run('loadSampleWorkspace', {}, (r) => ({ appearance: 'success', title: 'Sample workspace ready', text: `${r.pages.length} policy pages in space "${r.space.name}" (${r.pages.map((p) => p.action).join(', ')}). Demo facts saved and audited.` }))}>
            Load Sample Workspace (3 Policy Packs + Demo Facts)
          </LoadingButton>
        </Box>
        <Disclaimer />
      </Stack>
    );
  }

  /* ---------- Main gate ---------- */
  const verdict = clearance ? clearance.verdict : null;
  const findings = clearance ? clearance.findings || [] : [];
  const open = findings.filter((f) => f.status !== 'PASS');
  const passing = findings.filter((f) => f.status === 'PASS');
  const conflicts = findings.filter((f) => f.status === 'FAIL');
  const pendingFixes = conflicts.filter((f) => !(clearance.fixTasks || {})[f.ruleId]);
  const versions = clearance ? clearance.policies || [] : [];

  const saveFacts = () =>
    run('saveFacts', { values: draft, packs: draftPacks }, (r) => ({
      appearance: 'success',
      title: 'Launch facts saved',
      text: `Audit result: ${r.clearance.verdict} with Launch Confidence ${r.clearance.score}/100.`
    }));

  const togglePack = (pageId, checked) => {
    const current = draftPacks || policies.map((p) => p.pageId);
    const next = checked ? [...new Set([...current, pageId])] : current.filter((id) => id !== pageId);
    setDraftPacks(next.length === policies.length ? null : next);
  };
  const packSelected = (pageId) => !draftPacks || draftPacks.includes(pageId);

  return (
    <Stack space="space.200">
      {/* 1. Header bar */}
      <Inline space="space.150" alignBlock="center" shouldWrap spread="space-between">
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <VerdictLozenge verdict={verdict} />
          <Text>
            Launch Confidence <Strong>{clearance ? `${clearance.score}/100` : 'n/a'}</Strong>
          </Text>
          <TagGroup>
            {versions.map((p) => (
              <Tag key={p.pageId} text={`${packName(p.title)} policy v${p.version}`} />
            ))}
          </TagGroup>
        </Inline>
        <LoadingButton appearance="primary" isLoading={busy === 'runAudit'} onClick={() => run('runAudit', {}, (r) => ({ appearance: r.clearance.verdict === 'CLEARED' ? 'success' : 'warning', title: `Audit complete: ${r.clearance.verdict}`, text: `${plural(r.clearance.counts.conflicts, 'conflict')}, ${r.clearance.counts.notAssessed} not assessed, ${r.clearance.counts.passed} passed.` }))}>
          {clearance ? 'Re-audit' : 'Run Audit'}
        </LoadingButton>
      </Inline>

      {noticeBlock}

      {/* 2. Drift banner */}
      {verdict === 'DRIFTED' && (
        <SectionMessage appearance="warning" title="Policy Drift: this launch was cleared against rules that have changed">
          <Stack space="space.050">
            {(clearance.driftDiffs || []).map((d) => (
              <Text key={`${d.ruleId}-${d.type}`}>
                <Strong>{d.summary}</Strong>{' '}
                {d.pageUrl ? (
                  <Link href={d.pageUrl} openNewTab>
                    Open policy
                  </Link>
                ) : null}
              </Text>
            ))}
            <Text>{`Cleared on ${formatTime(clearance.clearedAt)}. Re-audit after fixing the launch, or update the facts if the new rule is already met.`}</Text>
          </Stack>
        </SectionMessage>
      )}

      {!clearance && (
        <SectionMessage appearance="information" title="Not audited yet">
          <Stack space="space.100">
            <Text>{`${policies.length} Confluence policy pages are connected. Fill in the launch facts below and run the audit, or load the demo facts to try the gate end to end.`}</Text>
            <Box>
              <LoadingButton isLoading={busy === 'loadSampleWorkspace'} onClick={() => run('loadSampleWorkspace', {}, (r) => ({ appearance: 'success', title: 'Demo facts loaded', text: `Sample policy pages in space "${r.space.name}" (${r.pages.map((p) => p.action).join(', ')}). Audit result: ${r.clearance.verdict}.` }))}>
                Load Sample Workspace (Demo Facts)
              </LoadingButton>
            </Box>
          </Stack>
        </SectionMessage>
      )}

      {clearance && clearance.source === 'cache' && (
        <SectionMessage appearance="warning" title="Using cached policies">
          <Text>Confluence could not be reached, so this audit used the last compiled copy of each policy.</Text>
        </SectionMessage>
      )}

      {/* 3. Findings */}
      {clearance && open.length > 0 && <FindingsTable findings={open} />}
      {clearance && open.length === 0 && (
        <SectionMessage appearance="success" title="No conflicts found">
          <Text>{`${passing.length === 1 ? "The only rule" : `All ${passing.length} rules`} passed against the current Confluence policies.`}</Text>
        </SectionMessage>
      )}
      {clearance && passing.length > 0 && (
        <Box>
          <Button appearance="subtle" onClick={() => setShowPassing(!showPassing)}>
            {showPassing ? 'Hide passing rules' : `Show ${plural(passing.length, "passing rule")}`}
          </Button>
        </Box>
      )}
      {showPassing && passing.length > 0 && <FindingsTable findings={passing} />}

      {/* 4. Action bar */}
      {clearance && (
        <Inline space="space.100" shouldWrap>
          <LoadingButton isDisabled={pendingFixes.length === 0} isLoading={busy === 'createFixTasks'} onClick={() => run('createFixTasks', {}, (r) => ({ appearance: 'success', title: r.mode === 'checklist' ? 'Fix checklist posted' : 'Fix tasks created', text: r.message || (r.mode === 'checklist' ? 'Sub-tasks and Tasks are not available in this project, so a checklist comment was posted instead.' : `Created ${r.created.map((c) => c.key).join(', ')} as ${r.mode === 'subtask' ? 'sub-tasks' : 'linked tasks'}.`) }))}>
            {`Create Fix Sub-tasks${pendingFixes.length ? ` (${pendingFixes.length})` : ''}`}
          </LoadingButton>
          <LoadingButton isLoading={busy === 'postReceipt'} onClick={() => run('postReceipt', {}, (r) => ({ appearance: 'success', title: 'Audit receipt posted', text: `Comment added at ${formatTime(r.receiptPostedAt)} with policy versions and SHA-256 rule hashes.` }))}>
            Post Audit Receipt
          </LoadingButton>
          {rovoEnabled && (
            <Button onClick={() => rovo.open({ type: 'forge', agentKey: 'vera-agent', agentName: 'Vera.', prompt: `Explain the launch gate result for ${state.issueKey} and cite the Confluence policy versions.` })}>
              Ask Vera in Rovo
            </Button>
          )}
        </Inline>
      )}
      {clearance && <Text size="small">{`Last audited ${formatTime(clearance.auditedAt)}${clearance.receiptPostedAt ? ` · receipt posted ${formatTime(clearance.receiptPostedAt)}` : ''}`}</Text>}

      {/* 5. Launch facts editor */}
      <Box>
        <Button appearance="subtle" onClick={() => setShowFacts(!showFacts)}>
          {showFacts ? 'Hide launch facts' : 'Edit launch facts'}
        </Button>
      </Box>
      {showFacts && (
        <Box xcss={cardStyle}>
          <Stack space="space.200">
            <Stack space="space.050">
              <Heading size="xsmall">Policy packs that apply to this launch</Heading>
              {policies.map((p) => (
                <Checkbox key={p.pageId} label={`${shortTitle(p.title)} (v${p.version}, ${p.ruleCount} rules)`} isChecked={packSelected(p.pageId)} onChange={(e) => togglePack(p.pageId, e.target.checked)} />
              ))}
            </Stack>
            {FACT_GROUPS.map((group) => (
              <Stack key={group.key} space="space.100">
                <Heading size="xsmall">{group.title}</Heading>
                {group.facts.map((fact) => (
                  <FactInput key={fact.field} fact={fact} value={draft[fact.field]} onChange={(v) => setDraft((d) => ({ ...d, [fact.field]: v }))} />
                ))}
              </Stack>
            ))}
            {state.extraFields.length > 0 && (
              <Stack space="space.100">
                <Heading size="xsmall">Other facts used by your Confluence policies</Heading>
                {state.extraFields.map((field) => (
                  <FactInput key={field} fact={{ field, label: field, type: 'text' }} value={draft[field]} onChange={(v) => setDraft((d) => ({ ...d, [field]: v }))} />
                ))}
              </Stack>
            )}
            <Box>
              <LoadingButton appearance="primary" isLoading={busy === 'saveFacts'} onClick={saveFacts}>
                Save & Audit
              </LoadingButton>
            </Box>
          </Stack>
        </Box>
      )}

      <Disclaimer />
      {rovoEnabled && <RovoNote />}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
