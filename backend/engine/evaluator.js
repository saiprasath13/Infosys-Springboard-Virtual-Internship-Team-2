"use strict";
/**
 * Counteroffer Evaluation & Concession Module (Task 3).
 *
 * Given an agent, its personality and everything it knows, `planTurn` decides:
 *
 *   ACCEPT  – the incoming offer sufficiently satisfies the agent's objectives
 *   COUNTER – the offer has potential but needs modification (a concession is
 *             computed and a counteroffer is built)
 *   REJECT  – the offer is unacceptable (violates a hard constraint, or is far
 *             below the agent's target). The agent concedes nothing and restates
 *             its standing position.
 *   OFFER   – no incoming offer to evaluate (opening offer, or a revised offer
 *             after the other side rejected without proposing terms)
 *
 * Concession model = time-dependent tactic (personality `beta`) combined with a
 * behaviour-dependent tactic (reciprocity: mirrors the other side's last
 * concession). Decisions are deterministic and auditable; the LLM engine only
 * words the response and may fine-tune trade-offs inside the band computed here.
 */
const U = require("./utility");

function timeFraction(agentTurnIndex, maxTurns) {
  if (maxTurns <= 1) return 1;
  return U.clamp(agentTurnIndex / (maxTurns - 1), 0, 1);
}

/** Aspiration (target utility) the agent would have purely because of time. */
function timeTarget(profile, t, shift = 0) {
  const alpha = Math.pow(t, 1 / profile.beta);
  const target = profile.uStart - (profile.uStart - profile.uReserve) * alpha - shift;
  return Math.max(target, profile.uReserve);
}

function evaluateIncoming(agent, scenario, offer, profile, margin) {
  return {
    utility: U.utility(agent, offer),
    scores: U.issueScores(agent, scenario, offer),
    violations: U.hardViolations(agent, scenario, offer, margin),
  };
}

/** Opening / anchor offer: the same fractional concession on every issue. */
function anchorOffer(agent, scenario, target) {
  return U.enforceSafety(agent, scenario, U.offerAtConcession(agent, scenario, 1 - target), 0);
}

/** The point the agent concedes towards when it knows nothing about the other side. */
function reservationVector(agent, scenario, margin) {
  const out = {};
  for (const issue of scenario.issues) out[issue.id] = U.safeBoundary(agent, issue.id, margin);
  return U.snapOffer(scenario, out);
}

/**
 * Build a counteroffer whose utility for `agent` equals `target`, by moving from
 * the agent's standing offer towards `toward` (usually the other side's last
 * offer). Issues the agent values least are conceded first (logrolling), so the
 * agent "gives" where it hurts least and "holds" where it matters most.
 */
