"use strict";
/**
 * Sentiment Tracking Module.
 *
 * Tracks the emotional state and the negotiation stance of every participant (Buyer and
 * Seller, or any other pair of roles) turn by turn, and turns the log into a "sentiment
 * journey" that the Post-Interaction Summary and the Arena display as a timeline.
 *
 * Sentiments: Neutral · Interested · Confident · Frustrated · Disappointed
 *
 * The classifier is deterministic and auditable (every label comes with the reasons that
 * produced it). It looks at the decision taken, how good the incoming offer was for the
 * agent compared with its own target, whether the other side is moving, how much the agent
 * had to concede, repeated rejections and deadlock status. For human messages (and LLM
 * written messages) a small keyword lexicon is used as an additional cue.
 */
const SENTIMENTS = ["Neutral", "Interested", "Confident", "Frustrated", "Disappointed"];

/** Valence used for charts: positive = constructive, negative = strained. */
const VALENCE = { Confident: 2, Interested: 1, Neutral: 0, Disappointed: -1, Frustrated: -2 };

const clamp = (x, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));

const CUES = {
  frustrated: /\b(ridiculous|unacceptable|absurd|insulting|insult|waste of (my )?time|fed up|outrageous|enough of this|joke|not serious|stop wasting)\b/i,
  disappointed: /\b(disappoint\w*|expected more|unfortunately|sadly|let down|regret|too bad|underwhelm\w*)\b/i,
  confident: /\b(confident|non-negotiable|firm|final word|strong position|certain|take it or leave it|i am sure|we are sure)\b/i,
  interested: /\b(interested|open to|willing|let'?s work|sounds good|happy to|glad|great|how about|meet in the middle|collaborat\w*|win-win)\b/i,
};

function textCue(message) {
  if (!message || typeof message !== "string") return null;
  for (const key of ["frustrated", "disappointed", "confident", "interested"]) {
    if (CUES[key].test(message)) return key;
  }
  return null;
}

/**
 * Classify one agent turn.
 * input: {
 *   decision, hasIncoming, incomingUtility, previousIncomingUtility, ownUtility, target,
 *   concession, violationCount, rejectionStreak, deadlockStatus, phase, mediated,
 *   message, useText
 * }
 */
function classifyTurn(i) {
  const inc = i.incomingUtility;
  const own = i.ownUtility;
  const gapToTarget = inc != null && i.target != null ? i.target - inc : null;
  const improving = inc != null && i.previousIncomingUtility != null ? inc - i.previousIncomingUtility : null;
  let sentiment = "Neutral";
  let intensity = 0.3;
  const reasons = [];
  const set = (s, v, why) => {
    sentiment = s;
    intensity = clamp(v);
    reasons.push(why);
  };

  if (i.decision === "accept") {
    const u = inc ?? 0;
    if (u >= 0.5) set("Confident", 0.55 + (u - 0.5), "Accepted a deal that delivers a strong share of its goals.");
    else if (u >= 0.25) set("Interested", 0.5 + u / 2, "Accepted a fair deal that moves it toward its goals.");
    else set("Disappointed", 0.55 + (0.25 - u), "Accepted reluctantly — the deal is close to its walk-away limit.");
  } else if (i.decision === "reject") {
    if (i.phase === "final") set("Disappointed", 0.7, "The best-and-final offer was not good enough.");
    else if (i.rejectionStreak >= 3 || i.deadlockStatus === "deadlock") set("Frustrated", 0.6 + Math.min(0.3, 0.05 * (i.rejectionStreak || 0)), "Repeated rejections / the negotiation is deadlocked.");
    else if (i.violationCount > 0) set("Disappointed", 0.6, "The offer broke one of its walk-away limits.");
    else if (i.rejectionStreak === 2) set("Disappointed", 0.5, "Second rejection in a row; the other side is not moving enough.");
    else if (gapToTarget != null && gapToTarget > 0.3) set("Disappointed", 0.45 + gapToTarget / 2, "The offer is far below what it expected.");
    else if (own != null && own >= 0.6) set("Confident", 0.55, "Holding a strong position and declining to move.");
    else set("Neutral", 0.35, "Declined the offer; position unchanged.");
  } else if (i.decision === "final_offer") {
    if (own != null && own >= 0.4) set("Confident", 0.5, "Put forward a best-and-final offer it can live with.");
    else set("Disappointed", 0.6, "Forced to concede heavily in its best-and-final offer.");
  } else if (!i.hasIncoming) {
    if (own != null && own >= 0.75) set("Confident", 0.6, "Opened with an ambitious position.");
    else set("Neutral", 0.3, "Opened the negotiation.");
  } else if (i.mediated) {
    set("Interested", 0.55, "Engaged with the mediator's compromise.");
  } else if ((improving != null && improving >= 0.03) || (gapToTarget != null && gapToTarget <= 0.1)) {
    set("Interested", 0.55 + (improving != null ? Math.min(0.3, improving * 2) : 0), "The other side is moving toward its target.");
  } else if (i.concession >= 0.05 && (improving == null || improving <= 0.01)) {
    set("Disappointed", 0.5 + Math.min(0.3, i.concession), "Conceded but the other side did not reciprocate.");
  } else if (i.deadlockStatus === "warning") {
    set("Frustrated", 0.5, "The negotiation is starting to stall.");
  } else if (own != null && own >= 0.65 && !(i.concession > 0.01)) {
    set("Confident", 0.5, "Maintaining a strong position without conceding.");
  } else {
    set("Neutral", 0.35, "Exchanging proposals; no strong signal either way.");
  }

  if (i.useText) {
    const cue = textCue(i.message);
    if (cue === "frustrated" && sentiment !== "Frustrated") set("Frustrated", Math.max(intensity, 0.7), "Wording of the message signals frustration.");
    else if (cue === "disappointed" && ["Neutral", "Interested"].includes(sentiment)) set("Disappointed", Math.max(intensity, 0.55), "Wording of the message signals disappointment.");
    else if (cue === "confident" && sentiment === "Neutral") set("Confident", 0.5, "Wording of the message signals confidence.");
    else if (cue === "interested" && sentiment === "Neutral") set("Interested", 0.5, "Wording of the message signals interest.");
  }
  return { sentiment, intensity: Number(intensity.toFixed(2)), valence: VALENCE[sentiment], reasons };
}

/** How the agent's negotiating position moved in this turn. */
function classifyStance({ decision, hadStanding, hasOffer, standingBefore, standingAfter, eps = 0.02 }) {
  if (decision === "accept") return { direction: "agreed", label: "Accepted the deal", delta: 0 };
  if (decision === "final_offer") return { direction: "final", label: "Best-and-final offer", delta: standingBefore != null && standingAfter != null ? standingAfter - standingBefore : 0 };
  if (!hasOffer) return { direction: "steady", label: "Holding position", delta: 0 };
  if (!hadStanding) return { direction: "opening", label: "Opening position", delta: 0 };
  const delta = standingAfter - standingBefore;
  if (delta <= -0.03) return { direction: "softened", label: "Softened (conceded)", delta };
  if (delta >= eps) return { direction: "hardened", label: "Hardened (asked for more)", delta };
  return { direction: "steady", label: "Holding position", delta };
}

class SentimentTracker {
  constructor(agents, { humanAgentId = null } = {}) {
    this.agents = agents;
    this.humanAgentId = humanAgentId;
    this.entries = [];
    this.state = Object.fromEntries(agents.map((a) => [a.id, { rejectionStreak: 0, lastIncoming: null, lastStanding: null, rejections: 0 }]));
  }

  recordTurn(t) {
    const st = this.state[t.agentId];
    if (!st) return null;
    st.rejectionStreak = t.decision === "reject" ? st.rejectionStreak + 1 : 0;
    if (t.decision === "reject") st.rejections += 1;
    const cls = classifyTurn({
      decision: t.decision,
      hasIncoming: !!t.hasIncoming,
      incomingUtility: t.incomingUtility ?? null,
      previousIncomingUtility: st.lastIncoming,
      ownUtility: t.ownUtility ?? null,
      target: t.target ?? null,
      concession: t.concession || 0,
      violationCount: t.violationCount || 0,
      rejectionStreak: st.rejectionStreak,
      deadlockStatus: t.deadlockStatus,
      phase: t.phase,
      mediated: !!t.mediated,
      message: t.message,
      useText: !!t.useText,
    });
    const stance = classifyStance({
      decision: t.decision,
      hadStanding: st.lastStanding != null,
      hasOffer: !!t.hasOffer,
      standingBefore: st.lastStanding,
      standingAfter: t.ownUtility ?? null,
    });
    if (t.incomingUtility != null) st.lastIncoming = t.incomingUtility;
    if (t.ownUtility != null && t.hasOffer) st.lastStanding = t.ownUtility;
    const entry = {
      turn: t.turn,
      round: t.round,
      agentId: t.agentId,
      decision: t.decision,
      final: false,
      sentiment: cls.sentiment,
      intensity: cls.intensity,
      valence: cls.valence,
      reasons: cls.reasons,
      stance: { ...stance, standingUtility: t.ownUtility ?? null, target: t.target ?? null },
    };
    this.entries.push(entry);
    return entry;
  }

  /** Final emotional state of each participant once the negotiation is over. */
  recordOutcome({ status, utilities, round, turn }) {
    for (const a of this.agents) {
      const st = this.state[a.id];
      const last = [...this.entries].reverse().find((e) => e.agentId === a.id);
      let sentiment;
      let intensity;
      const reasons = [];
      let label = "Walked away";
      let direction = "walked-away";
      if (status === "agreed") {
        const u = utilities?.[a.id] ?? 0;
        direction = "agreed";
        label = "Agreed";
        if (u >= 0.5) (sentiment = "Confident"), (intensity = 0.7), reasons.push("Closed the deal with a strong share of its goals.");
        else if (u >= 0.25) (sentiment = "Interested"), (intensity = 0.55), reasons.push("Closed a fair deal.");
        else (sentiment = "Disappointed"), (intensity = 0.6), reasons.push("Closed a deal near its walk-away limit.");
      } else if (st.rejections >= 3 || last?.sentiment === "Frustrated") {
        (sentiment = "Frustrated"), (intensity = 0.8), reasons.push("Left without a deal after repeated rejections.");
      } else {
        (sentiment = "Disappointed"), (intensity = 0.7), reasons.push("Left without a deal.");
      }
      this.entries.push({
        turn,
        round,
        agentId: a.id,
        decision: "outcome",
        final: true,
        sentiment,
        intensity,
        valence: VALENCE[sentiment],
        reasons,
        stance: { direction, label, delta: 0, standingUtility: utilities?.[a.id] ?? last?.stance?.standingUtility ?? null, target: null },
      });
    }
  }

  /**
   * Build the journey. `hideFor` lists agent ids whose private numbers must not be shown
   * (the AI opponent in Practice Mode while the negotiation is running).
   */
  journey({ hideFor = [] } = {}) {
    const hide = new Set(hideFor);
    const maxRound = this.entries.reduce((m, e) => Math.max(m, e.round), 0);
    const participants = this.agents.map((a) => {
      const hidden = hide.has(a.id);
      const points = this.entries
        .filter((e) => e.agentId === a.id)
        .map((e) => ({
          ...e,
          stance: hidden ? { ...e.stance, delta: null, standingUtility: null, target: null } : e.stance,
        }));
      const byRound = [];
      for (let r = 1; r <= maxRound; r++) {
        const inRound = points.filter((p) => p.round === r);
        if (!inRound.length) continue;
        const last = inRound[inRound.length - 1];
        const moves = inRound.filter((p) => !p.final);
        const move = moves[moves.length - 1] || last;
        byRound.push({
          round: r,
          sentiment: last.sentiment,
          intensity: last.intensity,
          valence: last.valence,
          decision: move.decision,
          direction: move.stance.direction,
          stanceLabel: move.stance.label,
          standingUtility: move.stance.standingUtility,
          reasons: last.reasons,
        });
      }
      const transitions = [];
      for (let k = 1; k < byRound.length; k++) {
        const from = byRound[k - 1];
        const to = byRound[k];
        transitions.push({
          fromRound: from.round,
          toRound: to.round,
          from: from.sentiment,
          to: to.sentiment,
          changed: from.sentiment !== to.sentiment,
          shift: to.valence - from.valence,
          stance: to.stanceLabel,
        });
      }
      const counts = Object.fromEntries(SENTIMENTS.map((s) => [s, 0]));
      points.forEach((p) => (counts[p.sentiment] += 1));
      const dominant = SENTIMENTS.reduce((best, s) => (counts[s] > counts[best] ? s : best), "Neutral");
      const stanceShifts = { softened: 0, hardened: 0, steady: 0 };
      points.forEach((p) => {
        if (p.stance.direction in stanceShifts) stanceShifts[p.stance.direction] += 1;
      });
      const vals = byRound.map((b) => b.valence);
      const half = Math.max(1, Math.floor(vals.length / 2));
      const avg = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
      const delta = vals.length >= 2 ? avg(vals.slice(-half)) - avg(vals.slice(0, half)) : 0;
      return {
        agentId: a.id,
        name: a.name,
        role: a.role,
        personality: a.personality,
        isHuman: a.id === this.humanAgentId,
        points,
        byRound,
        transitions,
        summary: {
          first: byRound[0]?.sentiment || null,
          final: byRound[byRound.length - 1]?.sentiment || null,
          dominant,
          shifts: transitions.filter((t) => t.changed).length,
          counts,
          stanceShifts,
          trend: delta > 0.4 ? "improving" : delta < -0.4 ? "declining" : "stable",
        },
      };
    });
    return { sentiments: SENTIMENTS, valence: VALENCE, rounds: maxRound, participants };
  }
}

module.exports = { SENTIMENTS, VALENCE, SentimentTracker, classifyTurn, classifyStance, textCue };
