import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { invoke, router } from '@forge/bridge';
import '../../shared/vera.css';

const FILTERS = ['ALL', 'DRIFTED', 'BLOCKED', 'CLEARED', 'NEEDS_DATA'];
const FILTER_LABEL = { ALL: 'All', DRIFTED: 'Drifted', BLOCKED: 'Blocked', CLEARED: 'Cleared', NEEDS_DATA: 'Needs data' };
const VERDICT_CLS = { CLEARED: 'cleared', DRIFTED: 'drifted', BLOCKED: 'blocked', NEEDS_DATA: 'neutral' };
const VERDICT_BAR = { CLEARED: '#65a30d', DRIFTED: '#d97706', BLOCKED: '#e11d48', NEEDS_DATA: '#786254' };

const shortTitle = (title) => String(title || '').replace(/^Vera\. Policy: /, '');
const compactPackChip = (entry) => {
  const s = shortTitle(entry);
  const vm = s.match(/v(\d+)$/i);
  const ver = vm ? `v${vm[1]}` : '';
  let name = s.replace(/\s*v\d+$/i, '').split(/[\s,]/)[0] || 'Policy';
  if (/ads|finance|legal|marketing/i.test(s)) name = 'Ads';
  else if (/mobile|aso/i.test(s)) name = 'Mobile';
  else if (/web|seo|geo/i.test(s)) name = 'Web';
  return { name, ver, full: `${name}${ver ? ` ${ver}` : ''}`, raw: s };
};

const formatTime = (iso) => {
  if (!iso) return 'never';
  try {
    return new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  } catch {
    return iso;
  }
};

const openLink = (url) => (e) => {
  e.preventDefault();
  if (url) router.open(url);
};

