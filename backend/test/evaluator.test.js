"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const E = require("../engine/evaluator");
const U = require("../engine/utility");
const { getScenario } = require("../engine/scenarios");
const { getProfile } = require("../engine/personalities");

const sc = getScenario("vendor");
const [buyer, vendor] = sc.agents;
const fresh = () => ({ aspiration: null, standingOffer: null, stanceShift: 0, lastIncomingUtility: {}, lastIncomingOffer: null });
const plan = (agent, personality, over) =>
  E.planTurn({ scenario: sc, agent, profile: getProfile(personality), memory: fresh(), incoming: null, agentTurnIndex: 0, maxTurns: 20, phase: "negotiation", ...over });

test("utility is 1 at the ideal point and 0 at the walk-away point", () => {
  const ideal = Object.fromEntries(Object.entries(buyer.preferences).map(([k, p]) => [k, p.ideal]));
  const res = Object.fromEntries(Object.entries(buyer.preferences).map(([k, p]) => [k, p.reservation]));
  assert.ok(Math.abs(U.utility(buyer, ideal) - 1) < 1e-9);
  assert.ok(Math.abs(U.utility(buyer, res)) < 1e-9);
});

test("opening offer matches the personality's starting aspiration", () => {
  for (const p of ["Aggressive", "Collaborative", "Risk-Averse"]) {
    const r = plan(buyer, p);
    assert.equal(r.decision, "offer");
    assert.ok(Math.abs(U.utility(buyer, r.offer) - getProfile(p).uStart) < 0.06, p);
    assert.equal(U.hardViolations(buyer, sc, r.offer, 0).length, 0);
  }
});

test("an offer that breaks a hard constraint is REJECTED, with the violated issue named", () => {
  const bad = { unitPrice: 40, deliveryDays: 45, paymentDays: 30, contractMonths: 12 }; // delivery > 30 days
  const r = plan(buyer, "Collaborative", { incoming: { offer: bad, proposerId: "vendor" }, agentTurnIndex: 1 });
  assert.equal(r.decision, "reject");
  assert.deepEqual(r.facts.violations.map((v) => v.issueId), ["deliveryDays"]);
  assert.match(E.explainPlan({ scenario: sc, agent: buyer, profile: getProfile("Collaborative"), memory: fresh(), incoming: {} }, r), /delivery time/i);
});

test("a clearly good offer is ACCEPTED", () => {
  const good = { unitPrice: 32, deliveryDays: 22, paymentDays: 50, contractMonths: 8 };
  const r = plan(buyer, "Collaborative", { incoming: { offer: good, proposerId: "vendor" }, agentTurnIndex: 4 });
  assert.equal(r.decision, "accept");
  assert.ok(r.facts.incomingUtility >= r.facts.acceptThreshold);
});

test("a mediocre-but-workable offer is COUNTERED with a bounded concession", () => {
  const mediocre = { unitPrice: 44, deliveryDays: 28, paymentDays: 30, contractMonths: 18 };
  const mem = fresh();
  mem.standingOffer = U.offerAtConcession(buyer, sc, 0.15);
  mem.aspiration = 0.85;
  const r = plan(buyer, "Collaborative", { memory: mem, incoming: { offer: mediocre, proposerId: "vendor" }, agentTurnIndex: 3 });
  assert.equal(r.decision, "counter");
  assert.ok(r.concession.amount > 0 && r.concession.amount <= getProfile("Collaborative").maxStep + 0.03);
  assert.ok(r.targetUtility < 0.85 && r.targetUtility >= getProfile("Collaborative").uReserve);
  assert.ok(Math.abs(U.utility(buyer, r.offer) - r.targetUtility) < 0.06);
  assert.equal(U.hardViolations(buyer, sc, r.offer, 0).length, 0);
});

test("an offer far below the target is REJECTED without a reciprocal concession", () => {
  const awful = { unitPrice: 50, deliveryDays: 30, paymentDays: 20, contractMonths: 24 }; // utility 0 for the buyer
  const mem = fresh();
  mem.standingOffer = U.offerAtConcession(vendor, sc, 0.05);
  mem.aspiration = 0.95;
  const r = plan(vendor, "Aggressive", { memory: mem, incoming: { offer: { unitPrice: 31, deliveryDays: 25, paymentDays: 60, contractMonths: 6 }, proposerId: "buyer" }, agentTurnIndex: 1 });
  assert.equal(r.decision, "reject");
  assert.equal(r.concession.reciprocal, 0);
  assert.ok(r.concession.amount < 0.05);
  assert.ok(awful);
});

