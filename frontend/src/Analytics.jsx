import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "./api";
import { pct } from "./format";
import { AGENT_COLORS } from "./SentimentTimeline";
import "./Insights.css";

const PATH_COLORS = {
  "Direct agreement": "#2f9e44",
  "Mediator compromise": "#1c7ed6",
  "Stance revision": "#f08c00",
  "Final round": "#e8590c",
  "No agreement": "#e03131",
};
const PERSONALITY_COLORS = { Aggressive: "#e03131", Collaborative: "#12a594", "Risk-Averse": "#6b65ff", Human: "#202b45" };
const GRADE_COLORS = { Excellent: "#2f9e44", Good: "#1c7ed6", Fair: "#f08c00", Poor: "#e8590c", Failed: "#e03131" };
const SEVERITY_LABEL = { high: "High", medium: "Medium", low: "Low" };

/* ----------------------------------------------------------------------------- tiny chart kit */
function Donut({ parts, centre, sub }) {
  const total = parts.reduce((s, p) => s + p.value, 0) || 1;
  const radius = 52;
  const c = 2 * Math.PI * radius;
  let offset = 0;
  return (
    <div className="an-donut">
      <svg viewBox="0 0 130 130" role="img" aria-label="Outcome distribution">
        <circle cx="65" cy="65" r={radius} className="ps-ring-bg" />
        {parts
          .filter((p) => p.value > 0)
          .map((p) => {
            const len = (p.value / total) * c;
            const el = (
              <circle key={p.label} cx="65" cy="65" r={radius} fill="none" stroke={p.color} strokeWidth="16" strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-offset} transform="rotate(-90 65 65)">
                <title>{`${p.label}: ${p.value}`}</title>
              </circle>
            );
            offset += len;
            return el;
          })}
      </svg>
      <div className="an-donut-text">
        <strong>{centre}</strong>
        <span>{sub}</span>
      </div>
    </div>
  );
}

function Legend({ parts }) {
  return (
    <ul className="an-legend">
      {parts.map((p) => (
        <li key={p.label}>
          <i style={{ background: p.color }} />
          <span>{p.label}</span>
          <strong>{p.value}</strong>
        </li>
      ))}
    </ul>
  );
}