const MiniRing = ({ score, color }) => {
  const pct = typeof score === 'number' ? Math.max(0, Math.min(100, score)) : 0;
  const r = 18;
  const circ = 2 * Math.PI * r;
  const dash = (pct / 100) * circ;
  return (
    <div className="vera-ring-wrap mini" aria-hidden="true">
      <svg viewBox="0 0 46 46">
        <circle cx="23" cy="23" r={r} fill="none" stroke="#3b271d" strokeWidth="4.5" />
        <circle
          cx="23"
          cy="23"
          r={r}
          fill="none"
          stroke={color || '#f59e0b'}
          strokeWidth="4.5"
          strokeLinecap="round"
          strokeDasharray={`${dash} ${circ}`}
        />
      </svg>
    </div>
  );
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
  const attentionCardCls = blocked.length > 0 ? 'danger' : (drifted.length > 0 ? 'alert' : 'good');
  const firstDiff = drifted[0] && drifted[0].driftDiffs && drifted[0].driftDiffs[0]
    ? drifted[0].driftDiffs[0].summary
    : (attentionCount === 0 ? 'All tracked launches match current policy versions' : `${blocked.length} blocked, ${drifted.length} drifted`);

  const highestVersion = policies.reduce((m, p) => Math.max(m, Number(p.version) || 1), 1);
  const passPct = avgScore !== null ? avgScore : 100;
  const ringColor = blocked.length > 0 ? '#e11d48' : (drifted.length > 0 ? '#fbbf24' : '#a3e635');
  const validPct = policies.length > 0 ? Math.round((validPolicies / policies.length) * 100) : 100;

  return (
    <div className="vera-root vera-console">
      {/* 1. Pure Obsidian Executive Command Deck */}
      <div className="vera-obs-deck">
        <div className="vera-obs-top">
          <div className="vera-obs-pills">
            <span className="vera-wordmark">
              Vera<span className="vera-wordmark-dot">.</span>
              <span className="vera-wordmark-sub">Command</span>
            </span>
            <span className="vera-obs-pill cleared">
              <span className="vera-pill-dot" style={{ background: '#a3e635' }} />
              RUNS ON ATLASSIAN
            </span>
          </div>
          <div className="vera-conn-strip">
            <span className="vera-conn-pill-dark">
              <span className="vera-dot" />
              Jira Connected
            </span>
            <span className="vera-conn-pill-dark">
              <span className={`vera-dot ${confluence.connected ? '' : 'off'}`} />
              {`Confluence ${confluence.connected ? 'Connected' : 'Offline'}`}
            </span>
            <span className="vera-obs-pill fire">0 External Egress</span>
          </div>
        </div>

        {/* 4-Column Telemetry KPI Strip */}
        <div className="vera-kpi-grid">
          <div className="vera-kpi-card split">
            <div style={{ minWidth: 0 }}>
              <div className="vera-kpi-label">Portfolio Confidence</div>
              <div className="vera-kpi-val">
                {avgScore !== null ? avgScore : '--'}
                <span className="vera-kpi-denom">/100</span>
              </div>
              <div className="vera-kpi-sub">
                {`${launches.length} tracked ${launches.length === 1 ? 'launch' : 'launches'}`}
              </div>
            </div>
            <MiniRing score={avgScore} color={ringColor} />
          </div>

          <div className={`vera-kpi-card ${attentionCardCls}`}>
            <div className="vera-kpi-label">Policy Drift Alert</div>
            <div className="vera-kpi-val">
              {drifted.length > 0
                ? `${drifted.length} Drifted${blocked.length ? ` · ${blocked.length} Blocked` : ''}`
                : (blocked.length > 0 ? `${blocked.length} Blocked` : '0 Open')}
            </div>
            <div className="vera-kpi-sub" title={firstDiff}>{firstDiff}</div>
          </div>

          <div className="vera-kpi-card good">
            <div className="vera-kpi-label">Portfolio Readiness</div>
            <div className="vera-kpi-val">
              {`${passPct}%`}
              <span className="vera-kpi-denom">
                {`${launches.filter((l) => l.verdict === 'CLEARED').length}/${launches.length} cleared`}
              </span>
            </div>
            <div className="vera-cov-bar">
              <div className="vera-cov-pass" style={{ width: `${passPct}%` }} />
              {passPct < 100 ? <div className="vera-cov-fail" style={{ width: `${100 - passPct}%` }} /> : null}
            </div>
          </div>

          <div className="vera-kpi-card ruby">
            <div className="vera-kpi-label">Compiled Policies</div>
            <div className="vera-kpi-val">{`${totalRules} Rules`}</div>
            <div className="vera-kpi-sub">
              {`${policies.length} Confluence ${policies.length === 1 ? 'page' : 'pages'} · ${validPct}% Valid`}
            </div>
          </div>
        </div>

        {/* Live Bidirectional Architecture Rail */}
        <div className="vera-pipe-rail">
          <div className="vera-pipe-node">
            <span className="vera-pill-dot" style={{ background: '#fb923c' }} />
            <span className="vera-pipe-tag">CONFLUENCE</span>
            <span className="vera-pipe-val">{`${policies.length} Policy ${policies.length === 1 ? 'Page' : 'Pages'} · v${highestVersion}`}</span>
          </div>
          <span className="vera-pipe-arrow">--&gt;</span>
          <div className="vera-pipe-node">
            <span className="vera-pill-dot" style={{ background: '#fbbf24' }} />
            <span className="vera-pipe-tag">FORGE QUEUE</span>
            <span className="vera-pipe-val">Async SHA-256 Diff</span>
          </div>
          <span className="vera-pipe-arrow">--&gt;</span>
          <div className="vera-pipe-node">
            <span className="vera-pill-dot" style={{ background: '#fda4af' }} />
            <span className="vera-pipe-tag">JIRA GATE</span>
            <span className="vera-pipe-val">
              {drifted[0] ? `${drifted[0].issueKey} DRIFTED · JQL Indexed` : `${launches.length} Indexed in JQL`}
            </span>
          </div>
          <span className="vera-pipe-arrow">--&gt;</span>
          <div className="vera-pipe-node">
            <span className="vera-pill-dot" style={{ background: '#a3e635' }} />
            <span className="vera-pipe-tag">ROVO AGENT</span>
            <span className="vera-pipe-val">Vera. · 4 Deterministic Actions</span>
          </div>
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

      {/* 2. Tracked Launches Ledger */}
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
                <th style={{ width: 118 }}>Confidence</th>
                <th style={{ width: 230 }}>Pinned Packs</th>
                <th style={{ width: 138 }}>Last Audited</th>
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
                  const driftSummaries = (l.driftDiffs || []).map((d) => d.summary).join(' ');
                  // Deduplicate compact chips by pack name, keeping highest version
                  const chipMap = new Map();
                  (l.policyVersions || []).forEach((pv) => {
                    const chip = compactPackChip(pv);
                    const verNum = Number((chip.ver || '').replace(/\D/g, '')) || 0;
                    const prev = chipMap.get(chip.name);
                    if (!prev || verNum > prev.verNum) {
                      chipMap.set(chip.name, { ...chip, verNum });
                    }
                  });
                  const chips = Array.from(chipMap.values());
                  return (
                    <tr key={l.issueKey}>
                      <td className="vera-mono" style={{ fontWeight: 700 }}>
                        <a href={issueUrl} onClick={openLink(issueUrl)}>{l.issueKey}</a>
                      </td>
                      <td style={{ fontWeight: 600 }}>{l.summary}</td>
                      <td>
                        <div className="vera-sev-stack">
                          <span className={`vera-pill ${VERDICT_CLS[l.verdict] || 'neutral'}`}>
                            <span className="vera-pill-dot" />
                            {FILTER_LABEL[l.verdict] || l.verdict}
                          </span>
                          {(l.driftDiffs || []).slice(0, 2).map((d) => (
                            <span key={d.ruleId} className="vera-mono" style={{ fontSize: 11, fontWeight: 600, color: 'var(--state-drifted)' }}>
                              {d.summary}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td>
                        <div className="vera-mono" style={{ fontWeight: 700, fontSize: 12.5 }}>{`${l.score}/100`}</div>
                        <div className="vera-bar-track">
                          <div className="vera-bar-fill" style={{ width: `${pct}%`, background: VERDICT_BAR[l.verdict] || '#64748b' }} />
                        </div>
                      </td>
                      <td>
                        <div className="vera-pack-chips">
                          {chips.map((c) => {
                            const isDriftedChip = l.verdict === 'DRIFTED' && c.ver && driftSummaries.includes(c.ver);
                            const chipCls = isDriftedChip ? 'drifted' : (c.name === 'Web' ? 'wood' : (c.name === 'Mobile' ? 'earth' : ''));
                            return (
                              <span key={c.name} className={`vera-chip ${chipCls}`} title={c.raw}>
                                {c.full}
                              </span>
                            );
                          })}
                        </div>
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

      {/* 3. Connected Confluence Policies */}
      <div>
        <div className="vera-section-head">
          <h2 className="vera-section-title">Connected Confluence policies</h2>
          <span className="vera-section-hint">Label any Confluence table page with vera-policy to compile live rules</span>
        </div>
        <div className="vera-table-wrap">
          <table className="vera-table">
            <thead>
              <tr>
                <th>Confluence Page</th>
                <th style={{ width: 80 }}>Version</th>
                <th style={{ width: 96 }}>Compiled</th>
                <th style={{ width: 96 }}>Lint</th>
                <th style={{ width: 320 }}>Latest Rule Change</th>
                <th style={{ width: 138 }}>Last Synced</th>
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
                policies.map((p) => {
                  const hasDiff = p.lastChange && p.lastChange.diffs && p.lastChange.diffs.length > 0;
                  return (
                    <tr key={p.pageId}>
                      <td style={{ fontWeight: 600 }}>
                        <a href={p.url || '#'} onClick={openLink(p.url)}>{p.title}</a>
                      </td>
                      <td>
                        <span className={`vera-chip ${hasDiff ? 'drifted' : ''}`}>{`v${p.version}`}</span>
                      </td>
                      <td className="vera-mono">{`${p.ruleCount} rules`}</td>
                      <td>
                        <div className="vera-sev-stack">
                          <span className={`vera-pill ${p.lint === 'Valid' ? 'cleared' : 'drifted'}`}>
                            <span className="vera-pill-dot" />
                            {p.lint}
                          </span>
                          {(p.warnings || []).slice(0, 2).map((w, i) => (
                            <span key={`${p.pageId}-w-${i}`} style={{ fontSize: 11, color: 'var(--state-drifted)' }}>{w.message}</span>
                          ))}
                        </div>
                      </td>
                      <td>
                        {hasDiff ? (
                          <div className="vera-sev-stack">
                            {p.lastChange.diffs.slice(0, 2).map((d) => (
                              <span key={`${p.pageId}-${d.ruleId}`} className="vera-diff-pill-table">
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
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 4. Sample Policy Packs Utility Bar */}
      <div className="vera-seeder-bar">
        <div style={{ maxWidth: 560 }}>
          <div style={{ fontSize: 13.5, fontWeight: 700, marginBottom: 3 }}>Sample policy packs</div>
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

      {/* 5. Footer */}
      <div className="vera-footer">
        <span>Flags conflicts against your Confluence policies. Vera. does not certify legal compliance.</span>
        <span>Vera Launch Gate works on any Jira plan; Rovo Agent requires Standard+.</span>
      </div>
    </div>
  );
};

createRoot(document.getElementById('root')).render(<ConsoleApp />);