test("last chance: any offer above the walk-away level that respects hard limits is accepted", () => {
  const meh = { unitPrice: 42, deliveryDays: 27, paymentDays: 30, contractMonths: 16 }; // ~34% for the buyer, above its 25% walk-away level
  const mem = fresh();
  mem.standingOffer = U.offerAtConcession(buyer, sc, 0.3);
  mem.aspiration = 0.4;
  const r = plan(buyer, "Aggressive", { memory: mem, incoming: { offer: meh, proposerId: "vendor" }, agentTurnIndex: 19 });
  assert.equal(r.facts.lastChance, true);
  assert.equal(r.decision, "accept");
});

test("personalities differ: Aggressive holds higher aspirations than Risk-Averse at the same time", () => {
  const mem = (p) => ({ ...fresh(), aspiration: getProfile(p).uStart, standingOffer: U.offerAtConcession(buyer, sc, 1 - getProfile(p).uStart) });
  const inc = { offer: { unitPrice: 45, deliveryDays: 28, paymentDays: 30, contractMonths: 15 }, proposerId: "vendor" };
  const agg = plan(buyer, "Aggressive", { memory: mem("Aggressive"), incoming: inc, agentTurnIndex: 8 });
  const ra = plan(buyer, "Risk-Averse", { memory: mem("Risk-Averse"), incoming: inc, agentTurnIndex: 8 });
  assert.ok(agg.facts.nextTarget > ra.facts.nextTarget + 0.1, `${agg.facts.nextTarget} vs ${ra.facts.nextTarget}`);
});

test("reciprocity: a bigger concession by the other side produces a bigger concession in return", () => {
  const profile = getProfile("Collaborative");
  const base = () => ({ ...fresh(), aspiration: 0.8, standingOffer: U.offerAtConcession(buyer, sc, 0.2) });
  const run = (prevU, nowOffer) => {
    const m = base();
    m.lastIncomingUtility = { vendor: prevU };
    return E.planTurn({ scenario: sc, agent: buyer, profile, memory: m, incoming: { offer: nowOffer, proposerId: "vendor" }, agentTurnIndex: 2, maxTurns: 20, phase: "negotiation" });
  };
  const offer = { unitPrice: 46, deliveryDays: 29, paymentDays: 25, contractMonths: 20 };
  const u = U.utility(buyer, offer);
  const stubborn = run(u, offer); // other side did not move
  const generous = run(u - 0.12, offer); // other side moved by 0.12 in my favour
  assert.ok(generous.facts.nextTarget < stubborn.facts.nextTarget, "bigger reciprocal drop");
});

test("concessions never raise the target and counteroffers never exceed the previous standing offer", () => {
  const profile = getProfile("Collaborative");
  const mem = { ...fresh() };
  const inc = { offer: { unitPrice: 46, deliveryDays: 29, paymentDays: 25, contractMonths: 20 }, proposerId: "vendor" };
  let last = Infinity;
  for (let turn = 0; turn < 12; turn += 2) {
    const r = E.planTurn({ scenario: sc, agent: buyer, profile, memory: mem, incoming: turn === 0 ? null : inc, agentTurnIndex: turn, maxTurns: 24, phase: "negotiation" });
    if (!r.offer) break;
    const own = U.utility(buyer, r.offer);
    assert.ok(own <= last + 1e-9, `turn ${turn}: ${own} <= ${last}`);
    last = own;
    mem.standingOffer = r.offer;
    mem.aspiration = r.targetUtility;
  }
});

test("final round: acceptable final offers are accepted, unacceptable ones rejected", () => {
  const profile = getProfile("Aggressive");
  const ok = { unitPrice: 33, deliveryDays: 27, paymentDays: 45, contractMonths: 10 };
  const bad = { unitPrice: 49.5, deliveryDays: 30, paymentDays: 20, contractMonths: 24 };
  const run = (o) => E.planTurn({ scenario: sc, agent: buyer, profile, memory: fresh(), incoming: { offer: o, proposerId: "vendor", kind: "final" }, agentTurnIndex: 22, maxTurns: 20, phase: "final", finalOfferMade: false });
  assert.equal(run(ok).decision, "accept");
  const rej = run(bad);
  assert.equal(rej.decision, "reject");
  assert.ok(rej.offer, "a rejecting agent that has not yet made a final offer supplies one");
});
