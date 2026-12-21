import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { invoke, router } from '@forge/bridge';
import '../../shared/vera.css';

const FILTERS = ['ALL', 'DRIFTED', 'BLOCKED', 'CLEARED', 'NEEDS_DATA'];
const FILTER_LABEL = { ALL: 'All', DRIFTED: 'Drifted', BLOCKED: 'Blocked', CLEARED: 'Cleared', NEEDS_DATA: 'Needs data' };
const VERDICT_CLS = { CLEARED: 'cleared', DRIFTED: 'drifted', BLOCKED: 'blocked', NEEDS_DATA: 'neutral' };
const VERDICT_BAR = { CLEARED: '#1f845a', DRIFTED: '#e2b203', BLOCKED: '#ae2e24', NEEDS_DATA: '#626f86' };

const shortTitle = (title) => String(title || '').replace(/^Vera\. Policy: /, '');
const formatTime = (iso) => {
  if (!iso) return 'never';
  try { return new Date(iso).toLocaleString(); } catch { return iso; }
};
const openLink = (url) => (e) => {
  e.preventDefault();
  if (url) router.open(url);
};

const ConsoleApp = () => {
  const [state, setState] = useState(null);
  const [error, setError] = useState(null);
  const [filter, setFilter] = useState('ALL');
  const [spaceId, setSpaceId] = useState('');
  const [busy, setBusy] = useState(null);
  const [notice, setNotice] = useState(null);

  const load = async () => {
    try {
      const result = await invoke('getConsoleState');
      if (result && result.error) {
        setError(result.error);
        return;
      }
      setError(null);
      setState(result);
    } catch (err) {
      setError(err.message || String(err));
    }
  };

  useEffect(() => {
    load();
  }, []);

  const seed = async (reset) => {
    setBusy(reset ? 'reset' : 'seed');
    setNotice(null);
    try {
      const result = await invoke('seedSamples', { spaceId: spaceId || undefined, reset });
      if (result && result.error) {
        setNotice({ cls: 'error', title: 'Seeding failed', text: result.error });
      } else {
        setNotice({
          cls: 'success',
          title: reset ? 'Sample packs reset' : 'Sample packs ready',
          text: `Space "${result.space.name}": ${result.pages.map((p) => `${shortTitle(p.title)} (${p.action})`).join(', ')}.`
        });
      }
      await load();
    } catch (err) {
      setNotice({ cls: 'error', title: 'Seeding failed', text: err.message || String(err) });
    } finally {
      setBusy(null);
    }
  };

  if (error) {
    return (
      <div className="vera-root vera-console">
        <div className="vera-callout error">
          <div className="vera-callout-title">Vera. Console could not load</div>
          <div className="vera-callout-body">{error}</div>
          <div><button type="button" className="vera-btn" onClick={load}>Try again</button></div>
        </div>
      </div>
    );
  }

  if (!state) {
    return (
      <div className="vera-root vera-console">
        <div className="vera-loading">
          <span className="vera-spinner" />
          <span>Loading Vera. Console...</span>
        </div>
      </div>
    );
  }

  const { confluence, policies, launches, spaces } = state;
  const drifted = launches.filter((l) => l.verdict === 'DRIFTED');
  const blocked = launches.filter((l) => l.verdict === 'BLOCKED');
  const totalRules = policies.reduce((acc, p) => acc + (p.ruleCount || 0), 0);
  const validPolicies = policies.filter((p) => p.lint === 'Valid').length;
  const avgScore = launches.length
    ? Math.round(launches.reduce((acc, l) => acc + (Number(l.score) || 0), 0) / launches.length)
    : null;
  const shown = filter === 'ALL' ? launches : launches.filter((l) => l.verdict === filter);

  const attentionCount = drifted.length + blocked.length;
  const attentionCardCls = blocked.length > 0 ? 'danger' : (drifted.length > 0 ? 'alert' : '');
  const firstDiff = drifted[0] && drifted[0].driftDiffs && drifted[0].driftDiffs[0]
    ? drifted[0].driftDiffs[0].summary
    : (attentionCount === 0 ? 'All tracked launches match current policy versions' : `${blocked.length} blocked, ${drifted.length} drifted`);

  return (
    <div className="vera-root vera-console">
      {/* 1. Status & Connection Strip (Jira renders the page H1 above the iframe) */}
      <div className="vera-console-header">
        <div className="vera-console-title-row">
          <span className="vera-pill cleared">Runs on Atlassian</span>
          <span className="vera-console-sub">Version-pinned launch gate compiled directly from your Confluence policy tables.</span>
        </div>
        <div className="vera-conn-strip">
          <span className="vera-conn-pill">
            <span className="vera-dot" />
            Jira: Connected
          </span>
          <span className="vera-conn-pill">
            <span className={`vera-dot ${confluence.connected ? '' : 'off'}`} />
            {`Confluence: ${confluence.connected ? 'Connected' : 'Not connected'}`}
          </span>
        </div>
      </div>

      {!confluence.connected && (
        <div className="vera-callout drifted">
          <div className="vera-callout-title">Confluence is not connected</div>
          <div className="vera-callout-body">{confluence.reason}</div>
        </div>
      )}

      {notice && (
        <div className={`vera-callout ${notice.cls}`}>
          <div className="vera-callout-title">{notice.title}</div>
          <div className="vera-callout-body">{notice.text}</div>
        </div>
      )}

      {/* 2. Real Portfolio Summary */}
      <div className="vera-kpi-grid">
        <div className={`vera-kpi-card ${attentionCardCls}`}>
          <span className="vera-kpi-label">Needs Action</span>
          <span className="vera-kpi-val">
            {drifted.length > 0
              ? `${drifted.length} Drifted${blocked.length ? ` · ${blocked.length} Blocked` : ''}`
              : (blocked.length > 0 ? `${blocked.length} Blocked` : '0 Open Issues')}
          </span>
          <span className="vera-kpi-sub">{firstDiff}</span>
        </div>
        <div className="vera-kpi-card">
          <span className="vera-kpi-label">Tracked Launches</span>
          <span className="vera-kpi-val">{`${launches.length} ${launches.length === 1 ? 'Issue' : 'Issues'}`}</span>
          <span className="vera-kpi-sub">
            {avgScore !== null ? `Average Launch Confidence ${avgScore}/100` : 'Audit a Jira issue to start tracking'}
          </span>
        </div>
        <div className="vera-kpi-card">
          <span className="vera-kpi-label">Compiled Policies</span>
          <span className="vera-kpi-val">{`${totalRules} Rules`}</span>
          <span className="vera-kpi-sub">
            {`${policies.length} Confluence ${policies.length === 1 ? 'page' : 'pages'} · ${validPolicies}/${policies.length} Valid`}
          </span>
        </div>
      </div>

      {/* 3. Tracked Launches */}
      <div>
        <div className="vera-section-head">
          <h2 className="vera-section-title">Tracked launches</h2>
          <div className="vera-filter-bar" role="tablist" aria-label="Filter launches by verdict">
            {FILTERS.map((f) => {
              const count = f === 'ALL' ? launches.length : launches.filter((l) => l.verdict === f).length;
              return (
                <button
                  key={f}
                  type="button"
                  className={`vera-filter-btn ${filter === f ? 'active' : ''}`}
                  onClick={() => setFilter(f)}
                >
                  {`${FILTER_LABEL[f]} (${count})`}
                </button>
              );
            })}
          </div>
        </div>

        <div className="vera-table-wrap">
          <table className="vera-table">
            <thead>
              <tr>
                <th style={{ width: 92 }}>Issue</th>
                <th>Launch</th>
                <th style={{ width: 270 }}>Verdict &amp; Drift Diff</th>
                <th style={{ width: 112 }}>Confidence</th>
                <th style={{ width: 230 }}>Pinned Policies</th>
                <th style={{ width: 150 }}>Last Audited</th>
              </tr>
            </thead>
            <tbody>
              {shown.length === 0 ? (
                <tr>
                  <td colSpan={6} className="vera-empty-row">
                    No launches match this filter. Audit an issue from its Vera. Launch Gate panel.
                  </td>
                </tr>
              ) : (
                shown.map((l) => {
                  const issueUrl = `${state.siteUrl}/browse/${l.issueKey}`;
                  const pct = Math.max(0, Math.min(100, Number(l.score) || 0));
                  return (
                    <tr key={l.issueKey}>
                      <td className="vera-mono" style={{ fontWeight: 700 }}>
                        <a href={issueUrl} onClick={openLink(issueUrl)}>{l.issueKey}</a>
                      </td>
                      <td style={{ fontWeight: 500 }}>{l.summary}</td>
                      <td>
                        <div className="vera-sev-stack">
                          <span className={`vera-pill ${VERDICT_CLS[l.verdict] || 'neutral'}`}>{FILTER_LABEL[l.verdict] || l.verdict}</span>
                          {(l.driftDiffs || []).slice(0, 2).map((d) => (
                            <span key={d.ruleId} className="vera-mono" style={{ fontSize: 11, color: 'var(--state-drifted)' }}>
                              {d.summary}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td>
                        <div className="vera-mono" style={{ fontWeight: 700, fontSize: 12 }}>{`${l.score}/100`}</div>
                        <div className="vera-bar-track">
                          <div className="vera-bar-fill" style={{ width: `${pct}%`, background: VERDICT_BAR[l.verdict] || '#626f86' }} />
                        </div>
                      </td>
                      <td className="vera-mono" style={{ fontSize: 11, color: 'var(--ink-secondary)' }}>
                        {(l.policyVersions || []).join(' · ')}
                      </td>
                      <td className="vera-mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                        {formatTime(l.auditedAt)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 4. Connected Confluence Policies */}
      <div>
        <div className="vera-section-head">
          <h2 className="vera-section-title">Connected Confluence policies</h2>
        </div>
        <div className="vera-table-wrap">
          <table className="vera-table">
            <thead>
              <tr>
                <th>Confluence Page</th>
                <th style={{ width: 78 }}>Version</th>
                <th style={{ width: 92 }}>Compiled</th>
                <th style={{ width: 96 }}>Lint</th>
                <th style={{ width: 300 }}>Latest Rule Change</th>
                <th style={{ width: 150 }}>Last Synced</th>
              </tr>
            </thead>
            <tbody>
              {policies.length === 0 ? (
                <tr>
                  <td colSpan={6} className="vera-empty-row">
                    No Confluence pages labeled vera-policy yet. Use the sample seeder below.
                  </td>
                </tr>
              ) : (
                policies.map((p) => (
                  <tr key={p.pageId}>
                    <td style={{ fontWeight: 500 }}>
                      <a href={p.url || '#'} onClick={openLink(p.url)}>{p.title}</a>
                    </td>
                    <td><span className="vera-chip">{`v${p.version}`}</span></td>
                    <td className="vera-mono">{`${p.ruleCount} rules`}</td>
                    <td>
                      <div className="vera-sev-stack">
                        <span className={`vera-pill ${p.lint === 'Valid' ? 'cleared' : 'drifted'}`}>{p.lint}</span>
                        {(p.warnings || []).slice(0, 2).map((w, i) => (
                          <span key={`${p.pageId}-w-${i}`} style={{ fontSize: 11, color: 'var(--state-drifted)' }}>{w.message}</span>
                        ))}
                      </div>
                    </td>
                    <td>
                      {p.lastChange && p.lastChange.diffs && p.lastChange.diffs.length > 0 ? (
                        <div className="vera-sev-stack">
                          {p.lastChange.diffs.slice(0, 3).map((d) => (
                            <span key={`${p.pageId}-${d.ruleId}`} className="vera-mono" style={{ fontSize: 11.5, color: 'var(--state-drifted)' }}>
                              {d.summary}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>No rule changes recorded</span>
                      )}
                    </td>
                    <td className="vera-mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                      {formatTime(p.syncedAt)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 5. Sample Policy Packs Bar */}
      <div className="vera-seeder-bar">
        <div style={{ maxWidth: 560 }}>
          <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>Sample policy packs</div>
          <div style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
            Creates 3 editable Confluence pages labeled vera-policy: Web, SEO &amp; GEO Launch; Mobile App &amp; ASO Release; Ads, Marketing, Legal &amp; Finance Gate. Reset restores original values as a new page version.
          </div>
        </div>
        {confluence.connected && (
          <div className="vera-seeder-controls">
            <select
              className="vera-select"
              style={{ width: 240 }}
              value={spaceId}
              onChange={(e) => setSpaceId(e.target.value)}
              aria-label="Target Confluence space"
            >
              <option value="">
                {spaces[0] ? `Default: ${spaces[0].name} (${spaces[0].type})` : 'No spaces found'}
              </option>
              {spaces.map((s) => (
                <option key={s.id} value={s.id}>{`${s.name} (${s.type})`}</option>
              ))}
            </select>
            <button type="button" className="vera-btn primary" disabled={Boolean(busy)} onClick={() => seed(false)}>
              {busy === 'seed' ? 'Creating...' : 'Create sample packs'}
            </button>
            <button type="button" className="vera-btn" disabled={Boolean(busy)} onClick={() => seed(true)}>
              {busy === 'reset' ? 'Resetting...' : 'Reset sample values'}
            </button>
          </div>
        )}
      </div>

      {/* 6. Footer */}
      <div className="vera-footer">
        <span>Flags conflicts against your Confluence policies. Vera. does not certify legal compliance.</span>
        <span>Vera Launch Gate works on any Jira plan; Rovo Agent requires Standard+.</span>
      </div>
    </div>
  );
};

createRoot(document.getElementById('root')).render(<ConsoleApp />);
