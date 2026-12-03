"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { detectDeadlock, proposeCompromise } = require("../engine/deadlock");
const { getScenario } = require("../engine/scenarios");
const { getProfile } = require("../engine/personalities");
const U = require("../engine/utility");

const sc = getScenario("vendor");
const cfg = { enabled: true, noChangeRounds: 3, changeEpsilon: 0.02, repeatedRejections: 3, similarityThreshold: 0.03, positionRepeatLimit: 2 };
const A = { unitPrice: 33, deliveryDays: 25, paymentDays: 55, contractMonths: 9 };
const B = { unitPrice: 49, deliveryDays: 25, paymentDays: 15, contractMonths: 23 };
const shift = (o, k) => ({ ...o, unitPrice: o.unitPrice + k });

/** Build chronological positions for 2 agents (buyer, vendor). */
function seq(entries) {
  return entries.map(([agentId, decision, offer, respondingTo], i) => ({ turnIndex: i, agentId, decision, offer, respondingTo: respondingTo || null }));
}
const run = (positions, over = {}, maxTurns = 20, sinceTurn = 0) =>
  detectDeadlock({ scenario: sc, positions, numAgents: 2, maxTurns, settings: { ...cfg, ...over }, sinceTurn });

test("moving offers do not stall", () => {
  const r = run(seq([["buyer", "offer", A], ["vendor", "counter", B, { proposerId: "buyer", offer: A }], ["buyer", "counter", shift(A, 2), { proposerId: "vendor", offer: B }], ["vendor", "counter", shift(B, -2), { proposerId: "buyer", offer: shift(A, 2) }]]));
  assert.equal(r.status, "none");
});

test("condition 1: no meaningful change for N consecutive rounds triggers a deadlock", () => {
  const p = seq([["buyer", "offer", A], ["vendor", "reject", B, { proposerId: "buyer", offer: A }], ["buyer", "reject", A, { proposerId: "vendor", offer: B }], ["vendor", "reject", B, { proposerId: "buyer", offer: A }], ["buyer", "reject", A], ["vendor", "reject", B], ["buyer", "reject", A], ["vendor", "reject", B]]);
  const r = run(p);
  assert.equal(r.status, "deadlock");
  assert.ok(r.reasons.some((x) => /No meaningful change/.test(x)));
  assert.equal(r.conditions.find((c) => c.id === "noChange").current, 3);
});

test("condition 1 is configurable (N = 2 triggers, N = 4 only warns, N = 6 stays quiet)", () => {
  const p = seq([["buyer", "offer", A], ["vendor", "offer", B], ["buyer", "reject", A], ["vendor", "reject", B], ["buyer", "reject", A], ["vendor", "reject", B], ["buyer", "reject", A], ["vendor", "reject", B]]);
  assert.equal(run(p, { noChangeRounds: 6, repeatedRejections: 99 }).status, "none");
  assert.equal(run(p, { noChangeRounds: 4, repeatedRejections: 99 }).status, "warning");
  assert.equal(run(p, { noChangeRounds: 2, repeatedRejections: 99 }).status, "deadlock");
});

test("warning appears before the deadlock threshold", () => {
  const p = seq([["buyer", "offer", A], ["vendor", "offer", B], ["buyer", "reject", A], ["vendor", "reject", B], ["buyer", "reject", A], ["vendor", "reject", B]]);
  const r = run(p, { repeatedRejections: 99 });
  assert.equal(r.status, "warning");
  assert.ok(r.stallScore >= 0.66 && r.stallScore < 1);
});

test("condition 2: repeated rejection of similar proposals", () => {
  const p = seq([
    ["buyer", "offer", A],
    ["vendor", "reject", B, { proposerId: "buyer", offer: A }],
    ["buyer", "counter", shift(A, 0.5), { proposerId: "vendor", offer: B }],
    ["vendor", "reject", B, { proposerId: "buyer", offer: shift(A, 0.5) }],
    ["buyer", "counter", shift(A, 1), { proposerId: "vendor", offer: B }],
    ["vendor", "reject", B, { proposerId: "buyer", offer: shift(A, 1) }],
  ]);
  const r = run(p, { noChangeRounds: 99, changeEpsilon: 0 });
  assert.equal(r.conditions.find((c) => c.id === "repeatedReject").current, 3);
  assert.equal(r.status, "deadlock");
});