function buildCounter({ scenario, agent, profile, standing, toward, target, forced = null }) {
  const margin = profile.hardSafety;
  const P = standing;
  const O = {};
  for (const issue of scenario.issues) {
    const pref = agent.preferences[issue.id];
    let x = toward[issue.id];
    if (pref.hard) {
      const boundary = U.safeBoundary(agent, issue.id, margin);
      const higherBetter = pref.ideal > pref.reservation;
      if (higherBetter ? x < boundary : x > boundary) x = boundary; // never concede into a violation
    }
    O[issue.id] = x;
  }

  const give = {};
  let sMax = 0;
  for (const issue of scenario.issues) {
    const w = agent.preferences[issue.id].weight;
    give[issue.id] = (1 / w) * (forced && forced.has(issue.id) ? 4 : 1);
    sMax = Math.max(sMax, w * (forced && forced.has(issue.id) ? 1 : 1));
  }

  const at = (s) => {
    const x = {};
    for (const issue of scenario.issues) {
      const pref = agent.preferences[issue.id];
      const better = U.valueScore(pref, O[issue.id]) >= U.valueScore(pref, P[issue.id]);
      const frac = better ? 1 : Math.min(1, s * give[issue.id]);
      x[issue.id] = P[issue.id] + frac * (O[issue.id] - P[issue.id]);
    }
    return x;
  };

  let result;
  if (U.utility(agent, at(0)) <= target) {
    result = at(0);
  } else if (U.utility(agent, at(sMax)) >= target) {
    result = at(sMax);
  } else {
    let lo = 0;
    let hi = sMax;
    for (let i = 0; i < 50; i++) {
      const mid = (lo + hi) / 2;
      if (U.utility(agent, at(mid)) > target) lo = mid;
      else hi = mid;
    }
    result = at(hi);
  }
  let snapped = U.snapOffer(scenario, result);
  snapped = U.enforceSafety(agent, scenario, snapped, margin);
  // Rounding to each issue's step can cost utility; give some back (in the agent's favour) if so.
  for (let i = 0; i < 60 && (U.utility(agent, snapped) < target - 0.012 || U.utility(agent, snapped) < profile.uReserve - 1e-9); i++) {
    let best = null;
    for (const issue of scenario.issues) {
      const pref = agent.preferences[issue.id];
      const dir = pref.ideal > pref.reservation ? 1 : -1;
      const next = U.snapValue(issue, snapped[issue.id] + dir * (issue.step || 1));
      if (next === snapped[issue.id]) continue;
      const trial = { ...snapped, [issue.id]: next };
      const gain = U.utility(agent, trial) - U.utility(agent, snapped);
      if (gain > 1e-9 && (U.utility(agent, trial) <= target + 0.012 || U.utility(agent, snapped) < profile.uReserve) && (!best || gain < best.gain)) best = { trial, gain };
    }
    if (!best) break;
    snapped = best.trial;
  }
  // Never end up better off than the previous standing offer because of rounding.
  if (U.utility(agent, snapped) > U.utility(agent, P) + 1e-9) snapped = P;
  return snapped;
}

function biggestMoves(scenario, before, after, agent, limit = 2) {
  if (!before) return [];
  return scenario.issues
    .map((issue) => ({
      issue,
      delta: Math.abs(after[issue.id] - before[issue.id]) / (issue.max - issue.min),
      raw: after[issue.id] - before[issue.id],
    }))
    .filter((m) => m.delta > 1e-9)
    .sort((a, b) => b.delta - a.delta)
    .slice(0, limit);
}

/**
 * Plan one turn for an agent.
 *
 * ctx = {
 *   scenario, agent, profile, memory,
 *   incoming: null | { offer, proposerId, kind: 'offer'|'mediator'|'final' },
 *   agentTurnIndex, maxTurns,
 *   phase: 'negotiation' | 'final',
 *   finalOfferMade: boolean,       // final phase: has this agent already made its final offer?
 *   mediated: boolean,
 * }
 */
