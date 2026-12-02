import { pct } from "./format";

export const AGENT_COLORS = ["#6b65ff", "#12a594", "#f08a24", "#d6409f"];
export const SENTIMENT_COLORS = {
  Confident: "#2f9e44",
  Interested: "#1c7ed6",
  Neutral: "#868e96",
  Disappointed: "#f08c00",
  Frustrated: "#e03131",
};
export const SENTIMENT_ICONS = { Confident: "😎", Interested: "🙂", Neutral: "😐", Disappointed: "😞", Frustrated: "😠" };
const LANES = ["Confident", "Interested", "Neutral", "Disappointed", "Frustrated"];
const STANCE_SYMBOL = { opening: "●", softened: "▼", hardened: "▲", steady: "■", agreed: "✓", final: "◆", "walked-away": "✕" };
const STANCE_NAME = {
  opening: "Opening position",
  softened: "Softened (conceded)",
  hardened: "Hardened (asked for more)",
  steady: "Holding position",
  agreed: "Agreed",
  final: "Best-and-final offer",
  "walked-away": "Walked away",
};
const STANCE_CLASS = { softened: "good", agreed: "good", hardened: "warn", steady: "muted", opening: "info", final: "warn", "walked-away": "bad" };

const W = 720;
const LEFT = 128;
const RIGHT = 28;
const TOP = 18;
const LANE_H = 38;

/**
 * Sentiment Journey Timeline: how the emotional state and the negotiating stance of every
 * participant change from round to round. `journey` is `state.sentiment` / `summary.sentiment`.
 */
