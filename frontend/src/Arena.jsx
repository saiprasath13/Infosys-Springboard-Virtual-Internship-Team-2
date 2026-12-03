import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "./api";
import { DECISION_LABELS, DECISION_TONES, formatValue, limitWarnings, pct, scoreOffer } from "./format";
import PostInteractionSummary from "./Summary";
import { SENTIMENT_COLORS, SENTIMENT_ICONS } from "./SentimentTimeline";
import "./Arena.css";

const SPEEDS = { Slow: 2400, Normal: 1100, Fast: 300 };
const AGENT_COLORS = ["#6b65ff", "#12a594", "#f08a24", "#d6409f"];
const STAGES = ["Mediator compromise", "Stance revision", "Final round", "Breakdown"];
const SYSTEM_TYPES = ["mediator_proposal", "stance_request", "final_round", "outcome", "system"];
const SYSTEM_ICONS = { mediator_proposal: "⚖", stance_request: "↻", final_round: "⏱", outcome: "🏁", system: "ℹ" };

function snap(issue, x) {
  const step = issue.step || 1;
  const decimals = String(step).includes(".") ? String(step).split(".")[1].length : 0;
  const v = Math.min(issue.max, Math.max(issue.min, Math.round((x - issue.min) / step) * step + issue.min));
  return Number(v.toFixed(decimals));
}

/* =====================================================================================
   Container
   ===================================================================================== */
