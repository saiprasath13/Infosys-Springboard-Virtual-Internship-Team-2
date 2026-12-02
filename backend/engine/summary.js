"use strict";
/**
 * Post-Interaction Summary Agent.
 *
 * Runs automatically when a negotiation ends (agreement or breakdown) and produces:
 *   - the outcome (Agreement / No Agreement) with the final terms
 *   - a chronological list of key events (offers, counteroffers, responses, mediator moves)
 *   - the Resolution Quality Score (0-100) with its four components
 *   - strengths, weaknesses and personalised recommendations for every agent
 *   - the sentiment journey of both participants (from the Sentiment Tracking module)
 *
 * All numbers are computed deterministically from the negotiation record. When an LLM is
 * configured it additionally writes the narrative paragraph; its output is validated and the
 * rule-based narrative is used if the call fails (same safety pattern as the reasoning engine).
 */
const U = require("./utility");

const clamp = (x, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
const sum = (xs) => xs.reduce((s, x) => s + x, 0);
const avg = (xs) => (xs.length ? sum(xs) / xs.length : 0);
const pct = (x) => `${Math.round(x * 100)}%`;
const round1 = (x) => Math.round(x * 10) / 10;

const SCORE_WEIGHTS = { goal: 35, agreement: 25, concessions: 20, effectiveness: 20 };
const STAGE_POINTS = [1, 0.72, 0.52, 0.36]; // direct / mediator compromise / stance revision / final round
const STAGE_NAMES = ["directly between the parties", "after the mediator's compromise", "after both sides revised their stance", "in the final round"];

const EVENT_LABELS = {
  offer: "Offer",
  counter: "Counteroffer",
  accept: "Accepted",
  reject: "Rejected",
  final_offer: "Final offer",
  mediator_proposal: "Mediator compromise",
  stance_request: "Stance revision requested",
  final_round: "Final round",
  outcome: "Outcome",
  system: "Notice",
};

function gradeFor(score) {
  if (score >= 85) return "Excellent";
  if (score >= 70) return "Good";
  if (score >= 50) return "Fair";
  if (score >= 30) return "Poor";
  return "Failed";
}

// ---------------------------------------------------------------------------------------------
// Per-agent statistics
// ---------------------------------------------------------------------------------------------
function agentStats(o, agent) {
  const others = o.agents.filter((a) => a.id !== agent.id);
  const own = o.turns.filter((t) => t.speaker.id === agent.id && t.reasoning);
  const proposals = own.filter((t) => ["offer", "counter", "final_offer"].includes(t.decision) && t.offer);
  const rejections = own.filter((t) => t.decision === "reject");
  const accepts = own.filter((t) => t.decision === "accept");
  const utilityOf = (offer) => U.utility(agent, offer);

  const metricsOf = (t) => t.reasoning?.metrics?.concession?.amount || 0;
  const concessions = own.map((t) => ({ round: t.round, amount: t.offer && t.decision !== "accept" ? metricsOf(t) : 0 }));
  const total = sum(concessions.map((c) => c.amount));
  const real = concessions.filter((c) => c.amount > 0.01);
  const rounds = Math.max(1, o.outcome?.rounds || Math.ceil(o.agentTurnCount / o.N));
  const earlyCut = Math.ceil(rounds * 0.4);
  const early = sum(concessions.filter((c) => c.round <= earlyCut).map((c) => c.amount));
  const byRound = {};
  concessions.forEach((c) => (byRound[c.round] = (byRound[c.round] || 0) + c.amount));

  // reciprocity: when the other side conceded, did this agent concede in its next proposal?
  let opportunities = 0;
  let reciprocated = 0;
  for (let k = 0; k < o.turns.length; k++) {
    const t = o.turns[k];
    if (t.speaker.id !== agent.id || !t.reasoning || !["offer", "counter", "final_offer"].includes(t.decision)) continue;
    let prev = null;
    for (let j = k - 1; j >= 0; j--) {
      if (o.turns[j].reasoning && o.turns[j].speaker.id !== agent.id) {
        prev = o.turns[j];
        break;
      }
    }
    if (prev && prev.offer && prev.decision !== "accept" && metricsOf(prev) > 0.02) {
      opportunities += 1;
      if (metricsOf(t) > 0.01) reciprocated += 1;
    }
  }

  let unreasonable = 0;
  for (const t of proposals) {
    if (others.some((x) => U.hardViolations(x, o.scenario, t.offer, 0).length > 0)) unreasonable += 1;
  }
  let repeated = 0;
  for (let k = 1; k < proposals.length; k++) {
    if (U.distance(o.scenario, proposals[k].offer, proposals[k - 1].offer) <= 0.02) repeated += 1;
  }

  const agreed = o.outcome?.status === "agreed";
  const finalUtility = agreed ? o.outcome.utilities[agent.id] : null;
  const belowLimit = agreed && (o.outcome.violations?.[agent.id] || []).length > 0;
  const standing = o.memory[agent.id].standingOffer;
  const topIssue = [...o.scenario.issues].sort((a, b) => agent.preferences[b.id].weight - agent.preferences[a.id].weight)[0];
  const journey = o.sentiment.journey().participants.find((p) => p.agentId === agent.id);

  return {
    agentId: agent.id,
    name: agent.name,
    role: agent.role,
    personality: o.config.personalities[agent.id],
    isHuman: o.isHuman(agent.id),
    openingUtility: proposals.length ? utilityOf(proposals[0].offer) : null,
    finalUtility,
    // A deal beyond the agent's walk-away limit has a negative utility; goal achievement never goes below 0%.
    goalAchievement: agreed ? Math.max(0, finalUtility) : 0,
    belowLimit,
    lastStandingUtility: standing ? utilityOf(standing) : null,
    offersMade: proposals.length,
    rejections: rejections.length,
    accepts: accepts.length,
    totalConcession: Number(total.toFixed(3)),
    concessionCount: real.length,
    avgConcession: real.length ? Number((total / real.length).toFixed(3)) : 0,
    largestConcession: Number(Math.max(0, ...concessions.map((c) => c.amount)).toFixed(3)),
    earlyConcessionShare: total > 0 ? Number((early / total).toFixed(2)) : 0,
    concessionByRound: Object.fromEntries(Object.entries(byRound).map(([k, v]) => [k, Number(v.toFixed(3))])),
    reciprocity: opportunities ? Number((reciprocated / opportunities).toFixed(2)) : null,
    reciprocityOpportunities: opportunities,
    unreasonableOffers: unreasonable,
    repeatedOffers: repeated,
    topIssue: { id: topIssue.id, label: topIssue.label, weight: agent.preferences[topIssue.id].weight },
    sentiment: {
      first: journey.summary.first,
      final: journey.summary.final,
      dominant: journey.summary.dominant,
      trend: journey.summary.trend,
      frustratedTurns: journey.summary.counts.Frustrated,
      disappointedTurns: journey.summary.counts.Disappointed,
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Resolution Quality Score
// ---------------------------------------------------------------------------------------------
function resolutionScore(o, stats) {
  const agreed = o.outcome.status === "agreed";
  const stage = o.outcome.resolutionStage || 0;
  const maxRounds = o.maxRounds;
  const rounds = o.outcome.rounds;
  const utils = agreed ? Object.values(o.outcome.utilities).map((u) => Math.max(0, u)) : [];

  // 1. Goal achievement (did each side get what it wanted?)
  let goalRatio = 0;
  let goalNote = "No agreement, so neither side's goals were met.";
  if (agreed) {
    goalRatio = clamp((0.6 * avg(utils) + 0.4 * Math.min(...utils)) / 0.6);
    goalNote = `Average goal achievement ${pct(avg(utils))}; weakest side reached ${pct(Math.min(...utils))} of its ideal outcome.`;
  }

  // 2. Agreement status (and how hard it was to get there)
  const agreementRatio = agreed ? STAGE_POINTS[Math.min(stage, 3)] : 0;
  const agreementNote = agreed
    ? `Agreement reached ${STAGE_NAMES[Math.min(stage, 3)]}.`
    : "No agreement was reached.";

  // 3. Concessions: balanced between the parties and reciprocated
  const totals = stats.map((s) => s.totalConcession);
  const maxC = Math.max(...totals);
  const balance = maxC > 0.02 ? 1 - (maxC - Math.min(...totals)) / maxC : 1;
  const recips = stats.filter((s) => s.reciprocity != null).map((s) => s.reciprocity);
  const reciprocity = recips.length ? avg(recips) : 1;
  let concessionRatio = 0.6 * balance + 0.4 * reciprocity;
  let concessionNote = `Concessions were ${balance >= 0.7 ? "well balanced" : balance >= 0.4 ? "somewhat uneven" : "one-sided"} (balance ${pct(balance)}); ${pct(reciprocity)} of the other side's concessions were reciprocated.`;
  if (!agreed) {
    concessionRatio *= 0.5;
    concessionNote += " Halved because the concessions did not lead to a deal.";
  }

  // 4. Negotiation effectiveness: speed, joint value and deadlock handling
  const efficiency = clamp(1 - (rounds - 1) / Math.max(1, maxRounds)) * (agreed ? 1 : 0.5);
  const joint = agreed ? clamp(sum(utils) / o.N) : 0;
  const deadlocks = o.deadlockEvents.length + (o.resolution.attempts.length > 1 ? o.resolution.attempts.length - 1 : 0);
  const deadlockFactor = 1 - Math.min(1, 0.2 * deadlocks);
  const effectivenessRatio = 0.4 * efficiency + 0.35 * joint + 0.25 * deadlockFactor;
  const roundsText = rounds > maxRounds ? `${rounds} rounds (limit ${maxRounds}, extended by the resolution steps)` : `${rounds} of ${maxRounds} rounds used`;
  const effectivenessNote = `${roundsText} (speed ${pct(efficiency)}), joint value ${pct(joint)}, ${deadlocks} resolution step(s) needed.`;

  const parts = [
    { id: "goal", label: "Goal achievement", max: SCORE_WEIGHTS.goal, ratio: goalRatio, note: goalNote },
    { id: "agreement", label: "Agreement status", max: SCORE_WEIGHTS.agreement, ratio: agreementRatio, note: agreementNote },
    { id: "concessions", label: "Concession quality", max: SCORE_WEIGHTS.concessions, ratio: concessionRatio, note: concessionNote },
    { id: "effectiveness", label: "Negotiation effectiveness", max: SCORE_WEIGHTS.effectiveness, ratio: effectivenessRatio, note: effectivenessNote },
  ].map((p) => ({ ...p, score: round1(p.max * clamp(p.ratio)), ratio: Number(clamp(p.ratio).toFixed(3)) }));
  const total = Math.round(sum(parts.map((p) => p.score)));
  return { score: total, grade: gradeFor(total), components: parts, balance: Number(balance.toFixed(3)), joint: Number(joint.toFixed(3)) };
}

// ---------------------------------------------------------------------------------------------
// Strengths, weaknesses and recommendations
// ---------------------------------------------------------------------------------------------
function assess(o, s) {
  const agreed = o.outcome.status === "agreed";
  const stage = o.outcome.resolutionStage || 0;
  const strengths = [];
  const weaknesses = [];
  const recs = [];
  const add = (list, title, detail) => list.push({ title, detail });
  const who = s.isHuman ? "You" : s.name;

  if (agreed && s.goalAchievement >= 0.5) add(strengths, "Strong outcome", `${who} secured ${pct(s.goalAchievement)} of the ideal outcome.`);
  else if (agreed && s.goalAchievement >= 0.3) add(strengths, "Solid, workable outcome", `${who} reached ${pct(s.goalAchievement)} of the ideal outcome without crossing any limit.`);
  if (s.openingUtility != null && s.openingUtility >= 0.8) add(strengths, "Ambitious anchor", `Opened at ${pct(s.openingUtility)} of the ideal outcome, leaving room to trade.`);
  if (s.offersMade > 0 && s.unreasonableOffers === 0) add(strengths, "Realistic proposals", "Every proposal stayed inside the other side's walk-away limits.");
  if (s.reciprocity != null && s.reciprocityOpportunities >= 2 && s.reciprocity >= 0.6) add(strengths, "Reciprocated concessions", `Answered ${pct(s.reciprocity)} of the other side's concessions with a move of its own.`);
  if (s.concessionCount >= 2 && s.avgConcession <= 0.06) add(strengths, "Disciplined, gradual concessions", `Average concession was only ${pct(s.avgConcession)} per move.`);
  if (agreed && stage === 0) add(strengths, "Closed without mediation", "The parties settled between themselves.");
  if (agreed && o.outcome.violations && !(o.outcome.violations[s.agentId] || []).length) add(strengths, "Stayed within its limits", "The final deal respects every walk-away limit.");
  if (s.sentiment.frustratedTurns === 0 && s.offersMade >= 2) add(strengths, "Stayed composed", "No frustration was detected during the session.");
  if (!strengths.length) add(strengths, "Stayed engaged", `${who} kept responding to every proposal until the end.`);

  if (s.belowLimit) add(weaknesses, "Accepted a deal beyond its own walk-away limit", "The final terms break at least one of this side's own limits, so the deal is worse than walking away.");
  if (!agreed) add(weaknesses, "No deal reached", "The negotiation ended without an agreement, so none of this side's goals were met.");
  else if (s.goalAchievement < 0.3 && !s.belowLimit) add(weaknesses, "Low goal achievement", `Only ${pct(s.goalAchievement)} of the ideal outcome was reached.`);
  if (s.totalConcession >= 0.2 && s.earlyConcessionShare >= 0.6) add(weaknesses, "Conceded too much too early", `${pct(s.earlyConcessionShare)} of all concessions were made in the first rounds.`);
  if (s.unreasonableOffers >= 2) add(weaknesses, "Proposals outside the other side's limits", `${s.unreasonableOffers} proposal(s) broke the other side's walk-away limits and could not be accepted.`);
  if (s.repeatedOffers >= 2) add(weaknesses, "Repeated the same offer", `Re-sent a near-identical proposal ${s.repeatedOffers} time(s) without movement.`);
  if (s.rejections >= 3 && s.rejections > s.offersMade) add(weaknesses, "Rejected more than it proposed", `${s.rejections} rejections against ${s.offersMade} proposals.`);
  if (s.reciprocity != null && s.reciprocityOpportunities >= 2 && s.reciprocity < 0.35) add(weaknesses, "Rarely reciprocated", `Answered only ${pct(s.reciprocity)} of the other side's concessions.`);
  if (agreed && stage >= 1) add(weaknesses, "Needed outside help to close", `The deal needed the mediator (resolution stage ${stage}).`);
  if (s.sentiment.frustratedTurns >= 2) add(weaknesses, "Became frustrated", `Frustration appeared in ${s.sentiment.frustratedTurns} turns, which usually hardens positions.`);
  if (!weaknesses.length) add(weaknesses, "No major weakness detected", agreed ? `Joint value was ${pct(o.outcome.jointUtility / o.N)}; there is still room to find trades that help both sides.` : "—");

  // --- personalised recommendations -----------------------------------------------------------
  const has = (t) => weaknesses.some((w) => w.title === t);
  const persona = s.isHuman ? null : s.personality; // a human has no AI personality profile
  if (s.belowLimit) recs.push("Before you accept, compare the terms with your own walk-away limits. If a term is outside them, make a counteroffer instead — the other side can still move.");
  if (!agreed) {
    recs.push(
      persona === "Aggressive"
        ? `Your Aggressive profile held out for ${s.offersMade} proposals without a deal. Start conceding on your lowest-weight issues one round earlier, and keep ${s.topIssue.label.toLowerCase()} (${pct(s.topIssue.weight)} of your weight) as the issue you protect.`
        : `Signal flexibility earlier: trade the issues you value least first and ask for movement on ${s.topIssue.label.toLowerCase()} in return.`
    );
  }
  if (has("Conceded too much too early")) recs.push(`Hold your first two or three moves smaller than ${pct(Math.max(0.03, s.avgConcession / 2))} and wait for the other side to move before giving more.`);
  if (has("Proposals outside the other side's limits")) recs.push("Test proposals against what the other side has already rejected; a rejection that names a limit tells you the boundary to stay inside.");
  if (has("Repeated the same offer")) recs.push("When an offer is rejected, change at least one term. Repeating it is the fastest way to trigger deadlock detection.");
  if (has("Rejected more than it proposed")) recs.push("Pair every rejection with a counteroffer so the other side knows what would work.");
  if (has("Rarely reciprocated")) recs.push("Reward every concession from the other side with a visible move of your own — it keeps the exchange alive.");
  if (has("Needed outside help to close")) recs.push("Look for a middle ground yourself once both standing offers are within reach, instead of waiting for the mediator's compromise.");
  if (has("Became frustrated")) recs.push("When talks stall, summarise what has been agreed and ask the other side which issue matters most to them.");
  if (has("Low goal achievement")) recs.push(`Anchor higher and protect ${s.topIssue.label.toLowerCase()} (${pct(s.topIssue.weight)} of your weight); concede on lower-priority issues first.`);
  if (persona === "Risk-Averse" && s.goalAchievement < 0.3 && agreed) recs.push("Your Risk-Averse profile concedes early to secure certainty; try a slightly higher opening ask to improve the final deal.");
  if (persona === "Collaborative" && s.goalAchievement < 0.3 && agreed) recs.push("Collaboration worked, but a firmer first offer would have raised your share of the outcome.");
  if (persona === "Aggressive" && agreed && stage >= 2) recs.push("Firm opening positions are fine, but a modest concession by round 3 would have avoided the long stand-off.");
  if (recs.length < 2) recs.push(`Keep protecting ${s.topIssue.label.toLowerCase()} and look for trades on issues the other side values more than you do.`);
  if (recs.length < 2 && agreed) recs.push("Next time, try to close without mediation by moving to the midpoint once both offers are within 15% of each other.");
  return { strengths: strengths.slice(0, 5), weaknesses: weaknesses.slice(0, 5), recommendations: recs.slice(0, 5) };
}

// ---------------------------------------------------------------------------------------------
// Events and narrative
// ---------------------------------------------------------------------------------------------
function keyEvents(o) {
  let proposals = 0;
  return o.turns.map((t) => {
    const isProposal = ["offer", "counter", "final_offer"].includes(t.decision);
    if (isProposal) proposals += 1;
    const major = ["accept", "outcome", "mediator_proposal", "stance_request", "final_round", "final_offer"].includes(t.type) || (isProposal && proposals === 1);
    return {
      turn: t.turn,
      round: t.round,
      speakerId: t.speaker.id,
      speaker: t.speaker.name,
      type: t.type,
      label: EVENT_LABELS[t.type] || t.type,
      text: String(t.message || "").slice(0, 240),
      terms: t.offer && t.decision !== "accept" && t.type !== "outcome" ? U.describeOffer(o.scenario, t.offer) : null,
      significance: major ? "major" : "normal",
    };
  });
}

function highlights(o, stats) {
  const out = [];
  const firsts = o.agents.map((a) => o.turns.find((t) => t.speaker.id === a.id && t.offer && t.reasoning && t.decision !== "accept")).filter(Boolean);
  if (firsts.length >= 2) {
    const gap = U.distance(o.scenario, firsts[0].offer, firsts[1].offer);
    out.push(`The opening positions were ${pct(gap)} apart on average.`);
  }
  for (const s of stats) {
    const first = o.turns.find((t) => t.speaker.id === s.agentId && (t.reasoning?.metrics?.concession?.amount || 0) > 0.02);
    if (first) out.push(`${s.name} made its first real concession in round ${first.round}.`);
  }
  o.resolution.attempts.forEach((a) => out.push(`${a.name}: ${a.result}.`));
  if (o.outcome.status === "agreed") {
    const closing = [...o.turns].reverse().find((t) => t.type === "accept");
    if (closing) out.push(`${closing.speaker.name} accepted the final proposal in round ${closing.round}.`);
  } else {
    out.push(o.outcome.reason || "The negotiation ended without an agreement.");
  }
  return out;
}

function ruleNarrative(o, stats, score) {
  const sc = o.scenario.title;
  const agreed = o.outcome.status === "agreed";
  const names = stats.map((s) => s.name).join(" and ");
  const parts = [];
  if (agreed) {
    parts.push(`${names} reached an agreement in the ${sc} after ${o.outcome.rounds} round(s), ${STAGE_NAMES[Math.min(o.outcome.resolutionStage || 0, 3)]}.`);
    parts.push(stats.map((s) => `${s.name} reached ${pct(s.goalAchievement)} of its ideal outcome`).join(" and ") + ".");
  } else {
    parts.push(`${names} could not agree in the ${sc}; the negotiation ended after ${o.outcome.rounds} round(s). ${o.outcome.reason || ""}`.trim());
  }
  parts.push(`The Resolution Quality Score is ${score.score}/100 (${score.grade}).`);
  const arcs = stats.map((s) => `${s.name} moved from ${s.sentiment.first?.toLowerCase() || "neutral"} to ${s.sentiment.final?.toLowerCase() || "neutral"}`);
  parts.push(`Sentiment journey: ${arcs.join("; ")}.`);
  return parts.join(" ");
}

function sessionRecommendations(o, stats, score) {
  const recs = [];
  const p = stats.filter((s) => !s.isHuman).map((s) => s.personality);
  if (p.length >= 2 && p.every((x) => x === "Aggressive")) recs.push("Both sides were Aggressive: pairing one Aggressive agent with a Collaborative or Risk-Averse one reaches agreement faster in the simulation.");
  if (o.outcome.status !== "agreed") recs.push("Review the final rounds: a deadlock that survives the mediator usually means both sides held their last offers for too long.");
  if (score.balance < 0.4 && o.outcome.status === "agreed") recs.push("Concessions were one-sided. Aim for each side to give roughly the same amount before closing.");
  if (o.outcome.status === "agreed" && (o.outcome.resolutionStage || 0) === 0 && score.score >= 70) recs.push("This session is a good template: direct agreement with balanced concessions.");
  return recs;
}

// ---------------------------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------------------------
function buildSummary(o) {
  if (!o.outcome) throw new Error("The negotiation has not finished yet.");
  const stats = o.agents.map((a) => agentStats(o, a));
  const score = resolutionScore(o, stats);
  const agents = stats.map((s) => ({ ...s, ...assess(o, s) }));
  const agreed = o.outcome.status === "agreed";
  const outcome = {
    status: o.outcome.status,
    label: agreed ? "Agreement" : "No Agreement",
    terms: o.outcome.terms,
    termsText: agreed ? U.describeOffer(o.scenario, o.outcome.terms) : null,
    utilities: o.outcome.utilities,
    jointUtility: o.outcome.jointUtility ?? null,
    balance: o.outcome.balance ?? null,
    rounds: o.outcome.rounds,
    maxRounds: o.maxRounds,
    extendedBeyondLimit: o.outcome.rounds > o.maxRounds,
    resolutionStage: o.outcome.resolutionStage || 0,
    resolvedBy: agreed ? STAGE_NAMES[Math.min(o.outcome.resolutionStage || 0, 3)] : null,
    reason: o.outcome.reason || null,
  };
  return {
    agent: "Post-Interaction Summary Agent",
    generatedAt: o.now().toISOString(),
    sessionId: o.id,
    mode: o.mode,
    scenario: { id: o.scenario.id, title: o.scenario.title },
    headline: agreed
      ? `Agreement reached in ${outcome.rounds} round(s) — Resolution Quality ${score.score}/100 (${score.grade})`
      : `No agreement after ${outcome.rounds} round(s) — Resolution Quality ${score.score}/100 (${score.grade})`,
    narrative: ruleNarrative(o, stats, score),
    narrativeSource: "rule-based",
    outcome,
    resolutionScore: score,
    highlights: highlights(o, stats),
    keyEvents: keyEvents(o),
    agents,
    sessionRecommendations: sessionRecommendations(o, stats, score),
    deadlock: { events: o.deadlockEvents, attempts: o.resolution.attempts },
    sentiment: o.sentiment.journey(),
  };
}

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("LLM request timed out")), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

class SummaryAgent {
  constructor({ llm = null, logger = console, timeoutMs = 12000 } = {}) {
    this.llm = llm;
    this.logger = logger;
    this.timeoutMs = timeoutMs;
  }

  async generate(o) {
    const summary = buildSummary(o);
    if (!this.llm) return summary;
    try {
      const facts = {
        scenario: summary.scenario.title,
        outcome: summary.outcome.label,
        rounds: summary.outcome.rounds,
        score: summary.resolutionScore.score,
        components: summary.resolutionScore.components.map((c) => `${c.label}: ${c.score}/${c.max}`),
        agents: summary.agents.map((a) => ({ name: a.name, personality: a.personality, goalAchievement: a.goalAchievement, strengths: a.strengths.map((x) => x.title), weaknesses: a.weaknesses.map((x) => x.title), sentiment: `${a.sentiment.first} -> ${a.sentiment.final}` })),
        highlights: summary.highlights,
      };
      const raw = await withTimeout(
        this.llm.generateJSON({
          system:
            "You are the Post-Interaction Summary Agent of a negotiation simulator. Write a neutral, factual 3-4 sentence summary of the negotiation from the facts given. Use only the supplied facts; do not invent numbers. Reply with JSON only: {\"narrative\": string}.",
          prompt: JSON.stringify(facts),
        }),
        this.timeoutMs
      );
      const text = typeof raw?.narrative === "string" ? raw.narrative.trim() : "";
      if (text.length >= 40 && text.length <= 1200) {
        summary.narrative = text;
        summary.narrativeSource = "llm";
      } else {
        this.logger.warn?.("Summary LLM output rejected; using the rule-based narrative.");
      }
    } catch (error) {
      this.logger.warn?.(`Summary LLM call failed (${error.message}); using the rule-based narrative.`);
    }
    return summary;
  }
}

module.exports = { SummaryAgent, buildSummary, gradeFor, SCORE_WEIGHTS };
