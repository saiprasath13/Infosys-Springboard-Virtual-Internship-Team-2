"use strict";
const U = require("./utility");

/** Markdown transcript of a finished (or running) session state. */
function toMarkdown(state) {
  const sc = state.scenario;
  const lines = [];
  lines.push(`# ${sc.title} — ${state.mode === "practice" ? "Practice Mode (Human vs AI)" : "AI vs AI"}`);
  lines.push("");
  lines.push(`- Engine: ${state.engine}`);
  lines.push(`- Agents: ${state.configuration.agents.map((a) => `${a.name} (${a.role}, ${a.personality}${a.isHuman ? ", human" : ""})`).join("; ")}`);
  lines.push(`- Maximum rounds: ${state.maxRounds}`);
  lines.push(`- Result: **${state.outcome ? state.outcome.status : state.status}**`);
  lines.push("");
  for (const t of state.turns) {
    const label = String(t.type).replace(/_/g, " ").toUpperCase();
    if (!t.reasoning) {
      lines.push(`> **${t.speaker.name}** [${label}] — ${t.message}`);
      lines.push("");
      continue;
    }
    lines.push(`### Round ${t.round} · ${t.speaker.name} (${t.speaker.personality}) — ${label}`);
    lines.push("");
    lines.push(t.message);
    lines.push("");
    if (t.offer && t.decision !== "accept") {
      lines.push(`Terms: ${sc.issues.map((i) => `${i.label} ${U.formatValue(i, t.offer[i.id])}`).join(" · ")}`);
      lines.push("");
    }
    if (t.offerScores && t.decision !== "accept") {
      lines.push(`Satisfaction of this offer: ${Object.entries(t.offerScores).map(([id, v]) => `${id} ${U.pct(v)}`).join(", ")}`);
      lines.push("");
    }
    lines.push(`*Reasoning (${t.reasoning.source}): ${t.reasoning.explanation}*`);
    lines.push("");
  }
  if (state.outcome) {
    lines.push("## Outcome");
    lines.push("");
    lines.push(state.outcome.summary);
    if (state.outcome.utilities) {
      lines.push("");
      lines.push(Object.entries(state.outcome.utilities).map(([id, v]) => `- ${id}: ${U.pct(v)} of ideal outcome`).join("\n"));
    }
    if (state.resolution.attempts.length) {
      lines.push("");
      lines.push("Resolution attempts: " + state.resolution.attempts.map((a) => `${a.name} → ${a.result}`).join("; "));
    }
  }
  return lines.join("\n");
}

module.exports = { toMarkdown };