function planTurn(ctx) {
  const { scenario, agent, profile, memory, incoming, agentTurnIndex, maxTurns, phase } = ctx;
  const t = timeFraction(agentTurnIndex, maxTurns);
  const tt = timeTarget(profile, t, memory.stanceShift || 0);
  const prev = memory.aspiration ?? profile.uStart;
  const lastChance = phase === "negotiation" && agentTurnIndex >= maxTurns - 1;

  const inc = incoming ? evaluateIncoming(agent, scenario, incoming.offer, profile, profile.hardSafety) : null;
  const incStrict = incoming ? evaluateIncoming(agent, scenario, incoming.offer, profile, 0) : null;

  // ---- concession (behaviour- and time-dependent) -------------------------------------------
  const lastU = incoming ? memory.lastIncomingUtility?.[incoming.proposerId] : undefined;
  const oppConcession = inc && lastU !== undefined ? inc.utility - lastU : 0;
  const dropTime = Math.max(0, prev - tt);
  const reciprocal = profile.reciprocity * Math.max(0, oppConcession);
  let drop = (1 - profile.reciprocity) * dropTime + reciprocal;
  drop = Math.min(profile.maxStep, Math.max(profile.minTimeFollow * dropTime, drop));
  let nextTarget = Math.max(profile.uReserve, prev - drop);
  if (lastChance) nextTarget = profile.uReserve;
  // A rejection concedes nothing in response to the offer, only slow time-based drift.
  const driftTarget = Math.max(profile.uReserve, prev - profile.minTimeFollow * dropTime);

  const facts = {
    t,
    timeTarget: tt,
    previousTarget: prev,
    nextTarget,
    oppConcession,
    dropTime,
    reciprocalPart: reciprocal,
    lastChance,
    incomingUtility: inc ? inc.utility : null,
    violations: incStrict ? incStrict.violations : [],
    bufferedViolations: inc ? inc.violations : [],
    standingUtility: memory.standingOffer ? U.utility(agent, memory.standingOffer) : null,
  };

  // Issues the other side said were outside its limits: fix them first.
  const forced = memory.feedbackIssues && memory.feedbackIssues.size ? memory.feedbackIssues : null;
  const standing = memory.standingOffer || anchorOffer(agent, scenario, Math.min(profile.uStart, nextTarget));
  const opponentPoint = memory.lastIncomingOffer || reservationVector(agent, scenario, profile.hardSafety);

  const out = (decision, extra) => ({ decision, facts, reasons: [], ...extra });

  // ================================ FINAL ROUND =================================
  if (phase === "final") {
    const finalTarget = Math.min(1, profile.uReserve + profile.finalMargin);
    const makeFinal = () => {
      const base = memory.standingOffer || anchorOffer(agent, scenario, profile.uStart);
      const offer = buildCounter({ scenario, agent, profile, standing: base, toward: opponentPoint, target: finalTarget, forced });
      return offer;
    };
    if (!incoming) {
      const offer = makeFinal();
      return out("final_offer", {
        targetUtility: finalTarget,
        offer,
        reasons: ["final-offer"],
        concession: concessionInfo(agent, memory, offer, 0, 0),
      });
    }
    const ok = incStrict.violations.length === 0 && inc.utility >= profile.uReserve - 1e-9;
    if (ok) return out("accept", { reasons: ["final-acceptable"], targetUtility: prev, offer: null });
    const reasons = incStrict.violations.length ? ["hard-constraint", "final-reject"] : ["below-reserve", "final-reject"];
    if (ctx.finalOfferMade) return out("reject", { reasons, targetUtility: prev, offer: null });
    const offer = makeFinal();
    return out("reject", { reasons, targetUtility: finalTarget, offer, concession: concessionInfo(agent, memory, offer, 0, 0) });
  }

  // ============================== NORMAL NEGOTIATION ============================
  if (!incoming) {
    const target = memory.aspiration == null ? Math.min(profile.uStart, nextTarget) : nextTarget;
    const offer =
      memory.aspiration == null
        ? anchorOffer(agent, scenario, target)
        : buildCounter({ scenario, agent, profile, standing, toward: opponentPoint, target, forced });
    return out("offer", {
      targetUtility: target,
      offer,
      reasons: [memory.aspiration == null ? "opening" : "revised-offer"],
      concession: concessionInfo(agent, memory, offer, dropTime, reciprocal),
    });
  }

  const rejectWith = (reasons) => {
    const offer = buildCounter({ scenario, agent, profile, standing, toward: incoming.offer, target: driftTarget, forced });
    return out("reject", {
      reasons,
      targetUtility: driftTarget,
      offer,
      concession: concessionInfo(agent, memory, offer, prev - driftTarget, 0),
    });
  };

  if (incStrict.violations.length > 0) return rejectWith(["hard-constraint"]);

  const base = ctx.mediated ? Math.min(nextTarget, tt) : nextTarget;
  let acceptThreshold = Math.max(profile.uReserve, base - profile.acceptMargin - (ctx.mediated ? profile.mediationRelief : 0));
  if (lastChance) acceptThreshold = profile.uReserve;
  facts.acceptThreshold = acceptThreshold;
  facts.rejectBelow = nextTarget - profile.rejectGap;

  // Hard limits kept with the personality's safety buffer count against acceptance too.
  const bufferOk = ctx.mediated ? incStrict.violations.length === 0 : inc.violations.length === 0;

  if (inc.utility >= acceptThreshold - 1e-9 && (bufferOk || lastChance)) {
    return out("accept", {
      reasons: [lastChance ? "last-chance" : ctx.mediated ? "mediated-acceptable" : "meets-threshold"],
      targetUtility: prev,
      offer: null,
    });
  }

  if (inc.utility < nextTarget - profile.rejectGap) {
    return rejectWith(["far-below-target"]);
  }

  const offer = buildCounter({ scenario, agent, profile, standing, toward: incoming.offer, target: nextTarget, forced });
  return out("counter", {
    reasons: ["within-counter-band"],
    targetUtility: nextTarget,
    offer,
    concession: concessionInfo(agent, memory, offer, dropTime, reciprocal),
  });
}