export default function SentimentTimeline({ journey, colors = AGENT_COLORS }) {
  if (!journey || !journey.participants?.length || !journey.rounds) {
    return <p className="si-empty">The sentiment journey appears once the first offers have been exchanged.</p>;
  }
  const rounds = journey.rounds;
  const H = TOP + LANE_H * LANES.length + 30;
  const innerW = W - LEFT - RIGHT;
  const xFor = (round) => (rounds === 1 ? LEFT + innerW / 2 : LEFT + ((round - 1) * innerW) / (rounds - 1));
  const yFor = (sentiment) => TOP + LANES.indexOf(sentiment) * LANE_H + LANE_H / 2;
  const n = journey.participants.length;
  const offset = (index) => (n === 1 ? 0 : (index - (n - 1) / 2) * 7);
  const roundList = Array.from({ length: rounds }, (_, i) => i + 1);

  return (
    <div className="si">
      <div className="si-legend">
        {journey.participants.map((p, i) => (
          <span key={p.agentId} className="si-legend-item">
            <i style={{ background: colors[i % colors.length] }} />
            <strong>{p.name}</strong>
            <small>{p.isHuman ? "You" : p.personality}</small>
          </span>
        ))}
      </div>

      <div className="si-chart-wrap">
        <svg viewBox={`0 0 ${W} ${H}`} className="si-chart" role="img" aria-label="Sentiment journey of each participant, round by round">
          {LANES.map((lane, i) => (
            <g key={lane}>
              <rect x={LEFT - 8} y={TOP + i * LANE_H} width={innerW + 16} height={LANE_H} className={i % 2 ? "si-band alt" : "si-band"} />
              <text x={LEFT - 16} y={TOP + i * LANE_H + LANE_H / 2 + 4} textAnchor="end" className="si-lane" fill={SENTIMENT_COLORS[lane]}>
                {SENTIMENT_ICONS[lane]} {lane}
              </text>
            </g>
          ))}
          {roundList.map((r) => (
            <g key={r}>
              <line x1={xFor(r)} x2={xFor(r)} y1={TOP} y2={TOP + LANES.length * LANE_H} className="si-grid" />
              <text x={xFor(r)} y={TOP + LANES.length * LANE_H + 18} textAnchor="middle" className="si-axis">
                R{r}
              </text>
            </g>
          ))}
          {journey.participants.map((p, i) => {
            const color = colors[i % colors.length];
            const pts = p.byRound.map((b) => ({ ...b, x: xFor(b.round), y: yFor(b.sentiment) + offset(i) }));
            return (
              <g key={p.agentId}>
                <polyline points={pts.map((q) => `${q.x},${q.y}`).join(" ")} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" strokeOpacity="0.75" />
                {pts.map((q) => (
                  <circle key={q.round} cx={q.x} cy={q.y} r={5 + q.intensity * 3} fill={color} stroke="#fff" strokeWidth="1.5">
                    <title>
                      {`${p.name} · round ${q.round}: ${q.sentiment} (${pct(q.intensity)} intensity). ${q.reasons?.[0] || ""} Stance: ${q.stanceLabel}.`}
                    </title>
                  </circle>
                ))}
              </g>
            );
          })}
        </svg>
      </div>

      <h4 className="si-h">Negotiation stance by round</h4>
      <div className="si-stance-wrap">
        <table className="si-stance">
          <thead>
            <tr>
              <th />
              {roundList.map((r) => (
                <th key={r}>R{r}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {journey.participants.map((p, i) => (
              <tr key={p.agentId}>
                <th>
                  <i style={{ background: colors[i % colors.length] }} /> {p.name}
                </th>
                {roundList.map((r) => {
                  const b = p.byRound.find((x) => x.round === r);
                  if (!b) return <td key={r} className="muted">–</td>;
                  return (
                    <td key={r} className={STANCE_CLASS[b.direction] || "muted"} title={`${STANCE_NAME[b.direction] || b.stanceLabel}${b.standingUtility != null ? ` · ${pct(b.standingUtility)} of ideal` : ""}`}>
                      {STANCE_SYMBOL[b.direction] || "•"}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="si-key">
          {Object.entries(STANCE_SYMBOL).slice(0, 6).map(([k, sym]) => (
            <span key={k}>
              <b>{sym}</b> {STANCE_NAME[k]}
            </span>
          ))}
        </p>
      </div>

      <div className="si-people">
        {journey.participants.map((p, i) => {
          const changes = p.transitions.filter((t) => t.changed);
          return (
            <div key={p.agentId} className="si-person" style={{ borderTopColor: colors[i % colors.length] }}>
              <strong>
                {p.name} <small>{p.isHuman ? "(You)" : p.personality}</small>
              </strong>
              <p>
                <span className="si-pill" style={{ background: SENTIMENT_COLORS[p.summary.first] }}>{p.summary.first}</span> →{" "}
                <span className="si-pill" style={{ background: SENTIMENT_COLORS[p.summary.final] }}>{p.summary.final}</span>
                <small>
                  {" "}
                  {p.summary.shifts} shift{p.summary.shifts === 1 ? "" : "s"} · mostly {p.summary.dominant.toLowerCase()} · trend {p.summary.trend}
                </small>
              </p>
              {changes.length > 0 ? (
                <ul>
                  {changes.slice(0, 8).map((t) => (
                    <li key={`${t.fromRound}-${t.toRound}`}>
                      <b>
                        R{t.fromRound}→R{t.toRound}
                      </b>{" "}
                      {SENTIMENT_ICONS[t.from]} {t.from} → {SENTIMENT_ICONS[t.to]} {t.to}
                      <small> · {t.stance}</small>
                    </li>
                  ))}
                  {changes.length > 8 && <li className="muted">+ {changes.length - 8} more changes</li>}
                </ul>
              ) : (
                <p className="muted">Sentiment stayed the same from round to round.</p>
              )}
              <small className="si-stance-count">
                Stance: {p.summary.stanceShifts.softened} softened · {p.summary.stanceShifts.hardened} hardened · {p.summary.stanceShifts.steady} held
              </small>
            </div>
          );
        })}
      </div>
    </div>
  );
}