export default function Arena({ config, preferences = {}, onReportSaved, onSetup, onNew }) {
  const [state, setState] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [running, setRunning] = useState(config.mode === "ai-vs-ai");
  const [speed, setSpeed] = useState(preferences.playbackSpeed && SPEEDS[preferences.playbackSpeed] ? preferences.playbackSpeed : "Normal");
  const [showReasoning, setShowReasoning] = useState(preferences.showReasoning !== false);
  const [warnings, setWarnings] = useState([]);
  const created = useRef(false);
  const saved = useRef(null);
  const feedRef = useRef(null);

  const practice = config.mode === "practice";

  async function startSession() {
    setBusy(true);
    setError("");
    setState(null);
    saved.current = null;
    try {
      const result = await api.createSession(config);
      setState(result.state);
      setWarnings(result.warnings || []);
      setRunning(config.mode === "ai-vs-ai");
    } catch (e) {
      setError(e.details?.errors?.map((x) => x.message).join(" ") || e.message);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (created.current) return;
    created.current = true;
    startSession();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- AI vs AI auto-play: one turn at a time so every update is visible ------------------
  useEffect(() => {
    if (!state || !running || busy) return undefined;
    if (state.status === "agreed" || state.status === "breakdown" || state.awaiting !== "ai") return undefined;
    const timer = setTimeout(async () => {
      setBusy(true);
      try {
        const result = await api.step(state.sessionId);
        setState(result.state);
      } catch (e) {
        setError(e.message);
        setRunning(false);
      } finally {
        setBusy(false);
      }
    }, SPEEDS[speed]);
    return () => clearTimeout(timer);
  }, [state, running, busy, speed]);

  // ---- keep the newest message in view -------------------------------------------------------
  useEffect(() => {
    if (feedRef.current) feedRef.current.scrollTo({ top: feedRef.current.scrollHeight, behavior: "smooth" });
  }, [state?.turns.length, busy]);

  // ---- save a report when the negotiation ends ----------------------------------------------
  useEffect(() => {
    if (!state || !state.outcome || saved.current === state.sessionId) return;
    saved.current = state.sessionId;
    try {
      const reports = JSON.parse(localStorage.getItem("negotiationReports") || "[]");
      const names = Object.fromEntries(state.scenario.agents.map((a) => [a.id, a.name]));
      reports.unshift({
        id: state.sessionId,
        date: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        mode: practice ? "Human vs AI (Practice)" : "AI vs AI",
        scenario: state.scenario.title,
        scenarioId: state.scenario.id,
        outcome: state.outcome.summary,
        summary: state.summary || null,
        agents: state.scenario.agents.map((a) => ({ name: a.name, role: a.role, personality: a.personality })),
        messages: state.turns.map((t) => ({
          role: state.humanAgentId && t.speaker.id === state.humanAgentId ? "user" : "model",
          agentName: names[t.speaker.id] || t.speaker.name,
          text: `[${DECISION_LABELS[t.decision] || t.decision}] ${t.message}${
            t.offer && t.decision !== "accept" ? ` (${state.scenario.issues.map((i) => `${i.label} ${formatValue(i, t.offer[i.id])}`).join(", ")})` : ""
          }`,
        })),
      });
      localStorage.setItem("negotiationReports", JSON.stringify(reports.slice(0, 50)));
      onReportSaved?.();
    } catch {
      /* reports are optional */
    }
  }, [state, practice]);

  // ---- the summary normally arrives with the final turn; fetch it if it did not ----------------
  useEffect(() => {
    if (!state || !state.outcome || state.summary) return;
    let cancelled = false;
    api
      .summary(state.sessionId)
      .then((summary) => !cancelled && setState((cur) => (cur && cur.sessionId === state.sessionId ? { ...cur, summary } : cur)))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [state?.outcome, state?.summary, state?.sessionId]);

  const turns = useMemo(() => {
    if (!state) return [];
    const last = {};
    return state.turns.map((t) => {
      let prevOffer = null;
      if (t.reasoning && t.offer && t.decision !== "accept") {
        prevOffer = last[t.speaker.id] || null;
        last[t.speaker.id] = t.offer;
      }
      return { ...t, prevOffer };
    });
  }, [state]);

  async function step() {
    if (!state || busy) return;
    setBusy(true);
    try {
      setState((await api.step(state.sessionId)).state);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function finishNow() {
    if (!state || busy) return;
    setRunning(false);
    setBusy(true);
    try {
      setState((await api.run(state.sessionId)).state);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function submitHuman(payload) {
    if (!state || busy) return false;
    setBusy(true);
    setError("");
    try {
      setState((await api.humanAction(state.sessionId, payload)).state);
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function downloadTranscript() {
    try {
      const text = await api.transcript(state.sessionId);
      const url = URL.createObjectURL(new Blob([text], { type: "text/markdown;charset=utf-8" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `negotiation-${state.scenario.id}.md`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(e.message);
    }
  }

  // ------------------------------------------------------------------------------------------
  if (!state) {
    return (
      <div className="ar-loading" role="status">
        {error ? (
          <>
            <strong>Could not start the negotiation</strong>
            <p>{error}</p>
            <div className="ar-row">
              <button className="back-button" onClick={onSetup}>← Back to setup</button>
              <button className="continue-button" onClick={startSession}>Try again</button>
            </div>
          </>
        ) : (
          <>
            <span className="ar-spinner" />
            <strong>Preparing the negotiation arena…</strong>
          </>
        )}
      </div>
    );
  }

  const finished = state.status === "agreed" || state.status === "breakdown";
  const agents = state.scenario.agents;
  const human = state.humanAgentId ? agents.find((a) => a.id === state.humanAgentId) : null;
  const thinkingAgent =
    !finished && ((state.awaiting === "ai" && (running || busy)) || (practice && busy && state.awaiting !== "human"))
      ? agents.find((a) => a.id === state.currentAgentId) || agents.find((a) => a.id !== state.humanAgentId)
      : null;

  return (
    <div className="ar">
      <header className="ar-header">
        <div>
          <span className={`scenario-tag ${state.scenario.color}`}>
            {state.scenario.icon} {state.scenario.title}
          </span>
          <h1>Negotiation Arena</h1>
          <p>
            {practice ? `Practice Mode — you play the ${human?.name}.` : "AI vs AI — watch the agents negotiate live."}{" "}
            <span className="ar-engine" title="Which reasoning engine writes the agents' messages">
              {state.engine === "llm" ? "✦ LLM reasoning" : "⚙ Rule-based reasoning"}
            </span>
          </p>
        </div>
        <div className="ar-header-actions">
          <StatusPill state={state} />
          <button className="back-button" onClick={onSetup}>← Setup</button>
          <button className="back-button" onClick={startSession} disabled={busy}>↺ Restart</button>
        </div>
      </header>

      <RoundBar state={state} />

      {warnings.length > 0 && <div className="ar-banner info">{warnings.join(" ")}</div>}
      {error && (
        <div className="ar-banner error" role="alert">
          {error}
          <button onClick={() => setError("")} aria-label="Dismiss">×</button>
        </div>
      )}

      <div className="ar-grid">
        <section className="ar-main">
          {!practice && (
            <div className="ar-controls" aria-label="Simulation controls">
              {!finished && (
                <>
                  <button className="continue-button" onClick={() => setRunning((r) => !r)} disabled={busy && !running}>
                    {running ? "⏸ Pause" : "▶ " + (state.turns.length ? "Resume" : "Start")}
                  </button>
                  <button className="back-button" onClick={step} disabled={busy || running}>⏭ Next turn</button>
                  <button className="back-button" onClick={finishNow} disabled={busy}>⏩ Finish now</button>
                  <label className="ar-speed">
                    Speed
                    <select value={speed} onChange={(e) => setSpeed(e.target.value)}>
                      {Object.keys(SPEEDS).map((s) => <option key={s}>{s}</option>)}
                    </select>
                  </label>
                </>
              )}
              <label className="ar-check">
                <input type="checkbox" checked={showReasoning} onChange={(e) => setShowReasoning(e.target.checked)} />
                Show agent reasoning
              </label>
            </div>
          )}
          {practice && (
            <div className="ar-controls">
              <label className="ar-check">
                <input type="checkbox" checked={showReasoning} onChange={(e) => setShowReasoning(e.target.checked)} />
                Show AI reasoning
              </label>
              <span className="ar-hint">Tip: you can accept, reject or counter every offer — just like in a real negotiation.</span>
            </div>
          )}

          <div className="ar-feed" ref={feedRef} aria-live="polite" aria-label="Negotiation transcript">
            {turns.length === 0 && !thinkingAgent && (
              <div className="ar-empty">
                {practice
                  ? "You open the negotiation. Enter your first offer below."
                  : "Press Start to let the agents begin."}
              </div>
            )}
            {turns.map((t) =>
              SYSTEM_TYPES.includes(t.type) ? (
                <SystemNote key={t.turn} turn={t} issues={state.scenario.issues} agents={agents} />
              ) : (
                <TurnBubble
                  key={t.turn}
                  turn={t}
                  state={state}
                  side={t.speaker.id === state.humanAgentId ? "right" : agents.findIndex((a) => a.id === t.speaker.id) % 2 === 0 ? "left" : "right"}
                  color={AGENT_COLORS[agents.findIndex((a) => a.id === t.speaker.id) % AGENT_COLORS.length]}
                  showReasoning={showReasoning}
                  isHuman={t.speaker.id === state.humanAgentId}
                />
              )
            )}
            {thinkingAgent && (
              <div className={`ar-typing ${agents.findIndex((a) => a.id === thinkingAgent.id) % 2 === 0 ? "left" : "right"}`}>
                <span className="ar-avatar" style={{ background: AGENT_COLORS[agents.findIndex((a) => a.id === thinkingAgent.id) % 4] }}>
                  {thinkingAgent.name[0]}
                </span>
                <span>{thinkingAgent.name} is thinking</span>
                <i /><i /><i />
              </div>
            )}
          </div>

          {practice && !finished && state.awaiting === "human" && (
            <HumanPanel state={state} human={human} busy={busy} onSubmit={submitHuman} />
          )}
          {finished && <OutcomeCard state={state} onTranscript={downloadTranscript} onNew={onNew} onRestart={startSession} />}
        </section>

        <aside className="ar-side">
          <StancePanel state={state} />
          <ConvergenceChart state={state} />
          {preferences.showSentiment !== false && <SentimentPanel state={state} />}
          <MetricsPanel state={state} />
          <DeadlockPanel state={state} />
        </aside>
      </div>

      {finished && <PostInteractionSummary summary={state.summary} />}
    </div>
  );
}

/* =====================================================================================
   Header pieces
   ===================================================================================== */
function StatusPill({ state }) {
  const map = {
    ready: ["Ready", "gray"],
    running: [state.phase === "final" ? "Final round" : "In progress", "blue"],
    agreed: ["Agreement reached", "green"],
    breakdown: ["Negotiation failed", "red"],
  };
  const [label, tone] = map[state.status] || map.ready;
  return <span className={`ar-pill ${tone}`}>● {label}</span>;
}

function RoundBar({ state }) {
  const finished = state.status === "agreed" || state.status === "breakdown";
  const shownRound = finished && state.outcome ? Math.max(1, state.outcome.rounds) : state.round;
  const round = Math.min(shownRound, state.maxRounds);
  const over = shownRound > state.maxRounds;
  const progress = Math.min(100, ((state.metrics.agentTurns / (state.maxRounds * state.scenario.agents.length)) * 100) || 0);
  return (
    <div className="ar-roundbar">
      <div className="ar-speaker">
        {!finished && (() => {
          const idx = state.scenario.agents.findIndex((a) => a.id === state.currentAgentId);
          const agent = state.scenario.agents[idx];
          return agent ? (
            <span className="ar-now" title="Agent whose turn it is">
              <i style={{ background: AGENT_COLORS[idx % 4] }} />
              Now speaking: <b>{agent.name}{state.humanAgentId === agent.id ? " (You)" : ""}</b>
            </span>
          ) : null;
        })()}
        <strong>{over ? `Round ${shownRound}` : finished ? `Finished in round ${round} of ${state.maxRounds}` : `Round ${round} of ${state.maxRounds}`}</strong>
        <small>{over ? " · extended by mediation" : ""}</small>
      </div>
      <div className="ar-progress" role="progressbar" aria-valuenow={Math.round(progress)} aria-valuemin="0" aria-valuemax="100">
        <span style={{ width: `${progress}%` }} />
      </div>
      <small>
        {state.metrics.agentTurns} turns · {state.metrics.offersMade} offers · {state.metrics.rejections} rejections
      </small>
    </div>
  );
}

/* =====================================================================================
   Transcript
   ===================================================================================== */
function OfferTable({ issues, offer, prev, scores, agents, compact }) {
  return (
    <div className={`ar-offer ${compact ? "compact" : ""}`}>
      <div className="ar-offer-grid">
        {issues.map((issue) => {
          const delta = prev ? offer[issue.id] - prev[issue.id] : 0;
          return (
            <div key={issue.id} className="ar-term">
              <span>{issue.label}</span>
              <strong>
                {formatValue(issue, offer[issue.id])}
                {Math.abs(delta) > 1e-9 && (
                  <em className="ar-delta" title={`Previously ${formatValue(issue, prev[issue.id])}`}>
                    {delta > 0 ? "▲" : "▼"} {formatValue(issue, Math.abs(delta))}
                  </em>
                )}
              </strong>
            </div>
          );
        })}
      </div>
      {scores && (
        <div className="ar-scores" title="How good this offer is for each side (100% = ideal outcome, 0% = walk-away limit)">
          {agents
            .filter((a) => scores[a.id] !== undefined)
            .map((a) => (
              <span key={a.id} style={{ borderColor: AGENT_COLORS[agents.indexOf(a) % 4] }}>
                {a.name}: <b>{pct(scores[a.id])}</b>
              </span>
            ))}
        </div>
      )}
    </div>
  );
}

function SystemNote({ turn, issues, agents }) {
  const tone = DECISION_TONES[turn.type] || "gray";
  return (
    <div className={`ar-system ${tone}`}>
      <div className="ar-system-head">
        <span>{SYSTEM_ICONS[turn.type]}</span>
        <strong>{turn.speaker.name}</strong>
        <em>{DECISION_LABELS[turn.type]}</em>
      </div>
      <p>{turn.message}</p>
      {turn.offer && turn.type !== "outcome" && <OfferTable issues={issues} offer={turn.offer} scores={turn.offerScores} agents={agents} compact />}
    </div>
  );
}

function TurnBubble({ turn, state, side, color, showReasoning, isHuman }) {
  const [open, setOpen] = useState(null);
  const visible = open === null ? showReasoning : open;
  const issues = state.scenario.issues;
  const agents = state.scenario.agents;
  const r = turn.reasoning;
  const m = r?.metrics || {};
  const tone = DECISION_TONES[turn.decision] || "gray";
  const showTerms = turn.offer && turn.decision !== "accept";
  const acceptedTerms = turn.offer && turn.decision === "accept";

  return (
    <article className={`ar-turn ${side} ${isHuman ? "human" : ""}`}>
      <div className="ar-turn-head">
        <span className="ar-avatar" style={{ background: color }}>{turn.speaker.name[0]}</span>
        <div>
          <strong>{isHuman ? `${turn.speaker.name} (You)` : turn.speaker.name}</strong>
          <small>{turn.speaker.role} · {turn.speaker.personality}</small>
        </div>
        <span className={`ar-badge ${tone}`}>{DECISION_LABELS[turn.decision] || turn.decision}</span>
        <small className="ar-round">R{turn.round}</small>
      </div>
      <p className="ar-text">{turn.message}</p>
      {(showTerms || acceptedTerms) && (
        <>
          {acceptedTerms && <div className="ar-offer-label">Accepted terms</div>}
          <OfferTable issues={issues} offer={turn.offer} prev={turn.prevOffer} scores={showTerms ? turn.offerScores : null} agents={agents} />
        </>
      )}
      {r && (
        <>
          <button className="ar-why" onClick={() => setOpen(!visible)} aria-expanded={visible}>
            {visible ? "▾ Hide reasoning" : "▸ Why this move?"}
          </button>
          {visible && (
            <div className="ar-reason">
              <p>{r.explanation}</p>
              {!isHuman && (
                <div className="ar-chips">
                  {m.incomingUtility != null && <span>Offer value to me <b>{pct(m.incomingUtility)}</b></span>}
                  {m.targetUtility != null && <span>My target <b>{pct(m.targetUtility)}</b></span>}
                  {m.acceptThreshold != null && <span>Accept threshold <b>{pct(m.acceptThreshold)}</b></span>}
                  {m.concession && m.concession.amount > 0 && <span>Concession <b>{pct(m.concession.amount)}</b></span>}
                  {m.violations?.length > 0 && <span className="bad">Limit broken: <b>{m.violations.join(", ")}</b></span>}
                </div>
              )}
              {isHuman && m.warnings?.length > 0 && <div className="ar-chips"><span className="bad">{m.warnings.join("; ")}</span></div>}
              {r.rationale && <p className="ar-rationale">“{r.rationale}”</p>}
              {!isHuman && (
                <small className="ar-source">
                  {r.source === "llm" ? "✦ Written by the LLM" : "⚙ Rule-based reasoning"}
                  {r.fallbackReason ? ` (LLM fallback: ${r.fallbackReason})` : ""}
                </small>
              )}
            </div>
          )}
        </>
      )}
    </article>
  );
}

/* =====================================================================================
   Side panels
   ===================================================================================== */
function Meter({ value, color, label }) {
  const v = Math.max(0, Math.min(1, value ?? 0));
  return (
    <div className="ar-meter" role="meter" aria-label={label} aria-valuenow={Math.round(v * 100)} aria-valuemin="0" aria-valuemax="100">
      <span style={{ width: `${v * 100}%`, background: color }} />
    </div>
  );
}

function StancePanel({ state }) {
  return (
    <section className="ar-card">
      <h3>Stance indicators</h3>
      {state.stances.map((s, i) => (
        <div className="ar-stance" key={s.agentId}>
          <div className="ar-stance-top">
            <span className="ar-avatar sm" style={{ background: AGENT_COLORS[i % 4] }}>{s.name[0]}</span>
            <div>
              <strong>{s.name}{s.isHuman ? " (You)" : ""}</strong>
              <small>{s.personality}</small>
            </div>
            <span className={`ar-tone ${s.tone}`}>{s.label}</span>
          </div>
          <div className="ar-stance-row">
            <span>Own offer satisfaction</span>
            <b>{pct(s.standingUtility)}</b>
          </div>
          <Meter value={s.standingUtility} color={AGENT_COLORS[i % 4]} label={`${s.name} satisfaction`} />
          <div className="ar-stance-row">
            <span>Flexibility (ground given up)</span>
            <b>{s.standingUtility === null ? "–" : pct(s.flexibility)}</b>
          </div>
          <Meter value={s.standingUtility === null ? 0 : s.flexibility} color="#94a3b8" label={`${s.name} flexibility`} />
          <small className="ar-stance-foot">
            Conceded so far: {pct(s.totalConcession)} · Last move: {pct(s.lastConcession)}
          </small>
        </div>
      ))}
    </section>
  );
}

function ConvergenceChart({ state }) {
  const agents = state.scenario.agents;
  const rows = state.series;
  const W = 300, H = 150, P = { l: 30, r: 8, t: 8, b: 20 };
  const n = Math.max(rows.length, 2);
  const x = (i) => P.l + ((W - P.l - P.r) * i) / (n - 1);
  const y = (v) => P.t + (H - P.t - P.b) * (1 - Math.max(0, Math.min(1, v)));
  return (
    <section className="ar-card">
      <h3>Convergence</h3>
      <p className="ar-sub">How satisfied each side is with its own standing offer. Lines meeting means agreement is near.</p>
      <svg viewBox={`0 0 ${W} ${H}`} className="ar-chart" role="img" aria-label="Convergence chart of each side's satisfaction over time">
        {[0, 0.5, 1].map((g) => (
          <g key={g}>
            <line x1={P.l} x2={W - P.r} y1={y(g)} y2={y(g)} className="grid" />
            <text x={P.l - 4} y={y(g) + 3} textAnchor="end">{Math.round(g * 100)}%</text>
          </g>
        ))}
        {agents.map((a, ai) => {
          const pts = rows.map((r, i) => [x(i), r.utilities[a.id]]).filter((p) => p[1] !== null && p[1] !== undefined);
          if (!pts.length) return null;
          return (
            <g key={a.id}>
              <polyline fill="none" stroke={AGENT_COLORS[ai % 4]} strokeWidth="2" points={pts.map((p) => `${p[0]},${y(p[1])}`).join(" ")} />
              <circle cx={pts[pts.length - 1][0]} cy={y(pts[pts.length - 1][1])} r="3.5" fill={AGENT_COLORS[ai % 4]} />
            </g>
          );
        })}
        <text x={P.l} y={H - 4}>Turn 1</text>
        <text x={W - P.r} y={H - 4} textAnchor="end">Turn {rows.length || 1}</text>
      </svg>
      <div className="ar-legend">
        {agents.map((a, i) => <span key={a.id}><i style={{ background: AGENT_COLORS[i % 4] }} />{a.name}</span>)}
      </div>
    </section>
  );
}

function MetricsPanel({ state }) {
  const m = state.metrics;
  const pending = state.pending;
  return (
    <section className="ar-card">
      <h3>Key metrics</h3>
      <div className="ar-metrics">
        <div><span>Gap between positions</span><strong>{m.gap === null ? "–" : pct(m.gap)}</strong></div>
        <div><span>Offers made</span><strong>{m.offersMade}</strong></div>
        <div><span>Counteroffers</span><strong>{m.counters}</strong></div>
        <div><span>Rejections</span><strong>{m.rejections}</strong></div>
      </div>
      {pending && m.pendingScores && state.status === "running" && (
        <div className="ar-pending">
          <small>Offer on the table ({pending.proposerId === "mediator" ? "Mediator" : state.scenario.agents.find((a) => a.id === pending.proposerId)?.name})</small>
          <div className="ar-scores">
            {state.scenario.agents
              .filter((a) => m.pendingScores[a.id] !== undefined && (state.mode !== "practice" || a.id === state.humanAgentId))
              .map((a) => (
                <span key={a.id} style={{ borderColor: AGENT_COLORS[state.scenario.agents.indexOf(a) % 4] }}>{a.name}: <b>{pct(m.pendingScores[a.id])}</b></span>
              ))}
          </div>
        </div>
      )}
    </section>
  );
}

function DeadlockPanel({ state }) {
  const d = state.deadlock;
  const r = state.resolution;
  const tone = d.status === "deadlock" ? "red" : d.status === "warning" ? "amber" : "green";
  const label = r.active && d.status !== "deadlock" ? "Mediation in progress" : { none: "No deadlock", warning: "Warning", deadlock: "Deadlock detected" }[d.status];
  return (
    <section className="ar-card">
      <h3>Deadlock monitor <span className={`ar-pill ${r.active ? "amber" : tone}`}>{label}</span></h3>
      <Meter value={d.stallScore} color={d.status === "deadlock" ? "#dc2626" : d.status === "warning" ? "#f59e0b" : "#22a06b"} label="Stall score" />
      <small className="ar-sub">Stall score {pct(d.stallScore)}</small>
      <ul className="ar-conditions">
        {(d.conditions || []).map((c) => (
          <li key={c.id} className={c.triggered ? "hit" : ""}>
            <span>{c.label}</span>
            <b>{c.id === "maxRounds" ? (c.triggered ? "yes" : "no") : `${c.current}/${c.threshold}`}</b>
          </li>
        ))}
      </ul>
      {d.reasons?.length > 0 && <p className="ar-reasons">{d.reasons.join(" · ")}</p>}
      <h4>Resolution steps</h4>
      <ol className="ar-ladder">
        {STAGES.map((name, i) => {
          const attempt = r.attempts.find((a) => a.stage === i + 1);
          const status = state.status === "breakdown" && i === 3 ? "failed" : attempt ? (attempt.result === "pending" ? "active" : attempt.result.includes("agreement") ? "done" : attempt.result === "progress resumed" ? "done" : "failed") : "todo";
          return (
            <li key={name} className={status}>
              <span>{status === "done" ? "✓" : status === "failed" ? "✕" : status === "active" ? "●" : i + 1}</span>
              <div>
                <strong>{name}</strong>
                {attempt && <small>{attempt.result}</small>}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/* =====================================================================================
   Outcome
   ===================================================================================== */
function OutcomeCard({ state, onTranscript, onNew, onRestart }) {
  const o = state.outcome;
  const agents = state.scenario.agents;
  const ok = state.status === "agreed";
  return (
    <section className={`ar-outcome ${ok ? "ok" : "fail"}`}>
      <div className="ar-outcome-head">
        <span>{ok ? "🤝" : "⚠"}</span>
        <div>
          <h2>{ok ? "Agreement reached" : "No agreement"}</h2>
          <p>{o.summary}</p>
        </div>
      </div>
      {ok && (
        <>
          <OfferTable issues={state.scenario.issues} offer={o.terms} agents={agents} compact />
          <div className="ar-final-scores">
            {agents.map((a, i) => (
              <div key={a.id}>
                <span>{a.name} reached</span>
                <strong>{pct(o.utilities[a.id])}</strong>
                <Meter value={o.utilities[a.id]} color={AGENT_COLORS[i % 4]} label={`${a.name} outcome`} />
              </div>
            ))}
          </div>
          <p className="ar-sub">
            Balance gap {pct(o.balance)} · {o.resolutionStage === 0 ? "settled directly between the parties" : o.resolutionStage === 3 ? "settled in the final round" : "settled with the mediator's help"} · saved to Reports.
          </p>
        </>
      )}
      {!ok && <p className="ar-sub">{o.reason} The transcript was saved to Reports so you can review where it went wrong.</p>}
      <div className="ar-row">
        <button className="continue-button" onClick={onRestart}>↺ Run again</button>
        <button className="back-button" onClick={onTranscript}>⬇ Download transcript</button>
        <button className="back-button" onClick={onNew}>New negotiation</button>
      </div>
    </section>
  );
}

/* =====================================================================================
   Practice Mode input
   ===================================================================================== */
function HumanPanel({ state, human, busy, onSubmit }) {
  const issues = state.scenario.issues;
  const prefs = human.preferences;
  const pending = state.pending && state.pending.proposerId !== human.id ? state.pending : null;
  const allowed = state.allowedActions;
  const isFinal = state.phase === "final";

  const initial = useMemo(() => {
    const mine = [...state.turns].reverse().find((t) => t.reasoning && t.speaker.id === human.id && t.offer && t.decision !== "accept");
    const base = mine?.offer || pending?.offer;
    const out = {};
    for (const issue of issues) {
      out[issue.id] = String(base ? base[issue.id] : snap(issue, prefs[issue.id].ideal + 0.15 * (prefs[issue.id].reservation - prefs[issue.id].ideal)));
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.turns.length]);

  const [draft, setDraft] = useState(initial);
  const [message, setMessage] = useState("");
  useEffect(() => setDraft(initial), [initial]);

  const numeric = Object.fromEntries(issues.map((i) => [i.id, Number(draft[i.id])]));
  const valid = issues.every((i) => draft[i.id] !== "" && Number.isFinite(numeric[i.id]) && numeric[i.id] >= i.min && numeric[i.id] <= i.max);
  const score = valid ? scoreOffer(prefs, issues, numeric) : null;
  const broken = valid ? limitWarnings(prefs, issues, numeric) : [];
  const pendingScore = pending ? scoreOffer(prefs, issues, pending.offer) : null;
  const pendingBroken = pending ? limitWarnings(prefs, issues, pending.offer) : [];

  async function send(action, withOffer) {
    const ok = await onSubmit({ action, message, ...(withOffer ? { offer: numeric } : {}) });
    if (ok) setMessage("");
  }

  return (
    <section className="ar-human" aria-label="Your turn">
      <div className="ar-human-head">
        <h3>Your turn — {human.name}</h3>
        {isFinal && <span className="ar-pill amber">Final round</span>}
      </div>
      {isFinal && <p className="ar-sub">Final round: accept the offer on the table, or reject it{pending ? " and submit your best-and-final offer" : ""}. A second rejection ends the negotiation.</p>}

      {pending && (
        <div className="ar-pending-box">
          <div>
            <strong>{pending.proposerId === "mediator" ? "Mediator's compromise" : "Offer on the table"}</strong>
            <small> — worth <b>{pct(pendingScore)}</b> to you{pendingBroken.length ? `, but it breaks your limit on ${pendingBroken.join(", ")}` : ""}</small>
          </div>
          <div className="ar-pending-terms">
            {issues.map((i) => <span key={i.id}>{i.label}: <b>{formatValue(i, pending.offer[i.id])}</b></span>)}
          </div>
        </div>
      )}

      {(allowed.includes("offer") || (isFinal && allowed.includes("reject") && pending)) && (
        <div className="ar-form">
          {issues.map((issue) => {
            const p = prefs[issue.id];
            return (
              <div className="ar-field" key={issue.id}>
                <label htmlFor={`f-${issue.id}`}>
                  {issue.label} <small>({issue.unit})</small>
                  {p.hard && <em title="Your walk-away limit"> ⚑ limit {formatValue(issue, p.reservation)}</em>}
                </label>
                <div className="ar-field-inputs">
                  <input
                    id={`f-${issue.id}`}
                    type="number"
                    min={issue.min}
                    max={issue.max}
                    step={issue.step}
                    value={draft[issue.id]}
                    onChange={(e) => setDraft({ ...draft, [issue.id]: e.target.value })}
                  />
                  <input
                    type="range"
                    min={issue.min}
                    max={issue.max}
                    step={issue.step}
                    value={Number.isFinite(numeric[issue.id]) ? numeric[issue.id] : issue.min}
                    onChange={(e) => setDraft({ ...draft, [issue.id]: e.target.value })}
                    aria-label={`${issue.label} slider`}
                  />
                </div>
                <small className="ar-field-hint">
                  Your ideal {formatValue(issue, p.ideal)}
                  {pending && (
                    <button type="button" onClick={() => setDraft({ ...draft, [issue.id]: String(pending.offer[issue.id]) })}>
                      use theirs ({formatValue(issue, pending.offer[issue.id])})
                    </button>
                  )}
                </small>
              </div>
            );
          })}
          <div className="ar-yourscore">
            <span>This offer is worth to you</span>
            <strong>{score === null ? "–" : pct(score)}</strong>
            <Meter value={score} color="#6b65ff" label="Your satisfaction" />
            {broken.length > 0 && <small className="bad">⚠ Breaks your own limit on {broken.join(", ")}</small>}
          </div>
        </div>
      )}

      <label className="ar-msg">
        Message to the other side <small>(optional)</small>
        <textarea rows={2} value={message} maxLength={600} onChange={(e) => setMessage(e.target.value)} placeholder="Explain your reasoning, ask a question, or make a point…" />
      </label>

      <div className="ar-row">
        {allowed.includes("offer") && (
          <button className="continue-button" disabled={busy || !valid} onClick={() => send("offer", true)}>
            {isFinal ? "Send final offer" : pending ? "Send counteroffer →" : "Send offer →"}
          </button>
        )}
        {allowed.includes("accept") && (
          <button className="ar-accept" disabled={busy} onClick={() => send("accept", false)}>✓ Accept this offer</button>
        )}
        {allowed.includes("reject") && isFinal && (
          <button className="ar-reject" disabled={busy || !valid} onClick={() => send("reject", true)}>✕ Reject &amp; make final offer</button>
        )}
        {allowed.includes("reject") && (
          <button className="ar-reject" disabled={busy} onClick={() => send("reject", false)}>✕ {isFinal ? "Reject (end negotiation)" : "Reject"}</button>
        )}
      </div>
    </section>
  );
}


/* =====================================================================================
   Live sentiment panel
   ===================================================================================== */
function SentimentPanel({ state }) {
  const people = state.sentiment?.participants || [];
  if (!people.some((p) => p.points.length)) return null;
  return (
    <section className="ar-card ar-sentiment" aria-label="Live sentiment">
      <h3>Sentiment</h3>
      {people.map((p, i) => {
        const last = p.points[p.points.length - 1];
        if (!last) return null;
        return (
          <div key={p.agentId} className="ar-sent-row">
            <span className="ar-avatar sm" style={{ background: AGENT_COLORS[i % AGENT_COLORS.length] }}>
              {p.name[0]}
            </span>
            <div>
              <strong>{p.name}</strong>
              <small>{last.stance.label}</small>
            </div>
            <span className="ar-sent-pill" style={{ background: SENTIMENT_COLORS[last.sentiment] }} title={last.reasons?.[0]}>
              {SENTIMENT_ICONS[last.sentiment]} {last.sentiment}
            </span>
          </div>
        );
      })}
      <div className="ar-sent-trail" aria-hidden="true">
        {people.map((p, i) => (
          <div key={p.agentId}>
            {p.byRound.map((b) => (
              <i key={b.round} style={{ background: SENTIMENT_COLORS[b.sentiment] }} title={`R${b.round}: ${b.sentiment}`} />
            ))}
          </div>
        ))}
      </div>
      <small className="ar-sent-note">The full Sentiment Journey Timeline is added to the summary when the negotiation ends.</small>
    </section>
  );
}