function concessionInfo(agent, memory, offer, timeBased, reciprocal) {
  const before = memory.standingOffer ? U.utility(agent, memory.standingOffer) : null;
  const after = U.utility(agent, offer);
  return {
    amount: before === null ? 0 : Math.max(0, before - after),
    standingBefore: before,
    standingAfter: after,
    timeBased,
    reciprocal,
  };
}

/** Plain-English justification of a plan; used by the arena and as a fallback message input. */
function explainPlan(ctx, plan) {
  const { scenario, agent, incoming, memory } = ctx;
  const f = plan.facts;
  const p = U.pct;
  const easing = (pl) => ((pl.concession?.amount ?? 0) < 0.005 ? "I make no concession this turn." : `I only ease my position by ${p(pl.concession.amount)}, the drift that comes with time.`);
  const names = (list) => list.map((v) => v.label.toLowerCase()).join(", ");
  switch (plan.decision) {
    case "accept":
      return (
        `The offer gives me ${p(f.incomingUtility)} of my ideal outcome, which meets my acceptance threshold of ${p(f.acceptThreshold ?? ctx.profile.uReserve)}` +
        `${f.lastChance ? " (final chance, so any deal above my walk-away level is better than none)" : ""}. ` +
        `None of my walk-away limits are breached, so I accept.`
      );
    case "reject": {
      if (plan.reasons.includes("hard-constraint")) {
        return `The offer breaks my walk-away limit on ${names(f.violations)}. That is unacceptable, so I reject it. ${easing(plan)}`;
      }
      if (plan.reasons.includes("final-reject")) {
        return `In the final round the offer gives me ${p(f.incomingUtility)}, below my walk-away level of ${p(ctx.profile.uReserve)}. I reject it.`;
      }
      if (plan.reasons.includes("safety-buffer")) {
        return `The offer sits too close to my walk-away limit on ${names(f.bufferedViolations)}; as a risk-averse negotiator I need a safety margin, so I reject it. ${easing(plan)}`;
      }
      return (
        `The offer gives me only ${p(f.incomingUtility)} against my target of ${p(f.previousTarget)} — more than ${p(ctx.profile.rejectGap)} below it. ` +
        `It is too far away to counter, so I hold firm. ${easing(plan)}`
      );
    }
    case "counter": {
      const bufferNote = f.bufferedViolations.length ? ` I also need a safety margin on ${names(f.bufferedViolations)}.` : "";
      const moved = biggestMoves(scenario, memory.standingOffer, plan.offer, agent);
      const where = moved.length ? ` The main movement is on ${moved.map((m) => m.issue.short).join(" and ")}.` : "";
      return (
        `The offer gives me ${p(f.incomingUtility)}, below my acceptance threshold of ${p(f.acceptThreshold)}, but it is within reach, so I counter. ` +
        `I concede ${p(plan.concession.amount)} of my ideal outcome (time-based ${p(plan.concession.timeBased)}, reciprocal ${p(plan.concession.reciprocal)}), lowering my target from ${p(f.previousTarget)} to ${p(plan.targetUtility)}.${where}${bufferNote}`
      );
    }
    case "final_offer":
      return `This is my best-and-final offer: it keeps ${p(plan.targetUtility)} of my ideal outcome, just above my walk-away level of ${p(ctx.profile.uReserve)}.`;
    default: {
      if (plan.reasons.includes("opening"))
        return `Opening position: I ask for ${p(plan.targetUtility)} of my ideal outcome, leaving room to trade concessions later.`;
      return `The other side has not proposed terms, so I put forward a revised offer worth ${p(plan.targetUtility)} of my ideal outcome (conceding ${p(plan.concession?.amount ?? 0)}).`;
    }
  }
}

module.exports = {
  timeFraction,
  timeTarget,
  evaluateIncoming,
  anchorOffer,
  reservationVector,
  buildCounter,
  biggestMoves,
  planTurn,
  explainPlan,
};
