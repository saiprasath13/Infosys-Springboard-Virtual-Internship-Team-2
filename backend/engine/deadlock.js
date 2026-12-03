"use strict";
/**
 * Deadlock Detection Module (Task 4) and the mediator's compromise generator.
 *
 * Detection conditions (all configurable through `settings.deadlock`):
 *   1. noChange        – no meaningful change in any offer for N consecutive rounds
 *   2. repeatedReject  – the same proposer's similar proposals were rejected K times in a row
 *   3. samePositions   – agents keep returning to positions they already held
 *   4. maxRounds       – the negotiation exceeded the maximum allowed rounds
 *
 * The module calculates a stall score (0..1) and a status (none | warning | deadlock)
 * with human-readable reasons that the Arena UI displays.
 */
const U = require("./utility");

/**
 * positions: chronological agent turns
 *   { turnIndex, agentId, decision, offer|null, respondingTo: {proposerId, offer}|null }
 */
function detectDeadlock({ scenario, positions, numAgents, maxTurns, settings, sinceTurn = 0 }) {
  const cfg = settings;
  const eps = cfg.changeEpsilon;

  // ---- 1. no meaningful change for N consecutive complete rounds ----------------------------
  const lastOffer = {}; // last offer by agent (global, so the first turn after the baseline has a reference)
  const changeAt = new Map(); // turnIndex -> moved? (true = meaningful change)
  for (const p of positions) {
    if (!p.offer) continue;
    const before = lastOffer[p.agentId];
    const moved = !before || U.distance(scenario, p.offer, before) > eps;
    changeAt.set(p.turnIndex, moved);
    lastOffer[p.agentId] = p.offer;
  }
  const turnsByRound = new Map();
  for (const p of positions) {
    const round = Math.floor(p.turnIndex / numAgents);
    if (!turnsByRound.has(round)) turnsByRound.set(round, []);
    turnsByRound.get(round).push(p);
  }
  const rounds = [...turnsByRound.keys()].sort((a, b) => a - b);
  let stagnantRounds = 0;
  for (let i = rounds.length - 1; i >= 0; i--) {
    const turns = turnsByRound.get(rounds[i]);
    const complete = turns.length === numAgents;
    const fromBaseline = turns.every((t) => t.turnIndex >= sinceTurn);
    if (!complete || !fromBaseline) break;
    const anyMove = turns.some((t) => t.offer && changeAt.get(t.turnIndex));
    if (anyMove) break;
    stagnantRounds += 1;
  }

  // ---- 2. repeated rejection of similar proposals -----------------------------------------
  const run = {}; // proposerId -> { count, lastOffer }
  let repeatedRejections = 0;
  for (const p of positions) {
    if (p.turnIndex < sinceTurn || !p.respondingTo) continue;
    const { proposerId, offer } = p.respondingTo;
    if (p.decision === "reject") {
      const r = run[proposerId];
      if (r && U.distance(scenario, r.lastOffer, offer) <= cfg.similarityThreshold) {
        run[proposerId] = { count: r.count + 1, lastOffer: offer };
      } else {
        run[proposerId] = { count: 1, lastOffer: offer };
      }
      repeatedRejections = Math.max(repeatedRejections, run[proposerId].count);
    } else {
      delete run[proposerId];
    }
  }
  // Only the current (tail) streak counts.
  let currentRejectStreak = 0;
  for (const r of Object.values(run)) currentRejectStreak = Math.max(currentRejectStreak, r.count);

  // ---- 3. agents returning to the same positions ------------------------------------------
  const history = {};
  let returns = 0;
  for (const p of positions) {
    if (!p.offer) continue;
    const seq = (history[p.agentId] ||= []);
    if (p.turnIndex >= sinceTurn && seq.length >= 2) {
      const previous = seq[seq.length - 1];
      const earlier = seq.slice(0, -1);
      const sameAsPrevious = U.distance(scenario, p.offer, previous) <= eps;
      const revisits = earlier.some((o) => U.distance(scenario, p.offer, o) <= eps);
      if (!sameAsPrevious && revisits) returns += 1;
    }
    seq.push(p.offer);
  }

  // ---- 4. maximum rounds exceeded ----------------------------------------------------------
  const agentTurns = positions.length ? positions[positions.length - 1].turnIndex + 1 : 0;
  const exceeded = agentTurns >= maxTurns;

  const conditions = [
    {
      id: "noChange",
      label: `No meaningful change in offers for ${cfg.noChangeRounds} consecutive rounds`,
      current: stagnantRounds,
      threshold: cfg.noChangeRounds,
    },
    {
      id: "repeatedReject",
      label: `Similar proposals rejected ${cfg.repeatedRejections} times in a row`,
      current: currentRejectStreak,
      threshold: cfg.repeatedRejections,
    },
    {
      id: "samePositions",
      label: `Agents returning to earlier positions ${cfg.positionRepeatLimit} times`,
      current: returns,
      threshold: cfg.positionRepeatLimit,
    },
    {
      id: "maxRounds",
      label: "Maximum number of rounds exceeded",
      current: exceeded ? 1 : 0,
      threshold: 1,
    },
  ].map((c) => ({ ...c, progress: Math.min(1, c.current / c.threshold), triggered: c.current >= c.threshold }));

  const stallScore = Math.max(...conditions.map((c) => c.progress));
  const triggered = conditions.filter((c) => c.triggered);
  const warning = conditions.filter((c) => !c.triggered && c.progress >= 0.66);
  let status = "none";
  let reasons = [];
  if (triggered.length) {
    status = "deadlock";
    reasons = triggered.map((c) => c.label);
  } else if (warning.length) {
    status = "warning";
    reasons = warning.map((c) => `Approaching: ${c.label}`);
  }
  return { status, stallScore, reasons, conditions };
}

