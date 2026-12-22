import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { invoke, router, rovo } from '@forge/bridge';
import { FACT_GROUPS } from '../../../src/engine/fact-catalog.js';
import '../../shared/vera.css';

const VERDICT_META = {
  CLEARED: { label: 'Cleared', obsLabel: 'LAUNCH CLEARED', cls: 'cleared', arc: '#a3e635', dot: '#a3e635' },
  DRIFTED: { label: 'Drifted', obsLabel: 'POLICY DRIFTED', cls: 'drifted', arc: '#f59e0b', dot: '#fbbf24' },
  BLOCKED: { label: 'Blocked', obsLabel: 'LAUNCH BLOCKED', cls: 'blocked', arc: '#e11d48', dot: '#fda4af' },
  NEEDS_DATA: { label: 'Needs data', obsLabel: 'NEEDS DATA', cls: 'neutral', arc: '#a68f7b', dot: '#d6c3b1' },
  NOT_AUDITED: { label: 'Not audited', obsLabel: 'NOT AUDITED', cls: 'neutral', arc: '#6b4935', dot: '#a68f7b' }
};

const SEV_CLASS = { Blocker: 'blocked', High: 'drifted', Medium: 'info', Low: 'neutral' };

const shortTitle = (title) => String(title || '').replace(/^Vera\. Policy: /, '');
const shortPackLabel = (title) => {
  const s = shortTitle(title);
  if (/web|seo/i.test(s)) return 'Web & SEO';
  if (/mobile|aso/i.test(s)) return 'Mobile & ASO';
  if (/ads|finance|legal|marketing/i.test(s)) return 'Ads & Finance';
  return s.split(/[\s,]/)[0] || 'Policy';
};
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
  const r = 29;
  const circ = 2 * Math.PI * r;
  const dash = (pct / 100) * circ;
  const meta = VERDICT_META[verdict || 'NOT_AUDITED'] || VERDICT_META.NOT_AUDITED;
  return (
    <div className="vera-ring-wrap" aria-label={`Launch Confidence ${typeof score === 'number' ? `${score} out of 100` : 'not audited'}`}>
      <svg viewBox="0 0 72 72">
        <circle cx="36" cy="36" r={r} fill="none" stroke="#3b271d" strokeWidth="6" />
        <circle
          cx="36"
          cy="36"
          r={r}
          fill="none"
          stroke={meta.arc}
          strokeWidth="6"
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

const extractNumber = (val) => {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  const m = String(val || '').match(/-?\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : null;
};

const buildNumericRuler = (parsed, finding) => {
  if (!parsed) return null;
  const oldNum = extractNumber(parsed.oldVal);
  const newNum = extractNumber(parsed.newVal);
  if (oldNum === null || newNum === null || oldNum <= 0 || newNum <= 0) return null;
  let ticketNum = null;
  if (finding && finding.actual !== undefined && finding.actual !== null) {
    ticketNum = extractNumber(finding.actual);
  }
  if (ticketNum === null && finding && finding.message) {
    const tm = String(finding.message).match(/Ticket:\s*(-?\d+(?:\.\d+)?)/i);
    if (tm) ticketNum = Number(tm[1]);
  }
  if (ticketNum === null) return null;
  const isPct = finding && /pct|percent|discount/i.test(String(finding.field || ''));
  const unit = isPct ? '%' : '';
  const maxVal = Math.max(oldNum, newNum, ticketNum);
  const scaleMax = Math.max(10, Math.ceil((maxVal * 1.45) / 10) * 10);
  const safeEnd = Math.min(newNum, ticketNum);
  const breachEnd = Math.max(newNum, ticketNum);
  const safePct = Math.max(0, Math.min(100, (safeEnd / scaleMax) * 100));
  const breachPct = Math.max(0, Math.min(100 - safePct, ((breachEnd - safeEnd) / scaleMax) * 100));
  const oldZonePct = oldNum > breachEnd
    ? Math.max(0, Math.min(100 - safePct - breachPct, ((oldNum - breachEnd) / scaleMax) * 100))
    : 0;
  const delta = Math.round((ticketNum - newNum) * 100) / 100;
  return { oldNum, newNum, ticketNum, unit, scaleMax, safePct, breachPct, oldZonePct, delta };
};

const FindingStatusPill = ({ finding }) => {
  if (finding.status === 'PASS') return <span className="vera-pill cleared"><span className="vera-pill-dot" />Pass</span>;
  if (finding.status === 'NOT_ASSESSED') return <span className="vera-pill neutral">Not assessed</span>;
  return <span className={`vera-pill ${finding.blocking ? 'conflict' : 'info'}`}>{finding.blocking ? 'Conflict' : 'Advisory'}</span>;
};

const FindingsTable = ({ findings }) => (
  <div className="vera-table-wrap">
    <table className="vera-table">
      <thead>
        <tr>
          <th style={{ width: 114 }}>Severity</th>
          <th>Rule &amp; Evidence</th>
          <th style={{ width: 230 }}>Source Policy</th>
          <th style={{ width: 96 }}>Owner</th>
        </tr>
      </thead>
      <tbody>
        {findings.map((f) => (
          <tr key={f.ruleId}>
            <td>
              <div className="vera-sev-stack">
                <span className={`vera-pill ${SEV_CLASS[f.severity] || 'neutral'}`}>
                  {f.severity === 'Blocker' ? <span className="vera-pill-dot" /> : null}
                  {f.severity}
                </span>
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
              <a href={f.versionUrl || '#'} onClick={openLink(f.versionUrl)} style={{ fontWeight: 600 }}>
                {`${shortTitle(f.pageTitle)} v${f.pageVersion}`}
              </a>
              {f.rowSha256 ? <span className="vera-hash-tag">{`row sha256: ${String(f.rowSha256).slice(0, 10)}`}</span> : null}
            </td>
            <td><span className="vera-owner-pill">{f.owner || 'Unassigned'}</span></td>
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
        <div className="vera-obs-deck">
          <div className="vera-obs-top">
            <div className="vera-obs-meta">
              <div className="vera-obs-pills">
                <span className="vera-obs-pill cleared"><span className="vera-pill-dot" style={{ background: '#10b981' }} />RUNS ON ATLASSIAN</span>
                <span className="vera-obs-pill">0 POLICIES CONNECTED</span>
              </div>
              <div className="vera-obs-title">Connect Confluence policy tables to activate Vera.</div>
              <div className="vera-obs-sub">
                No page labeled vera-policy exists yet. Load the sample workspace to create 3 editable Confluence policy packs and audit demo facts.
              </div>
            </div>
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
              {busy === 'loadSampleWorkspace' ? 'Loading workspace...' : 'Load Sample Workspace'}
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
  const driftDiffs = (clearance && clearance.driftDiffs) || [];
  const driftedPageIds = new Set(driftDiffs.map((d) => d.pageId).filter(Boolean));

  // Build deduplicated domain pack coverage strip (by label, prioritizing drifted/higher version)
  const packMap = new Map();
  versions.forEach((p) => {
    const label = shortPackLabel(p.title);
    const packFindings = findings.filter((f) => f.pageId === p.pageId);
    const passCount = packFindings.filter((f) => f.status === 'PASS').length;
    const failCount = packFindings.filter((f) => f.status === 'FAIL').length;
    const totalCount = packFindings.length;
    const isDrifted = driftedPageIds.has(p.pageId);
    const existing = packMap.get(label);
    if (!existing || isDrifted || (p.version || 0) > (existing.version || 0)) {
      packMap.set(label, {
        pageId: p.pageId,
        label,
        version: p.version,
        passCount,
        failCount,
        totalCount,
        isDrifted
      });
    }
  });
  const domainPacks = Array.from(packMap.values());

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

  const primaryDrift = driftDiffs[0] || null;
  const primaryFinding = primaryDrift ? findings.find((f) => f.ruleId === primaryDrift.ruleId) : null;
  const primaryParsed = primaryDrift ? parseDiffVisual(primaryDrift) : null;
  const primaryRuler = buildNumericRuler(primaryParsed, primaryFinding);

  return (
    <div className="vera-root">
      {/* 1. Pure Obsidian Telemetry Header */}
      <div className="vera-obs-deck">
        <div className="vera-obs-top">
          <div className="vera-obs-hero-left">
            <ConfidenceRing score={clearance ? clearance.score : null} verdict={verdict} />
            <div className="vera-obs-meta">
              <div className="vera-obs-pills">
                <span className={`vera-obs-pill ${vMeta.cls}`}>
                  <span className="vera-pill-dot" style={{ background: vMeta.dot }} />
                  {vMeta.obsLabel}
                </span>
                <span className="vera-obs-pill cleared">
                  <span className="vera-pill-dot" style={{ background: '#a3e635' }} />
                  RUNS ON ATLASSIAN
                </span>
                {verdict === 'DRIFTED' && primaryDrift && primaryDrift.newVersion ? (
                  <span className="vera-obs-pill">
                    {`PINNED v${Math.max(1, primaryDrift.newVersion - 1)} -> v${primaryDrift.newVersion}`}
                  </span>
                ) : null}
              </div>
              <div className="vera-obs-headline-row">
                <span className="vera-obs-title">
                  {clearance ? `Launch Confidence ${clearance.score}/100` : 'Vera. Launch Gate'}
                </span>
                <span className="vera-obs-sub">
                  {clearance
                    ? `${conflicts.length > 0 ? plural(conflicts.length, 'blocker conflict') : '0 conflicts'} · ${passing.length} of ${findings.length} rules passing`
                    : `${policies.length} Confluence policy pages connected`}
                </span>
              </div>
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
            {busy === 'runAudit' ? 'Auditing...' : (clearance ? 'Re-audit now' : 'Run Audit')}
          </button>
        </div>

        {domainPacks.length > 0 && (
          <>
            <div className="vera-obs-divider" />
            <div className="vera-pack-grid">
              {domainPacks.map((pk) => {
                const hasFail = pk.failCount > 0;
                const isWeb = /web|seo/i.test(pk.label);
                const isMob = /mobile|aso/i.test(pk.label);
                const themeCls = pk.isDrifted || hasFail ? 'pack-ruby' : (isWeb ? 'pack-wood' : (isMob ? 'pack-earth' : 'pack-wood'));
                const dotColor = pk.isDrifted || hasFail ? '#fda4af' : (isMob ? '#fbbf24' : '#a3e635');
                const statCls = pk.isDrifted || hasFail ? 'warn' : (isMob ? 'earth' : 'ok');
                const statText = pk.totalCount > 0
                  ? (hasFail ? `${pk.passCount}/${pk.totalCount} · ${plural(pk.failCount, 'breach')}` : `${pk.passCount}/${pk.totalCount} passing`)
                  : 'synced';
                return (
                  <div key={pk.pageId} className={`vera-pack-pill ${themeCls}`}>
                    <div className="vera-pack-left">
                      <span className="vera-pill-dot" style={{ background: dotColor }} />
                      <span className="vera-pack-name">{pk.label}</span>
                    </div>
                    <div className="vera-pack-right">
                      <span className={`vera-pack-stat ${statCls}`}>{statText}</span>
                      <span className="vera-pack-ver">{`v${pk.version}`}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {notice && (
        <div className={`vera-callout ${notice.cls}`}>
          <div className="vera-callout-title">{notice.title}</div>
          <div className="vera-callout-body">{notice.text}</div>
        </div>
      )}

      {/* 2. Data-Driven Policy Drift & Visual Threshold Breach Card */}
      {verdict === 'DRIFTED' && (
        <div className="vera-breach-card">
          <div className="vera-breach-head">
            <div className="vera-breach-head-l">
              {primaryDrift ? <span className="vera-rule-badge-dark">{primaryDrift.ruleId}</span> : null}
              <span className="vera-breach-headline">
                {primaryFinding && primaryDrift && primaryDrift.newVersion
                  ? `${primaryFinding.field} · Cleared under Policy v${Math.max(1, primaryDrift.newVersion - 1)}, breached by Policy v${primaryDrift.newVersion}`
                  : 'Policy Drift: this launch was cleared against rules that have changed'}
              </span>
            </div>
            {primaryDrift && primaryDrift.pageUrl ? (
              <a
                href={primaryDrift.pageUrl}
                onClick={openLink(primaryDrift.pageUrl)}
                style={{ fontSize: 12, fontWeight: 600 }}
              >
                {`Open Confluence Policy${primaryDrift.newVersion ? ` v${primaryDrift.newVersion}` : ''} ↗`}
              </a>
            ) : null}
          </div>

          {primaryRuler ? (
            <div className="vera-ruler-box">
              <div className="vera-ruler-top">
                <span className="vera-ruler-label">
                  {`POLICY THRESHOLD SCALE (0${primaryRuler.unit} TO ${primaryRuler.scaleMax}${primaryRuler.unit})`}
                </span>
                {primaryRuler.delta > 0 ? (
                  <span className="vera-pill blocked">
                    {`+${primaryRuler.delta}${primaryRuler.unit} OVER NEW LIMIT`}
                  </span>
                ) : null}
              </div>
              <div className="vera-ruler-track" role="img" aria-label={`Policy cap lowered from ${primaryRuler.oldNum} to ${primaryRuler.newNum}; ticket value is ${primaryRuler.ticketNum}`}>
                <div className="vera-ruler-seg safe" style={{ width: `${primaryRuler.safePct}%` }} />
                {primaryRuler.breachPct > 0 ? (
                  <div className="vera-ruler-seg breach" style={{ width: `${primaryRuler.breachPct}%` }} />
                ) : null}
                {primaryRuler.oldZonePct > 0 ? (
                  <div className="vera-ruler-seg oldcap" style={{ width: `${primaryRuler.oldZonePct}%` }} />
                ) : null}
              </div>
              <div className="vera-ruler-legend">
                <div className="vera-ruler-badges">
                  <span className="vera-pill blocked">
                    <span className="vera-pill-dot" />
                    {`NEW CAP${primaryDrift.newVersion ? ` v${primaryDrift.newVersion}` : ''}: max ${primaryRuler.newNum}${primaryRuler.unit}`}
                  </span>
                  <span className="vera-ticket-solid">
                    {`THIS TICKET: ${primaryRuler.ticketNum}${primaryRuler.unit}`}
                  </span>
                  <span className="vera-oldcap-badge">
                    {`OLD CAP${primaryDrift.newVersion ? ` v${Math.max(1, primaryDrift.newVersion - 1)}` : ''}: ${primaryRuler.oldNum}${primaryRuler.unit}`}
                  </span>
                </div>
                <span className="vera-mono" style={{ fontSize: 10.5, color: 'var(--ink-muted)' }}>
                  {`Cleared ${formatTime(clearance.clearedAt)}`}
                </span>
              </div>
            </div>
          ) : (
            driftDiffs.map((d) => {
              const parsed = parseDiffVisual(d);
              if (!parsed) {
                return (
                  <div key={`${d.ruleId}-${d.type}`} className="vera-diff-row">
                    <span className="vera-rule-badge-dark">{d.ruleId}</span>
                    <span style={{ fontWeight: 600, fontSize: 12 }}>{d.summary}</span>
                  </div>
                );
              }
              return (
                <div key={`${d.ruleId}-${d.type}`} className="vera-diff-row">
                  <span className="vera-rule-badge-dark">{parsed.ruleId}</span>
                  <span style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>{parsed.action}</span>
                  <span className="vera-diff-old">{parsed.oldVal}</span>
                  <span style={{ fontWeight: 700, color: 'var(--state-drifted)' }}>to</span>
                  <span className="vera-diff-new">{parsed.newVal}</span>
                  {parsed.policyRef ? <span className="vera-mono" style={{ fontSize: 11, color: 'var(--ink-secondary)' }}>{`in ${parsed.policyRef}`}</span> : null}
                </div>
              );
            })
          )}

          <div className="vera-prov-row">
            <div className="vera-prov-chain">
              <span style={{ fontWeight: 700 }}>PROVENANCE:</span>
              <span className="vera-prov-node amber">
                {`Confluence${primaryDrift && primaryDrift.newVersion ? ` v${primaryDrift.newVersion}` : ''}`}
              </span>
              <span>-&gt;</span>
              <span className="vera-prov-node">
                {primaryFinding && primaryFinding.rowSha256
                  ? `sha256:${String(primaryFinding.rowSha256).slice(0, 8)}`
                  : 'sha256:pinned'}
              </span>
              <span>-&gt;</span>
              <span className="vera-prov-node">
                {`Jira ${state.issueKey}${primaryDrift && primaryDrift.newVersion ? ` (pinned v${Math.max(1, primaryDrift.newVersion - 1)})` : ''}`}
              </span>
            </div>
            <span>Async Forge queue · 0 external egress</span>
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

      {/* 3. Findings Ledger */}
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
                  <span className="vera-rovo-dot" />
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
