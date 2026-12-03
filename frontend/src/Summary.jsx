import { useState } from "react";
import { pct } from "./format";
import SentimentTimeline, { AGENT_COLORS } from "./SentimentTimeline";
import "./Insights.css";

const GRADE_COLORS = { Excellent: "#2f9e44", Good: "#1c7ed6", Fair: "#f08c00", Poor: "#e8590c", Failed: "#e03131" };
const EVENT_TONES = {
  offer: "blue",
  counter: "violet",
  accept: "green",
  reject: "red",
  final_offer: "amber",
  mediator_proposal: "amber",
  stance_request: "amber",
  final_round: "amber",
  outcome: "green",
  system: "gray",
};

function ScoreRing({ score, grade }) {
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const color = GRADE_COLORS[grade] || "#6b65ff";
  return (
    <div className="ps-ring" aria-label={`Resolution Quality Score ${score} out of 100, ${grade}`}>
      <svg viewBox="0 0 130 130">
        <circle cx="65" cy="65" r={radius} className="ps-ring-bg" />
        <circle
          cx="65"
          cy="65"
          r={radius}
          className="ps-ring-fg"
          stroke={color}
          strokeDasharray={`${(score / 100) * circumference} ${circumference}`}
          transform="rotate(-90 65 65)"
        />
      </svg>
      <div className="ps-ring-text">
        <strong>{score}</strong>
        <span>/ 100</span>
        <em style={{ color }}>{grade}</em>
      </div>
    </div>
  );
}

function Bar({ value, max = 1, color = "#6b65ff" }) {
  return (
    <div className="ps-bar" role="presentation">
      <span style={{ width: `${Math.max(2, Math.min(100, (value / max) * 100))}%`, background: color }} />
    </div>
  );
}

/** Automatic summary shown after every completed negotiation. */
export default function PostInteractionSummary({ summary, title = "Post-Interaction Summary" }) {
  const [allEvents, setAllEvents] = useState(false);
  if (!summary) {
    return (
      <section className="ps">
        <h2>{title}</h2>
        <p className="si-empty">The summary agent is preparing the report…</p>
      </section>
    );
  }
  const agreed = summary.outcome.status === "agreed";
  const rs = summary.resolutionScore;
  const events = allEvents ? summary.keyEvents : summary.keyEvents.filter((e) => e.significance === "major");
  const terms = summary.outcome.termsText ? summary.outcome.termsText.split("; ") : [];

  return (
    <section className="ps" aria-label={title}>
      <header className="ps-head">
        <div>
          <span className="ps-kicker">{title}</span>
          <h2>{summary.headline}</h2>
          <p className="ps-narrative">{summary.narrative}</p>
          <small className="ps-source">
            {summary.narrativeSource === "llm" ? "✦ Narrative written by the LLM" : "⚙ Generated automatically"} · {summary.scenario.title} ·{" "}
            {summary.mode === "practice" ? "Practice Mode" : "AI vs AI"}
          </small>
        </div>
        <div className={`ps-badge ${agreed ? "ok" : "fail"}`}>{agreed ? "🤝 Agreement" : "⚠ No Agreement"}</div>
      </header>

      <div className="ps-top">
        <div className="ps-card ps-score">
          <h3>Resolution Quality Score</h3>
          <div className="ps-score-body">
            <ScoreRing score={rs.score} grade={rs.grade} />
            <ul className="ps-components">
              {rs.components.map((c) => (
                <li key={c.id}>
                  <div>
                    <span>{c.label}</span>
                    <strong>
                      {c.score} / {c.max}
                    </strong>
                  </div>
                  <Bar value={c.score} max={c.max} color={GRADE_COLORS[rs.grade]} />
                  <small>{c.note}</small>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="ps-card">
          <h3>Final outcome</h3>
          {agreed ? (
            <>
              <ul className="ps-terms">
                {terms.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
              <p className="ps-meta">
                {summary.outcome.extendedBeyondLimit ? `${summary.outcome.rounds} rounds (limit ${summary.outcome.maxRounds}, extended by the resolution steps)` : `${summary.outcome.rounds} of ${summary.outcome.maxRounds} rounds`} · settled {summary.outcome.resolvedBy}
              </p>
            </>
          ) : (
            <p className="ps-meta">{summary.outcome.reason || "The negotiation ended without an agreement."}</p>
          )}
          <div className="ps-goals">
            {summary.agents.map((a, i) => (
              <div key={a.agentId}>
                <span>
                  {a.name} {a.isHuman ? "(You)" : `· ${a.personality}`}
                </span>
                <strong>{pct(a.goalAchievement)}</strong>
                <Bar value={a.goalAchievement} color={AGENT_COLORS[i % 4]} />
              </div>
            ))}
            <small>Goal achievement = share of the ideal outcome reached (0% = walk-away limit).</small>
          </div>
        </div>
      </div>

      <div className="ps-card">
        <div className="ps-row-head">
          <h3>Key events</h3>
          <button type="button" className="back-button" onClick={() => setAllEvents((v) => !v)}>
            {allEvents ? "Show key events only" : `Show all ${summary.keyEvents.length} events`}
          </button>
        </div>
        <ol className="ps-events">
          {events.map((e) => (
            <li key={e.turn} className={`ev-${EVENT_TONES[e.type] || "gray"}`}>
              <span className="ps-ev-round">R{e.round}</span>
              <div>
                <strong>
                  {e.speaker} <em>{e.label}</em>
                </strong>
                <p>{e.text}</p>
                {e.terms && <small>{e.terms}</small>}
              </div>
            </li>
          ))}
        </ol>
        {summary.highlights.length > 0 && (
          <ul className="ps-highlights">
            {summary.highlights.map((h, i) => (
              <li key={i}>{h}</li>
            ))}
          </ul>
        )}
      </div>

      <div className="ps-agents">
        {summary.agents.map((a, i) => (
          <article key={a.agentId} className="ps-card ps-agent" style={{ borderTopColor: AGENT_COLORS[i % 4] }}>
            <header>
              <strong>{a.name}</strong>
              <small>
                {a.role} · {a.isHuman ? "You" : a.personality}
              </small>
            </header>
            <div className="ps-stats">
              <span>
                <b>{pct(a.goalAchievement)}</b>goal
              </span>
              <span>
                <b>{pct(a.totalConcession)}</b>conceded
              </span>
              <span>
                <b>{a.offersMade}</b>offers
              </span>
              <span>
                <b>{a.rejections}</b>rejections
              </span>
            </div>
            <h4 className="ps-good">Strengths</h4>
            <ul>
              {a.strengths.map((s) => (
                <li key={s.title}>
                  <b>{s.title}.</b> {s.detail}
                </li>
              ))}
            </ul>
            <h4 className="ps-warn">Weaknesses</h4>
            <ul>
              {a.weaknesses.map((s) => (
                <li key={s.title}>
                  <b>{s.title}.</b> {s.detail}
                </li>
              ))}
            </ul>
            <h4 className="ps-info">Recommendations for next time</h4>
            <ul>
              {a.recommendations.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          </article>
        ))}
      </div>

      {summary.sessionRecommendations.length > 0 && (
        <div className="ps-card ps-session-recs">
          <h3>For the next session</h3>
          <ul>
            {summary.sessionRecommendations.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="ps-card">
        <h3>Sentiment Journey Timeline</h3>
        <p className="ps-sub">How each participant's emotions and negotiating position changed, round by round.</p>
        <SentimentTimeline journey={summary.sentiment} />
      </div>
    </section>
  );
}
