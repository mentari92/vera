import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { invoke, router, rovo } from '@forge/bridge';
import { FACT_GROUPS } from '../../../src/engine/fact-catalog.js';
import '../../shared/vera.css';

const VERDICT_META = {
  CLEARED: { label: 'Cleared', cls: 'cleared', arc: '#1f845a' },
  DRIFTED: { label: 'Drifted', cls: 'drifted', arc: '#e2b203' },
  BLOCKED: { label: 'Blocked', cls: 'blocked', arc: '#ae2e24' },
  NEEDS_DATA: { label: 'Needs data', cls: 'neutral', arc: '#626f86' },
  NOT_AUDITED: { label: 'Not audited', cls: 'neutral', arc: '#c1c7d0' }
};

const SEV_CLASS = { Blocker: 'blocked', High: 'drifted', Medium: 'info', Low: 'neutral' };

const shortTitle = (title) => String(title || '').replace(/^Vera\. Policy: /, '');
const packName = (title) => shortTitle(title).split(/[\s,]/)[0];
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const formatTime = (iso) => {
  if (!iso) return 'never';
  try { return new Date(iso).toLocaleString(); } catch { return iso; }
};

const openLink = (url) => (e) => {
  e.preventDefault();
  if (url) router.open(url);
};

const ConfidenceRing = ({ score, verdict }) => {
  const pct = typeof score === 'number' ? Math.max(0, Math.min(100, score)) : 0;
  const r = 24;
  const circ = 2 * Math.PI * r;
  const dash = (pct / 100) * circ;
  const meta = VERDICT_META[verdict || 'NOT_AUDITED'] || VERDICT_META.NOT_AUDITED;
  return (
    <div className="vera-ring-wrap" aria-label={`Launch Confidence ${typeof score === 'number' ? `${score} out of 100` : 'not audited'}`}>
      <svg viewBox="0 0 60 60">
        <circle cx="30" cy="30" r={r} fill="none" stroke="#e4e6ea" strokeWidth="5.5" />
        <circle
          cx="30"
          cy="30"
          r={r}
          fill="none"
          stroke={meta.arc}
          strokeWidth="5.5"
          strokeLinecap="round"
          strokeDasharray={`${dash} ${circ}`}
        />
      </svg>
      <div className="vera-ring-text">
        <span className="vera-ring-num">{typeof score === 'number' ? score : '--'}</span>
        <span className="vera-ring-denom">/100</span>
      </div>
    </div>
  );
};

const parseDiffVisual = (d) => {
  const m = String(d.summary || '').match(/^([A-Z]+-\d+):\s*(.+?)\s+from\s+([^\s]+)\s+to\s+([^\s]+)(?:\s+in\s+(.+))?$/i);
  if (!m) return null;
  return { ruleId: m[1], action: m[2], oldVal: m[3], newVal: m[4], policyRef: m[5] || '' };
};

const FindingStatusPill = ({ finding }) => {
  if (finding.status === 'PASS') return <span className="vera-pill cleared">Pass</span>;
  if (finding.status === 'NOT_ASSESSED') return <span className="vera-pill neutral">Not assessed</span>;
  return <span className={`vera-pill ${finding.blocking ? 'blocked' : 'info'}`}>{finding.blocking ? 'Conflict' : 'Advisory'}</span>;
};