test("a counteroffer in between resets the rejection streak", () => {
  const p = seq([
    ["buyer", "offer", A],
    ["vendor", "reject", B, { proposerId: "buyer", offer: A }],
    ["buyer", "counter", shift(A, 4), { proposerId: "vendor", offer: B }],
    ["vendor", "counter", shift(B, -4), { proposerId: "buyer", offer: shift(A, 4) }],
    ["buyer", "counter", shift(A, 8), { proposerId: "vendor", offer: shift(B, -4) }],
    ["vendor", "reject", shift(B, -4), { proposerId: "buyer", offer: shift(A, 8) }],
  ]);
  assert.equal(run(p, { noChangeRounds: 99 }).conditions.find((c) => c.id === "repeatedReject").current, 1);
});

test("condition 3: agents returning to the same positions", () => {
  const X = shift(A, 0), Y = shift(A, 8);
  const p = seq([["buyer", "offer", X], ["vendor", "offer", B], ["buyer", "offer", Y], ["vendor", "offer", shift(B, -8)], ["buyer", "offer", X], ["vendor", "offer", shift(B, 0)], ["buyer", "offer", Y], ["vendor", "offer", shift(B, -8)]]);
  const r = run(p, { noChangeRounds: 99, repeatedRejections: 99 });
  assert.ok(r.conditions.find((c) => c.id === "samePositions").current >= 2);
  assert.equal(r.status, "deadlock");
});

test("condition 4: exceeding the maximum rounds", () => {
  const p = seq([["buyer", "offer", A], ["vendor", "offer", B], ["buyer", "counter", shift(A, 2)], ["vendor", "counter", shift(B, -2)]]);
  assert.equal(run(p, {}, 4).status, "deadlock");
  assert.ok(run(p, {}, 4).reasons.some((x) => /Maximum number of rounds/.test(x)));
  assert.equal(run(p, {}, 40).status, "none");
});

test("sinceTurn resets the baseline after a resolution attempt", () => {
  const p = seq([["buyer", "offer", A], ["vendor", "offer", B], ["buyer", "reject", A], ["vendor", "reject", B], ["buyer", "reject", A], ["vendor", "reject", B], ["buyer", "reject", A], ["vendor", "reject", B]]);
  assert.equal(run(p, { repeatedRejections: 99 }).status, "deadlock");
  assert.equal(run(p, { repeatedRejections: 99 }, 20, 6).status, "none");
});

test("mediator proposes a feasible compromise that respects every hard limit and benefits both sides", () => {
  const r = proposeCompromise({ scenario: sc, agents: sc.agents, profiles: { buyer: getProfile("Collaborative"), vendor: getProfile("Aggressive") }, standingOffers: { buyer: A, vendor: B } });
  assert.equal(r.feasible, true);
  for (const a of sc.agents) {
    assert.equal(U.hardViolations(a, sc, r.offer, 0).length, 0);
    assert.ok(r.utilities[a.id] > 0.25 - 1e-9);
  }
});

test("mediator reports when no compromise exists (non-overlapping hard limits)", () => {
  const broken = JSON.parse(JSON.stringify(sc));
  broken.agents[0].preferences.unitPrice.ideal = 22;
  broken.agents[0].preferences.unitPrice.reservation = 28; // buyer will pay at most $28, vendor needs $30
  const r = proposeCompromise({ scenario: broken, agents: broken.agents, profiles: { buyer: getProfile("Collaborative"), vendor: getProfile("Aggressive") }, standingOffers: {} });
  assert.equal(r.feasible, false);
});