/**
 * Mediator: propose a balanced compromise that respects every party's hard
 * constraints and maximises the Nash product of their surplus above the walk-away
 * level. The simulator's mediator is an impartial facilitator with access to the
 * configured preference models (a real mediator would infer these).
 */
function proposeCompromise({ scenario, agents, profiles, standingOffers }) {
  // Feasible interval per issue = intersection of every agent's hard limits.
  const intervals = {};
  for (const issue of scenario.issues) {
    let lo = issue.min;
    let hi = issue.max;
    for (const agent of agents) {
      const pref = agent.preferences[issue.id];
      if (!pref.hard) continue;
      if (pref.ideal > pref.reservation) lo = Math.max(lo, pref.reservation);
      else hi = Math.min(hi, pref.reservation);
    }
    if (lo > hi + 1e-9) return { feasible: false, reason: `No overlap on ${issue.label.toLowerCase()}.` };
    intervals[issue.id] = [lo, hi];
  }

  const floors = Object.fromEntries(agents.map((a) => [a.id, profiles[a.id].uReserve]));
  const objective = (offer) => {
    let prod = 1;
    for (const agent of agents) {
      const surplus = U.utility(agent, offer) - floors[agent.id];
      if (surplus <= 0) return -1 + surplus; // infeasible: keep a gradient towards feasibility
      prod *= surplus;
    }
    return prod;
  };

  const clampTo = (issue, x) => U.snapValue(issue, U.clamp(x, intervals[issue.id][0], intervals[issue.id][1]));
  const starts = [];
  const offers = Object.values(standingOffers).filter(Boolean);
  if (offers.length) {
    const mid = {};
    for (const issue of scenario.issues) mid[issue.id] = clampTo(issue, offers.reduce((s, o) => s + o[issue.id], 0) / offers.length);
    starts.push(mid);
  }
  const centre = {};
  for (const issue of scenario.issues) centre[issue.id] = clampTo(issue, (intervals[issue.id][0] + intervals[issue.id][1]) / 2);
  starts.push(centre);

  let best = null;
  let bestScore = -Infinity;
  for (const start of starts) {
    let current = { ...start };
    let score = objective(current);
    for (let pass = 0; pass < 30; pass++) {
      let improved = false;
      for (const issue of scenario.issues) {
        const [lo, hi] = intervals[issue.id];
        const step = issue.step || 1;
        for (let x = Math.ceil((lo - issue.min) / step) * step + issue.min; x <= hi + 1e-9; x += step) {
          const candidate = { ...current, [issue.id]: U.snapValue(issue, x) };
          const s = objective(candidate);
          if (s > score + 1e-12) {
            score = s;
            current = candidate;
            improved = true;
          }
        }
      }
      if (!improved) break;
    }
    if (score > bestScore) {
      bestScore = score;
      best = current;
    }
  }

  const utilities = Object.fromEntries(agents.map((a) => [a.id, U.utility(a, best)]));
  const feasible = agents.every((a) => utilities[a.id] > floors[a.id]);
  return { feasible, offer: best, utilities, method: "Nash bargaining solution within every party's hard limits" };
}

module.exports = { detectDeadlock, proposeCompromise };