const FindingsTable = ({ findings }) => (
  <div className="vera-table-wrap">
    <table className="vera-table">
      <thead>
        <tr>
          <th style={{ width: 112 }}>Severity</th>
          <th>Rule &amp; Evidence</th>
          <th style={{ width: 220 }}>Source Policy</th>
          <th style={{ width: 92 }}>Owner</th>
        </tr>
      </thead>
      <tbody>
        {findings.map((f) => (
          <tr key={f.ruleId}>
            <td>
              <div className="vera-sev-stack">
                <span className={`vera-pill ${SEV_CLASS[f.severity] || 'neutral'}`}>{f.severity}</span>
                <FindingStatusPill finding={f} />
              </div>
            </td>
            <td>
              <div>
                <span className="vera-rule-id">{f.ruleId}</span>
                <span className="vera-rule-field">{f.field}</span>
              </div>
              <div className="vera-rule-msg">{f.message}</div>
            </td>
            <td>
              <a href={f.versionUrl || '#'} onClick={openLink(f.versionUrl)}>
                {`${shortTitle(f.pageTitle)} v${f.pageVersion}`}
              </a>
              {f.rowSha256 ? <span className="vera-hash-tag">{`sha256: ${String(f.rowSha256).slice(0, 10)}`}</span> : null}
            </td>
            <td style={{ fontWeight: 500 }}>{f.owner || 'Unassigned'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

const FactInput = ({ fact, value, onChange }) => {
  const id = `fact-${fact.field}`;
  if (fact.type === 'yesno') {
    const val = String(value || '').toLowerCase();
    return (
      <div className="vera-field">
        <label htmlFor={id}>{fact.label}</label>
        <select id={id} className="vera-select" value={val} onChange={(e) => onChange(e.target.value)}>
          <option value="">Not set</option>
          <option value="yes">Yes</option>
          <option value="no">No</option>
        </select>
      </div>
    );
  }
  if (fact.type === 'longtext') {
    return (
      <div className="vera-field full">
        <label htmlFor={id}>{fact.label}</label>
        <textarea id={id} className="vera-textarea" rows={2} value={value || ''} onChange={(e) => onChange(e.target.value)} />
      </div>
    );
  }
  return (
    <div className="vera-field">
      <label htmlFor={id}>{fact.label}</label>
      <input
        id={id}
        className="vera-input"
        type="text"
        value={value || ''}
        placeholder={fact.type === 'url' ? 'https://' : ''}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
};

const PanelApp = () => {
  const [state, setState] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [busy, setBusy] = useState(null);
  const [notice, setNotice] = useState(null);
  const [showFacts, setShowFacts] = useState(false);
  const [showPassing, setShowPassing] = useState(false);
  const [draft, setDraft] = useState({});
  const [draftPacks, setDraftPacks] = useState(null);
  const [rovoEnabled, setRovoEnabled] = useState(false);

  const load = async () => {
    try {
      const result = await invoke('getIssueState');
      if (result && result.error) {
        setLoadError(result.error);
        return;
      }
      setLoadError(null);
      setState(result);
      setDraft((result.facts && result.facts.values) || {});
      setDraftPacks((result.facts && result.facts.packs) || null);
    } catch (err) {
      setLoadError(err.message || String(err));
    }
  };

  useEffect(() => {
    load();
    rovo.isEnabled().then((v) => setRovoEnabled(Boolean(v))).catch(() => setRovoEnabled(false));
  }, []);

  const run = async (name, payload, describe) => {
    setBusy(name);
    setNotice(null);
    try {
      const result = await invoke(name, payload);
      if (result && result.error) {
        setNotice({ cls: 'error', title: 'Action failed', text: result.error });
      } else if (describe) {
        setNotice(describe(result));
      }
      await load();
    } catch (err) {
      setNotice({ cls: 'error', title: 'Action failed', text: err.message || String(err) });
    } finally {
      setBusy(null);
    }
  };

  if (loadError) {
    return (
      <div className="vera-root">
        <div className="vera-callout error">
          <div className="vera-callout-title">Vera. could not load</div>
          <div className="vera-callout-body">{loadError}</div>
          <div><button type="button" className="vera-btn" onClick={load}>Try again</button></div>
        </div>
      </div>
    );
  }

  if (!state) {
    return (
      <div className="vera-loading">
        <span className="vera-spinner" />
        <span>Loading Vera. Launch Gate...</span>
      </div>
    );
  }

  const { confluence, policies, clearance } = state;

  if (!confluence.connected && policies.length === 0) {
    return (
      <div className="vera-root">
        <div className="vera-callout drifted">
          <div className="vera-callout-title">Setup status: Jira Connected · Confluence Not Connected</div>
          <div className="vera-callout-body">{confluence.reason}</div>
          <div className="vera-callout-body">A site admin can add the Confluence part from the app installation, then reload this issue.</div>
        </div>
        <div className="vera-footer">
          <span>Flags conflicts against your Confluence policies. Vera. does not certify legal compliance.</span>
        </div>
      </div>
    );
  }

  if (policies.length === 0) {
    return (
      <div className="vera-root">
        {notice && (
          <div className={`vera-callout ${notice.cls}`}>
            <div className="vera-callout-title">{notice.title}</div>
            <div className="vera-callout-body">{notice.text}</div>
          </div>
        )}
        <div className="vera-callout info">
          <div className="vera-callout-title">Setup status: Jira Connected · Confluence Connected · 0 Policies</div>
          <div className="vera-callout-body">
            Vera. turns Confluence policy tables into a launch gate. No page labeled vera-policy exists yet. Load the sample workspace to create 3 editable policy pages in your first Confluence space and fill this issue with demo launch facts.
          </div>
          <div style={{ marginTop: 4 }}>
            <button
              type="button"
              className="vera-btn primary"
              disabled={Boolean(busy)}
              onClick={() => run('loadSampleWorkspace', {}, (r) => ({
                cls: 'success',
                title: 'Sample workspace ready',
                text: `${r.pages.length} policy pages in space "${r.space.name}" (${r.pages.map((p) => p.action).join(', ')}). Demo facts saved and audited.`
              }))}
            >
              {busy === 'loadSampleWorkspace' ? 'Loading workspace...' : 'Load Sample Workspace (3 Policy Packs + Demo Facts)'}
            </button>
          </div>
        </div>
        <div className="vera-footer">
          <span>Flags conflicts against your Confluence policies. Vera. does not certify legal compliance.</span>
        </div>
      </div>
    );
  }

  const verdict = clearance ? clearance.verdict : 'NOT_AUDITED';
  const vMeta = VERDICT_META[verdict] || VERDICT_META.NOT_AUDITED;
  const findings = clearance ? clearance.findings || [] : [];
  const open = findings.filter((f) => f.status !== 'PASS');
  const passing = findings.filter((f) => f.status === 'PASS');
  const conflicts = findings.filter((f) => f.status === 'FAIL');
  const pendingFixes = conflicts.filter((f) => !(clearance.fixTasks || {})[f.ruleId]);
  const versions = clearance ? clearance.policies || [] : [];
  const driftedPageIds = new Set((clearance && clearance.driftDiffs ? clearance.driftDiffs : []).map((d) => d.pageId).filter(Boolean));

  const saveFacts = () =>
    run('saveFacts', { values: draft, packs: draftPacks }, (r) => ({
      cls: 'success',
      title: 'Launch facts saved',
      text: `Audit result: ${r.clearance.verdict} with Launch Confidence ${r.clearance.score}/100.`
    }));

  const togglePack = (pageId, checked) => {
    const current = draftPacks || policies.map((p) => p.pageId);
    const next = checked ? [...new Set([...current, pageId])] : current.filter((id) => id !== pageId);
    setDraftPacks(next.length === policies.length ? null : next);
  };
  const packSelected = (pageId) => !draftPacks || draftPacks.includes(pageId);

  const summaryBits = clearance
    ? [
        `Launch Confidence ${clearance.score}/100`,
        conflicts.length > 0 ? plural(conflicts.length, 'conflict') : '0 conflicts',
        plural(passing.length, 'passing rule')
      ].join(' · ')
    : `${policies.length} Confluence policy pages connected`;

  return (
    <div className="vera-root">
      {/* 1. Gate Header Card */}
      <div className="vera-gate-hero">
        <div className="vera-gate-left">
          <ConfidenceRing score={clearance ? clearance.score : null} verdict={verdict} />
          <div className="vera-gate-meta">
            <div className="vera-gate-headline">
              <span className={`vera-pill ${vMeta.cls}`}>{vMeta.label}</span>
              <span>{summaryBits}</span>
            </div>
            {versions.length > 0 && (
              <div className="vera-gate-chips">
                {versions.map((p) => (
                  <span key={p.pageId} className={`vera-chip ${driftedPageIds.has(p.pageId) ? 'drifted' : ''}`}>
                    {`${packName(p.title)} policy v${p.version}`}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
        <button
          type="button"
          className="vera-btn primary"
          disabled={Boolean(busy)}
          onClick={() => run('runAudit', {}, (r) => ({
            cls: r.clearance.verdict === 'CLEARED' ? 'success' : 'drifted',
            title: `Audit complete: ${r.clearance.verdict}`,
            text: `${plural(r.clearance.counts.conflicts, 'conflict')}, ${r.clearance.counts.notAssessed} not assessed, ${r.clearance.counts.passed} passed.`
          }))}
        >
          {busy === 'runAudit' ? 'Auditing...' : (clearance ? 'Re-audit' : 'Run Audit')}
        </button>
      </div>

      {notice && (
        <div className={`vera-callout ${notice.cls}`}>
          <div className="vera-callout-title">{notice.title}</div>
          <div className="vera-callout-body">{notice.text}</div>
        </div>
      )}

      {/* 2. Policy Drift Banner */}
      {verdict === 'DRIFTED' && (
        <div className="vera-callout drifted">
          <div className="vera-callout-head">
            <span className="vera-callout-title">Policy Drift: this launch was cleared against rules that have changed</span>
            {clearance.driftDiffs && clearance.driftDiffs[0] && clearance.driftDiffs[0].pageUrl ? (
              <a
                href={clearance.driftDiffs[0].pageUrl}
                onClick={openLink(clearance.driftDiffs[0].pageUrl)}
                style={{ fontSize: 12, fontWeight: 600 }}
              >
                Open Confluence policy
              </a>
            ) : null}
          </div>
          {(clearance.driftDiffs || []).map((d) => {
            const parsed = parseDiffVisual(d);
            if (!parsed) {
              return (
                <div key={`${d.ruleId}-${d.type}`} className="vera-diff-row">
                  <span className="vera-diff-rule">{d.ruleId}</span>
                  <span style={{ fontWeight: 600, fontSize: 12 }}>{d.summary}</span>
                </div>
              );
            }
            return (
              <div key={`${d.ruleId}-${d.type}`} className="vera-diff-row">
                <span className="vera-diff-rule">{parsed.ruleId}</span>
                <span style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>{parsed.action}</span>
                <span className="vera-diff-old">{parsed.oldVal}</span>
                <span style={{ fontWeight: 700, color: 'var(--state-drifted)' }}>to</span>
                <span className="vera-diff-new">{parsed.newVal}</span>
                {parsed.policyRef ? <span className="vera-mono" style={{ fontSize: 11, color: 'var(--ink-secondary)' }}>{`in ${parsed.policyRef}`}</span> : null}
              </div>
            );
          })}
          <div className="vera-callout-body">
            {`Cleared on ${formatTime(clearance.clearedAt)}. Re-audit after fixing the launch, or update the facts if the new rule is already met.`}
          </div>
        </div>
      )}

      {!clearance && (
        <div className="vera-callout info">
          <div className="vera-callout-title">Not audited yet</div>
          <div className="vera-callout-body">
            {`${policies.length} Confluence policy pages are connected. Fill in the launch facts below and run the audit, or load the demo facts to try the gate end to end.`}
          </div>
          <div>
            <button
              type="button"
              className="vera-btn"
              disabled={Boolean(busy)}
              onClick={() => run('loadSampleWorkspace', {}, (r) => ({
                cls: 'success',
                title: 'Demo facts loaded',
                text: `Sample policy pages in space "${r.space.name}" (${r.pages.map((p) => p.action).join(', ')}). Audit result: ${r.clearance.verdict}.`
              }))}
            >
              {busy === 'loadSampleWorkspace' ? 'Loading...' : 'Load Sample Workspace (Demo Facts)'}
            </button>
          </div>
        </div>
      )}

      {clearance && clearance.source === 'cache' && (
        <div className="vera-callout drifted">
          <div className="vera-callout-title">Using cached policies</div>
          <div className="vera-callout-body">Confluence could not be reached, so this audit used the last compiled copy of each policy.</div>
        </div>
      )}

      {/* 3. Findings */}
      {clearance && open.length > 0 && <FindingsTable findings={open} />}
      {clearance && open.length === 0 && (
        <div className="vera-callout success">
          <div className="vera-callout-title">No conflicts found</div>
          <div className="vera-callout-body">
            {`${passing.length === 1 ? 'The only rule' : `All ${passing.length} rules`} passed against the current Confluence policies.`}
          </div>
        </div>
      )}

      {/* 4. Action Bar */}
      <div className="vera-action-bar">
        <div className="vera-action-group">
          {clearance && (
            <>
              <button
                type="button"
                className="vera-btn"
                disabled={pendingFixes.length === 0 || Boolean(busy)}
                onClick={() => run('createFixTasks', {}, (r) => ({
                  cls: 'success',
                  title: r.mode === 'checklist' ? 'Fix checklist posted' : 'Fix tasks created',
                  text: r.message || (r.mode === 'checklist'
                    ? 'Sub-tasks and Tasks are not available in this project, so a checklist comment was posted instead.'
                    : `Created ${r.created.map((c) => c.key).join(', ')} as ${r.mode === 'subtask' ? 'sub-tasks' : 'linked tasks'}.`)
                }))}
              >
                {busy === 'createFixTasks' ? 'Creating...' : `Create Fix Sub-tasks${pendingFixes.length ? ` (${pendingFixes.length})` : ''}`}
              </button>
              <button
                type="button"
                className="vera-btn"
                disabled={Boolean(busy)}
                onClick={() => run('postReceipt', {}, (r) => ({
                  cls: 'success',
                  title: 'Audit receipt posted',
                  text: `Comment added at ${formatTime(r.receiptPostedAt)} with policy versions and SHA-256 rule hashes.`
                }))}
              >
                {busy === 'postReceipt' ? 'Posting...' : 'Post Audit Receipt'}
              </button>
              {rovoEnabled && (
                <button
                  type="button"
                  className="vera-btn rovo"
                  onClick={() => rovo.open({
                    type: 'forge',
                    agentKey: 'vera-agent',
                    agentName: 'Vera.',
                    prompt: `Explain the launch gate result for ${state.issueKey} and cite the Confluence policy versions.`
                  })}
                >
                  Ask Vera in Rovo
                </button>
              )}
            </>
          )}
        </div>
        <div className="vera-action-group">
          {clearance && passing.length > 0 && (
            <button type="button" className="vera-btn-link" onClick={() => setShowPassing(!showPassing)}>
              {showPassing ? 'Hide passing rules' : `Show ${plural(passing.length, 'passing rule')}`}
            </button>
          )}
          <button type="button" className="vera-btn-link accent" onClick={() => setShowFacts(!showFacts)}>
            {showFacts ? 'Hide launch facts' : 'Edit launch facts'}
          </button>
        </div>
      </div>

      {showPassing && passing.length > 0 && <FindingsTable findings={passing} />}

      {/* 5. Launch Facts Editor */}
      {showFacts && (
        <div className="vera-facts-card">
          <div>
            <h4 className="vera-facts-section-title">Policy packs that apply to this launch</h4>
            <div className="vera-check-list">
              {policies.map((p) => (
                <label key={p.pageId} className="vera-check-item">
                  <input
                    type="checkbox"
                    checked={packSelected(p.pageId)}
                    onChange={(e) => togglePack(p.pageId, e.target.checked)}
                  />
                  <span>{`${shortTitle(p.title)} (v${p.version}, ${p.ruleCount} rules)`}</span>
                </label>
              ))}
            </div>
          </div>
          {FACT_GROUPS.map((group) => (
            <div key={group.key}>
              <h4 className="vera-facts-section-title">{group.title}</h4>
              <div className="vera-facts-grid">
                {group.facts.map((fact) => (
                  <FactInput
                    key={fact.field}
                    fact={fact}
                    value={draft[fact.field]}
                    onChange={(v) => setDraft((d) => ({ ...d, [fact.field]: v }))}
                  />
                ))}
              </div>
            </div>
          ))}
          {state.extraFields && state.extraFields.length > 0 && (
            <div>
              <h4 className="vera-facts-section-title">Other facts used by your Confluence policies</h4>
              <div className="vera-facts-grid">
                {state.extraFields.map((field) => (
                  <FactInput
                    key={field}
                    fact={{ field, label: field, type: 'text' }}
                    value={draft[field]}
                    onChange={(v) => setDraft((d) => ({ ...d, [field]: v }))}
                  />
                ))}
              </div>
            </div>
          )}
          <div>
            <button type="button" className="vera-btn primary" disabled={Boolean(busy)} onClick={saveFacts}>
              {busy === 'saveFacts' ? 'Saving...' : 'Save & Audit'}
            </button>
          </div>
        </div>
      )}

      {/* 6. Footer */}
      <div className="vera-footer">
        <span className="vera-mono">
          {clearance
            ? `Last audited ${formatTime(clearance.auditedAt)}${clearance.receiptPostedAt ? ` · receipt posted ${formatTime(clearance.receiptPostedAt)}` : ''}`
            : 'Runs 100% on Atlassian Forge'}
        </span>
        <span>Flags conflicts against your Confluence policies. Vera. does not certify legal compliance.</span>
      </div>
    </div>
  );
};

createRoot(document.getElementById('root')).render(<PanelApp />);
