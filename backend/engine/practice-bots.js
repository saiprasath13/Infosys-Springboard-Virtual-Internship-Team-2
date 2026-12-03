"use strict";
/**
 * Scripted "human" negotiation styles. They are used by the automated Practice-Mode tests
 * and by the demo batch (POST /api/analytics/batch), which plays them against the AI agents
 * so that the Performance Analytics dashboard also contains Practice-Mode sessions,
 * including unsuccessful ones.
 */
const U = require("./utility");

/** Offer at a uniform fractional concession from the agent's ideal towards its walk-away limit. */
function offerAt(scenario, agent, fraction) {
  return U.offerAtConcession(agent, scenario, fraction);
}

function mid(scenario, a, b) {
  const out = {};
  for (const i of scenario.issues) out[i.id] = (a[i.id] + b[i.id]) / 2;
  return U.snapOffer(scenario, out);
}

/** Strategy functions: ctx -> { action, offer?, message? } */
const strategies = {
  cooperative: (ctx) => {
    const { scenario, human, pending, lastOwn } = ctx;
    if (pending && U.utility(human, pending.offer) >= 0.4) return { action: "accept", message: "That works for me — happy to settle." };
    if (pending) {
      const base = lastOwn || offerAt(scenario, human, 0.1);
      return { action: "offer", offer: mid(scenario, base, pending.offer), message: "Let's meet in the middle." };
    }
    return { action: "offer", offer: offerAt(scenario, human, 0.2), message: "Here is a fair opening proposal." };
  },
  aggressive: (ctx) => {
    const { scenario, human, pending, n } = ctx;
    if (pending && U.utility(human, pending.offer) >= 0.7) return { action: "accept" };
    if (pending && ctx.phase === "final") return { action: "reject", message: "No. Take it or leave it." };
    if (pending && ctx.mediator) return { action: "reject", message: "No compromise." };
    return { action: "offer", offer: offerAt(scenario, human, Math.min(0.2, 0.05 + 0.005 * n)), message: "Take it or leave it." };
  },
  unreasonable: (ctx) => {
    const { scenario, human, pending } = ctx;
    if (pending && ctx.phase === "final") return { action: "reject", message: "Not enough." };
    const extreme = {};
    for (const i of scenario.issues) {
      const pref = human.preferences[i.id];
      extreme[i.id] = pref.ideal > pref.reservation ? i.max : i.min;
    }
    return { action: "offer", offer: extreme, message: "Give me everything." };
  },
  changing: (ctx) => {
    const { scenario, human, pending, n, lastOwn } = ctx;
    if (pending && U.utility(human, pending.offer) >= 0.35) return { action: "accept", message: "Fine, deal." };
    if (n < 2) return { action: "offer", offer: offerAt(scenario, human, 0.05), message: "I am not moving." };
    const base = lastOwn || offerAt(scenario, human, 0.05);
    const target = pending ? pending.offer : offerAt(scenario, human, 0.8);
    return { action: "offer", offer: mid(scenario, base, target), message: "Okay, I have reconsidered — let's work together." };
  },
  oscillating: (ctx) => {
    const { scenario, human, n } = ctx;
    if (ctx.phase === "final" && ctx.pending) return { action: "reject" };
    const f = n % 2 === 0 ? 0.1 : 0.2;
    return { action: "offer", offer: offerAt(scenario, human, f), message: "Back and forth." };
  },
};

async function playHuman(orch, strategyName, { maxActions = 60 } = {}) {
  const strategy = typeof strategyName === "function" ? strategyName : strategies[strategyName];
  const human = orch.agentById(orch.humanAgentId);
  let n = 0;
  await orch.autoplay();
  while (!orch.finished && n < maxActions) {
    const state = orch.getState();
    const ownOffers = orch.offerHistory[human.id];
    const pend = orch.pending && orch.pending.proposerId !== human.id ? orch.pending : null;
    const ctx = {
      orch,
      scenario: orch.scenario,
      human,
      pending: pend,
      phase: orch.phase,
      mediator: pend && pend.proposerId === "mediator",
      lastOwn: ownOffers[ownOffers.length - 1] || null,
      n,
      state,
    };
    const action = strategy(ctx);
    await orch.submitHumanAction(action);
    await orch.autoplay();
    n += 1;
  }
  return orch;
}

module.exports = { strategies, playHuman, offerAt, mid };