function HBars({ rows }) {
  return (
    <ul className="an-hbars">
      {rows.map((r) => (
        <li key={r.label}>
          <div>
            <span>{r.label}</span>
            <strong>{r.text}</strong>
          </div>
          <div className="ps-bar">
            <span style={{ width: `${Math.max(2, Math.min(100, r.value * 100))}%`, background: r.color }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

function LineChart({ xs, series, yFormat = (v) => v, height = 190, xLabel = "Round" }) {
  const W = 520;
  const H = height;
  const L = 44;
  const R = 12;
  const T = 12;
  const B = 28;
  const all = series.flatMap((s) => s.values).filter((v) => v != null);
  const max = Math.max(0.0001, ...all) * 1.1;
  const x = (i) => (xs.length === 1 ? L + (W - L - R) / 2 : L + (i * (W - L - R)) / (xs.length - 1));
  const y = (v) => T + (1 - v / max) * (H - T - B);
  const ticks = [0, 0.5, 1].map((f) => f * max);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="an-line" role="img">
      {ticks.map((t) => (
        <g key={t}>
          <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} className="si-grid" />
          <text x={L - 6} y={y(t) + 4} textAnchor="end" className="si-axis">
            {yFormat(t)}
          </text>
        </g>
      ))}
      {xs.map((v, i) => (
        <text key={v} x={x(i)} y={H - 8} textAnchor="middle" className="si-axis">
          {xs.length > 14 && i % 2 ? "" : v}
        </text>
      ))}
      <text x={W - R} y={H - 8} textAnchor="end" className="si-axis" opacity="0">
        {xLabel}
      </text>
      {series.map((s) => (
        <g key={s.name}>
          <polyline fill="none" stroke={s.color} strokeWidth="2.5" strokeLinejoin="round" points={s.values.map((v, i) => `${x(i)},${y(v ?? 0)}`).join(" ")} />
          {s.values.map((v, i) => (
            <circle key={i} cx={x(i)} cy={y(v ?? 0)} r="3.2" fill={s.color}>
              <title>{`${s.name} · ${xLabel} ${xs[i]}: ${yFormat(v ?? 0)}`}</title>
            </circle>
          ))}
        </g>
      ))}
    </svg>
  );
}

function StackedColumns({ items, height = 170 }) {
  const W = 520;
  const H = height;
  const L = 30;
  const B = 26;
  const T = 10;
  const max = Math.max(1, ...items.map((i) => i.stacks.reduce((s, k) => s + k.value, 0)));
  const bw = Math.min(34, ((W - L - 10) / Math.max(1, items.length)) * 0.7);
  const step = (W - L - 10) / Math.max(1, items.length);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="an-line" role="img">
      <line x1={L} x2={W - 6} y1={H - B} y2={H - B} className="si-grid" />
      <text x={L - 6} y={T + 8} textAnchor="end" className="si-axis">
        {max}
      </text>
      <text x={L - 6} y={H - B + 4} textAnchor="end" className="si-axis">
        0
      </text>
      {items.map((it, i) => {
        let acc = 0;
        const cx = L + step * i + step / 2;
        return (
          <g key={it.label}>
            {it.stacks.map((s) => {
              const h = (s.value / max) * (H - B - T);
              const rect = (
                <rect key={s.label} x={cx - bw / 2} y={H - B - acc - h} width={bw} height={h} fill={s.color} rx="2">
                  <title>{`${it.label}: ${s.label} ${s.value}`}</title>
                </rect>
              );
              acc += h;
              return rect;
            })}
            <text x={cx} y={H - 8} textAnchor="middle" className="si-axis">
              {it.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function Kpi({ label, value, sub, tone }) {
  return (
    <div className={`an-kpi ${tone || ""}`}>
      <span>{label}</span>
      <strong>{value}</strong>
      {sub && <small>{sub}</small>}
    </div>
  );
}

const fmt = (v, d = 1) => (v == null ? "–" : Number(v).toFixed(d));

/* ------------------------------------------------------------------------------- the dashboard */
export default function Analytics({ scenarios = [] }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [filters, setFilters] = useState({ scenarioId: "", mode: "", origin: "" });
  const [selected, setSelected] = useState([]);
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      setData(await api.analytics(filters));
    } catch (e) {
      setError(e.message);
    }
  }, [filters]);

  useEffect(() => {
    load();
  }, [load]);

  async function runBatch() {
    setBusy(true);
    setNotice("");
    try {
      const r = await api.runBatch(36);
      setNotice(`Ran ${r.added} simulated negotiations (${r.agreements} agreements, ${r.noAgreements} without agreement).`);
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function clearDemo() {
    if (!window.confirm("Remove the simulated demo sessions from the dashboard? Your own negotiations are kept.")) return;
    setBusy(true);
    try {
      await api.clearAnalytics("batch");
      setSelected([]);
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const chosen = useMemo(() => (data?.sessions || []).filter((s) => selected.includes(s.id)), [data, selected]);
  const toggle = (id) => setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : cur.length >= 4 ? cur : [...cur, id]));

  const header = (
    <header className="an-head">
      <div>
        <span className="ps-kicker">Performance Analytics</span>
        <h1>Negotiation performance dashboard</h1>
        <p>How your negotiations perform across sessions: agreement rates, goal achievement, concessions, efficiency and recurring problems.</p>
      </div>
      <div className="an-actions">
        <select aria-label="Scenario" value={filters.scenarioId} onChange={(e) => setFilters({ ...filters, scenarioId: e.target.value })}>
          <option value="">All scenarios</option>
          {scenarios.map((s) => (
            <option key={s.id} value={s.id}>
              {s.title}
            </option>
          ))}
        </select>
        <select aria-label="Mode" value={filters.mode} onChange={(e) => setFilters({ ...filters, mode: e.target.value })}>
          <option value="">All modes</option>
          <option value="ai-vs-ai">Simulation (AI vs AI)</option>
          <option value="practice">Practice (Human vs AI)</option>
        </select>
        <select aria-label="Source" value={filters.origin} onChange={(e) => setFilters({ ...filters, origin: e.target.value })}>
          <option value="">All sessions</option>
          <option value="played">My negotiations</option>
          <option value="batch">Demo batch</option>
        </select>
        <button type="button" className="back-button" onClick={load} disabled={busy}>
          ↻ Refresh
        </button>
        <button type="button" className="continue-button" onClick={runBatch} disabled={busy}>
          {busy ? "Running…" : "▶ Run demo batch"}
        </button>
      </div>
    </header>
  );

  if (!data && !error) return <div className="an">{header}<div className="ar-loading"><span className="ar-spinner" /><strong>Loading analytics…</strong></div></div>;

  if (error && !data) {
    return (
      <div className="an">
        {header}
        <div className="ar-banner error" role="alert">
          {error}
        </div>
      </div>
    );
  }

  if (data.empty) {
    return (
      <div className="an">
        {header}
        {notice && <div className="ar-banner info">{notice}</div>}
        <div className="an-empty">
          <div className="large-page-icon">▤</div>
          <h2>No completed negotiations yet</h2>
          <p>Finish a negotiation in the arena and it appears here automatically. To see the dashboard with data right away, run a batch of simulated negotiations.</p>
          <button type="button" className="continue-button" onClick={runBatch} disabled={busy}>
            {busy ? "Running…" : "▶ Run demo batch (36 sessions)"}
          </button>
        </div>
      </div>
    );
  }

  const o = data.overview;
  const pathParts = data.byResolutionPath.map((p) => ({ label: p.path, value: p.count, color: PATH_COLORS[p.path] }));
  const personalities = data.agents.byPersonality;
  const cp = data.concessionPatterns;

  return (
    <div className="an">
      {header}
      {error && <div className="ar-banner error" role="alert">{error}</div>}
      {notice && <div className="ar-banner info">{notice}</div>}

      <div className="an-kpis">
        <Kpi label="Negotiations" value={o.totalSessions} sub={`${o.sessionsWithDeadlock} needed deadlock handling`} />
        <Kpi label="Agreement rate" value={pct(o.agreementRate)} sub={`${o.agreements} agreements`} tone={o.agreementRate >= 0.8 ? "good" : o.agreementRate >= 0.5 ? "warn" : "bad"} />
        <Kpi label="Unsuccessful" value={o.noAgreements} sub={o.noAgreements ? `${pct(1 - o.agreementRate)} of sessions` : "none"} tone={o.noAgreements ? "bad" : "good"} />
        <Kpi label="Avg rounds" value={fmt(o.avgRounds)} sub={`${fmt(o.avgRoundsToAgreement)} to reach agreement`} />
        <Kpi label="Avg resolution score" value={fmt(o.avgResolutionScore, 0)} sub="out of 100" />
        <Kpi label="Closed without mediator" value={pct(o.directAgreementRate)} sub={`${pct(o.mediatedRate)} needed the mediator`} />
      </div>

      <div className="an-grid">
        <section className="ps-card">
          <h3>Outcomes</h3>
          <div className="an-split">
            <Donut parts={pathParts} centre={pct(o.agreementRate)} sub="agreement" />
            <Legend parts={pathParts} />
          </div>
          <h4 className="si-h">By scenario</h4>
          <HBars rows={data.byScenario.map((s, i) => ({ label: `${s.label} (${s.sessions})`, value: s.agreementRate, text: `${pct(s.agreementRate)} · ${fmt(s.avgRounds)} rounds`, color: AGENT_COLORS[i % 4] }))} />
          <h4 className="si-h">By mode</h4>
          <HBars rows={data.byMode.map((s, i) => ({ label: `${s.label} (${s.sessions})`, value: s.agreementRate, text: `${pct(s.agreementRate)} · score ${fmt(s.avgScore, 0)}`, color: AGENT_COLORS[(i + 1) % 4] }))} />
        </section>

        <section className="ps-card">
          <h3>Agent performance &amp; goal achievement</h3>
          <p className="ps-sub">AI agents grouped by personality; people are compared with the AI in the table below.</p>
          {personalities.map((p) => (
            <div key={p.key} className="an-agent-block">
              <strong style={{ color: PERSONALITY_COLORS[p.key] }}>
                {p.key} <small>({p.sessions} sessions)</small>
              </strong>
              <HBars
                rows={[
                  { label: "Goal achievement", value: p.avgGoalAchievement, text: pct(p.avgGoalAchievement), color: PERSONALITY_COLORS[p.key] },
                  { label: "Agreement rate", value: p.agreementRate, text: pct(p.agreementRate), color: "#2f9e44" },
                  { label: "Total concession", value: Math.min(1, p.avgTotalConcession), text: pct(p.avgTotalConcession), color: "#f08c00" },
                ]}
              />
            </div>
          ))}
          <h4 className="si-h">Human vs AI</h4>
          <table className="an-table">
            <thead>
              <tr>
                <th>Player</th>
                <th>Sessions</th>
                <th>Agreement</th>
                <th>Goal</th>
                <th>Opening ask</th>
                <th>Reciprocity</th>
              </tr>
            </thead>
            <tbody>
              {data.agents.byController.map((c) => (
                <tr key={c.key}>
                  <td>{c.key}</td>
                  <td>{c.sessions}</td>
                  <td>{pct(c.agreementRate)}</td>
                  <td>{pct(c.avgGoalAchievement)}</td>
                  <td>{pct(c.avgOpening)}</td>
                  <td>{c.avgReciprocity == null ? "–" : pct(c.avgReciprocity)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="ps-card">
          <h3>Concession patterns</h3>
          <p className="ps-sub">Average concession made in each round (share of an agent's ideal outcome given up).</p>
          <LineChart xs={cp.rounds} series={Object.entries(cp.byPersonality).map(([name, values]) => ({ name, values, color: PERSONALITY_COLORS[name] || "#6b65ff" }))} yFormat={(v) => `${Math.round(v * 100)}%`} />
          <div className="an-legend inline">
            {Object.keys(cp.byPersonality).map((name) => (
              <span key={name}>
                <i style={{ background: PERSONALITY_COLORS[name] }} /> {name}
              </span>
            ))}
          </div>
          <p className="an-note">
            Agents conceded {pct(cp.agreedVsFailed.agreed)} in total when they reached an agreement and {cp.agreedVsFailed.failed == null ? "–" : pct(cp.agreedVsFailed.failed)} when they did not.{" "}
            {cp.avgEarlyShare != null && <>On average {pct(cp.avgEarlyShare)} of all concessions happen in the first 40% of a session.</>}
          </p>
        </section>

        <section className="ps-card">
          <h3>Negotiation efficiency</h3>
          <p className="ps-sub">Rounds needed to reach an outcome.</p>
          <StackedColumns
            items={data.efficiency.roundsHistogram.map((h) => ({
              label: String(h.rounds),
              stacks: [
                { label: "agreed", value: h.agreed, color: "#2f9e44" },
                { label: "no agreement", value: h.failed, color: "#e03131" },
              ],
            }))}
          />
          <div className="an-legend inline">
            <span>
              <i style={{ background: "#2f9e44" }} /> Agreement
            </span>
            <span>
              <i style={{ background: "#e03131" }} /> No agreement
            </span>
            <span className="muted">x = rounds used, y = sessions</span>
          </div>
          <h4 className="si-h">Resolution score across recent sessions</h4>
          <LineChart xs={data.efficiency.trend.map((t) => t.index)} series={[{ name: "Score", values: data.efficiency.trend.map((t) => t.score), color: "#6b65ff" }, { name: "Rounds (×10)", values: data.efficiency.trend.map((t) => t.rounds * 10), color: "#f08c00" }]} height={170} xLabel="Session" />
          <div className="an-legend inline">
            <span>
              <i style={{ background: "#6b65ff" }} /> Resolution score
            </span>
            <span>
              <i style={{ background: "#f08a24" }} /> Rounds used (×10)
            </span>
          </div>
          <p className="an-note">
            Effectiveness score {fmt(data.efficiency.avgEffectivenessScore, 0)}/100 · sessions use {pct(data.efficiency.avgRoundsUsedShare)} of their round limit on average.
          </p>
        </section>

        <section className="ps-card">
          <h3>Common deadlock triggers</h3>
          {data.deadlock.triggers.length ? (
            <HBars rows={data.deadlock.triggers.map((t) => ({ label: t.label, value: t.share, text: `${t.count}×`, color: "#e8590c" }))} />
          ) : (
            <p className="si-empty">No deadlocks in these sessions.</p>
          )}
          <p className="an-note">
            {data.deadlock.sessionsWithDeadlock} of {o.totalSessions} sessions hit a deadlock. Mediator steps: {data.deadlock.resolution.agreementReached} led to agreement, {data.deadlock.resolution.progressResumed} got the talks moving again, {data.deadlock.resolution.failed} failed.
          </p>
          <h4 className="si-h">Repeated unsuccessful patterns</h4>
          <table className="an-table">
            <thead>
              <tr>
                <th>Pattern</th>
                <th>Sessions</th>
                <th>In failures</th>
              </tr>
            </thead>
            <tbody>
              {data.deadlock.patterns.map((p) => (
                <tr key={p.id} title={p.advice}>
                  <td>{p.label}</td>
                  <td>{p.count}</td>
                  <td>{p.inFailures}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="ps-card">
          <h3>Challenges &amp; areas for improvement</h3>
          {data.challenges.length === 0 && <p className="si-empty">No significant challenges detected.</p>}
          <ul className="an-challenges">
            {data.challenges.map((c) => (
              <li key={c.title} className={`sev-${c.severity}`}>
                <span>{SEVERITY_LABEL[c.severity]}</span>
                <div>
                  <strong>{c.title}</strong>
                  <p>{c.detail}</p>
                </div>
              </li>
            ))}
          </ul>
          {data.deadlock.patterns.length > 0 && (
            <>
              <h4 className="si-h">What to try</h4>
              <ul className="an-advice">
                {data.deadlock.patterns.slice(0, 4).map((p) => (
                  <li key={p.id}>
                    <b>{p.label}:</b> {p.advice}
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      </div>

      <section className="ps-card an-compare">
        <h3>Compare sessions</h3>
        <p className="ps-sub">Tick up to four sessions to compare them side by side.</p>
        {chosen.length >= 2 && (
          <div className="an-compare-chart">
            {[
              { key: "score", label: "Resolution score", get: (s) => s.score, max: 100, fmt: (v) => v },
              { key: "goal", label: "Avg goal achievement", get: (s) => s.avgGoal, max: 1, fmt: (v) => pct(v) },
              { key: "rounds", label: "Rounds used", get: (s) => s.rounds, max: Math.max(...chosen.map((s) => s.maxRounds)), fmt: (v) => v },
              { key: "conc", label: "Total concession", get: (s) => s.totalConcession, max: Math.max(1, ...chosen.map((s) => s.totalConcession)), fmt: (v) => pct(v) },
            ].map((metric) => (
              <div key={metric.key} className="an-compare-metric">
                <strong>{metric.label}</strong>
                {chosen.map((s, i) => (
                  <div key={s.id} className="an-compare-row">
                    <span>#{i + 1}</span>
                    <div className="ps-bar">
                      <span style={{ width: `${Math.max(2, (metric.get(s) / metric.max) * 100)}%`, background: AGENT_COLORS[i % 4] }} />
                    </div>
                    <b>{metric.fmt(metric.get(s))}</b>
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
        <div className="an-table-wrap">
          <table className="an-table">
            <thead>
              <tr>
                <th />
                <th>Scenario</th>
                <th>Mode</th>
                <th>Personalities</th>
                <th>Outcome</th>
                <th>Rounds</th>
                <th>Score</th>
                <th>Goal</th>
                <th>Patterns</th>
              </tr>
            </thead>
            <tbody>
              {data.sessions.map((s) => {
                const idx = selected.indexOf(s.id);
                return (
                  <tr key={s.id} className={idx >= 0 ? "picked" : ""}>
                    <td>
                      <input type="checkbox" aria-label="Compare this session" checked={idx >= 0} onChange={() => toggle(s.id)} />
                      {idx >= 0 && <b className="an-pick" style={{ background: AGENT_COLORS[idx % 4] }}>{idx + 1}</b>}
                    </td>
                    <td>
                      {s.scenarioTitle}
                      {s.origin === "batch" && <small className="an-tag">demo</small>}
                    </td>
                    <td>{s.mode === "practice" ? "Practice" : "AI vs AI"}</td>
                    <td>{s.pair}</td>
                    <td>
                      <span className={`an-status ${s.status === "agreed" ? "ok" : "fail"}`}>{s.status === "agreed" ? s.path : "No agreement"}</span>
                    </td>
                    <td>
                      {s.rounds}/{s.maxRounds}
                    </td>
                    <td>
                      <b style={{ color: GRADE_COLORS[s.grade] }}>{s.score}</b>
                    </td>
                    <td>{pct(s.avgGoal)}</td>
                    <td className="an-patterns">{s.patterns.slice(0, 2).join(", ") || "–"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="an-foot">
          <button type="button" className="back-button" onClick={clearDemo} disabled={busy}>
            Remove demo sessions
          </button>
          <small>Showing the latest {data.sessions.length} of {o.totalSessions} sessions.</small>
        </div>
      </section>
    </div>
  );
}
