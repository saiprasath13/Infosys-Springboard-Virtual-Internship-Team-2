"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { makeStore, startPractice, playHuman, offerAt } = require("./helpers");
const { listScenarioIds, getScenario } = require("../engine/scenarios");
const U = require("../engine/utility");

const aiTurns = (o) => o.turns.filter((t) => t.reasoning && t.speaker.id !== o.humanAgentId);
const humanTurns = (o) => o.turns.filter((t) => t.reasoning && t.speaker.id === o.humanAgentId);

test("practice: the AI opens when it speaks first and waits for the human", async () => {
  const o = startPractice(makeStore(), "vendor", "vendor");
  await o.autoplay();
  assert.equal(o.awaiting, "human");
  assert.equal(aiTurns(o).length, 1);
  assert.equal(aiTurns(o)[0].decision, "offer");
  const s = o.getState();
  assert.deepEqual(s.allowedActions.sort(), ["accept", "offer", "reject"]);
  assert.equal(s.pending.proposerId, "buyer");
});

test("practice: when the human speaks first the session waits for the human's offer", async () => {
  const o = startPractice(makeStore(), "vendor", "buyer");
  await o.autoplay();
  assert.equal(o.awaiting, "human");
  assert.equal(o.turns.length, 0);
  assert.deepEqual(o.getState().allowedActions, ["offer"]);
});

test("practice: private AI preferences and AI offer scores are never sent to the browser", async () => {
  const o = startPractice(makeStore(), "vendor", "buyer");
  await o.autoplay();
  await o.submitHumanAction({ action: "offer", offer: offerAt(o.scenario, o.agentById("buyer"), 0.15), message: "Opening." });
  await o.autoplay();
  const s = o.getState();
  assert.ok(s.scenario.agents.find((a) => a.id === "buyer").preferences);
  assert.equal(s.scenario.agents.find((a) => a.id === "vendor").preferences, undefined);
  for (const t of s.turns) if (t.offerScores) assert.equal(t.offerScores.vendor, undefined);
});

for (const scenarioId of listScenarioIds()) {
  const sc = getScenario(scenarioId);
  for (const role of sc.agents.map((a) => a.id)) {
    test(`practice ${scenarioId} as ${role}: a cooperative human reaches a valid agreement`, async () => {
      const o = startPractice(makeStore(), scenarioId, role);
      await playHuman(o, "cooperative");
      assert.equal(o.status, "agreed", `${scenarioId}/${role}`);
      const ai = sc.agents.find((a) => a.id !== role);
      assert.equal(U.hardViolations(ai, sc, o.outcome.terms, 0).length, 0, "AI limits respected");
      assert.ok(o.outcome.utilities[ai.id] >= o.profiles[ai.id].uReserve - 1e-9, "AI above walk-away level");
    });
  }
}

test("practice: the AI reacts to terms — it rejects an offer that breaks its limits and names the issue", async () => {
  const o = startPractice(makeStore(), "vendor", "buyer");
  await o.autoplay();
  await o.submitHumanAction({ action: "offer", offer: { unitPrice: 30, deliveryDays: 10, paymentDays: 60, contractMonths: 6 }, message: "Best I can do." });
  await o.autoplay();
  const reply = aiTurns(o)[0];
  assert.equal(reply.decision, "reject");
  assert.match(reply.message, /delivery/i);
  assert.ok(reply.reasoning.metrics.violations.includes("Delivery time"));
});

test("practice: a good human offer is accepted by the AI and ends the negotiation", async () => {
  const o = startPractice(makeStore(), "vendor", "buyer", { vendor: "Collaborative" });
  await o.autoplay();
  await o.submitHumanAction({ action: "offer", offer: { unitPrice: 48, deliveryDays: 40, paymentDays: 20, contractMonths: 22 }, message: "A generous offer." });
  await o.autoplay();
  assert.equal(o.status, "agreed");
  assert.equal(aiTurns(o)[0].decision, "accept");
  assert.equal(o.getState().awaiting, null);
});

test("practice: the human can accept the AI's offer to close the deal", async () => {
  const o = startPractice(makeStore(), "vendor", "vendor");
  await o.autoplay();
  await o.submitHumanAction({ action: "accept", message: "Deal." });
  assert.equal(o.status, "agreed");
  assert.deepEqual(o.outcome.terms, aiTurns(o)[0].offer);
});

test("practice (aggressive human): the AI holds firm, deadlock is detected and the ladder runs", async () => {
  const o = startPractice(makeStore(), "budget", "department", { manager: "Collaborative" });
  await playHuman(o, "aggressive");
  assert.ok(o.resolution.attempts.length >= 1, "resolution attempted");
  assert.ok(["agreed", "breakdown"].includes(o.status));
  const rejects = aiTurns(o).filter((t) => t.decision === "reject").length;
  assert.ok(rejects >= 1);
});

test("practice (unreasonable human): AI rejects absurd offers, calls it out, deadlock is declared and the outcome is a breakdown", async () => {
  const o = startPractice(makeStore(), "job", "candidate");
  await playHuman(o, "unreasonable");
  assert.equal(o.status, "breakdown");
  const replies = aiTurns(o).filter((t) => t.phase === "negotiation");
  assert.ok(replies.length >= 3);
  assert.ok(replies.every((t) => t.decision === "reject"), "every unreasonable offer was rejected");
  assert.ok(replies.some((t) => /well outside any realistic range/.test(t.message)), "AI calls out unrealistic proposals");
  assert.ok(o.deadlock.status === "deadlock" || o.resolution.attempts.length >= 1);
  assert.ok(o.turns.some((t) => t.type === "mediator_proposal" || t.type === "final_round"));
});

test("practice (changing strategy): when the human softens, the AI reciprocates with bigger concessions and a deal follows", async () => {
  const o = startPractice(makeStore(), "vendor", "buyer", { vendor: "Collaborative" });
  await playHuman(o, "changing");
  assert.equal(o.status, "agreed");
  const concessions = o.memory.vendor.concessions;
  const early = concessions.slice(0, 2).reduce((a, b) => a + b, 0);
  const late = concessions.slice(2).reduce((a, b) => a + b, 0);
  assert.ok(late > early, `late ${late.toFixed(3)} > early ${early.toFixed(3)}`);
});

test("practice (oscillating human): returning to earlier positions is detected", async () => {
  const o = startPractice(makeStore(), "budget", "manager", { department: "Aggressive" }, { deadlock: { positionRepeatLimit: 2 } });
  await playHuman(o, "oscillating");
  const sawSamePositions = o.resolution.attempts.length > 0 || o.deadlock.conditions.find((c) => c.id === "samePositions").current > 0;
  assert.ok(sawSamePositions);
});

test("practice: context matters — the same human offer gets a different AI answer after the human has conceded", async () => {
  const run = async (concedeFirst) => {
    const o = startPractice(makeStore(), "vendor", "buyer", { vendor: "Collaborative" });
    const buyer = o.agentById("buyer");
    await o.autoplay();
    await o.submitHumanAction({ action: "offer", offer: offerAt(o.scenario, buyer, 0.15), message: "First offer." });
    await o.autoplay();
    await o.submitHumanAction({ action: "offer", offer: offerAt(o.scenario, buyer, concedeFirst ? 0.45 : 0.15), message: "Second offer." });
    await o.autoplay();
    await o.submitHumanAction({ action: "offer", offer: offerAt(o.scenario, buyer, 0.5), message: "Third offer, identical in both runs." });
    await o.autoplay();
    return aiTurns(o).slice(-1)[0];
  };
  const a = await run(true);
  const b = await run(false);
  assert.notDeepEqual(a.offer, b.offer);
  assert.notEqual(a.message, b.message);
});

test("practice: AI responses are scenario-specific and never repeat", async () => {
  const terms = { vendor: /unit price|delivery|payment|contract/i, job: /salary|bonus|remote|joining|start date|leave/i, budget: /allocation|staff|deadline|upfront|review/i };
  for (const id of listScenarioIds()) {
    const sc = getScenario(id);
    const o = startPractice(makeStore(), id, sc.agents[0].id);
    await playHuman(o, "cooperative");
    const msgs = aiTurns(o).map((t) => t.message);
    assert.equal(new Set(msgs).size, msgs.length, `${id}: no repeated message`);
    assert.ok(msgs.every((m) => terms[id].test(m)), `${id}: messages mention the scenario's own issues`);
    for (const other of listScenarioIds().filter((x) => x !== id)) {
      assert.ok(!msgs.some((m) => /unit price/i.test(m) && id !== "vendor"), `${id}: no leakage from ${other}`);
    }
  }
});

test("practice: input validation protects the session", async () => {
  const o = startPractice(makeStore(), "vendor", "vendor");
  await o.autoplay();
  await assert.rejects(o.submitHumanAction({ action: "dance" }), /not available/);
  await assert.rejects(o.submitHumanAction({ action: "offer", offer: { unitPrice: 40 } }), /needs a number/);
  await assert.rejects(o.submitHumanAction({ action: "offer", offer: { unitPrice: 4000, deliveryDays: 20, paymentDays: 30, contractMonths: 12 } }), /between/);
  await assert.rejects(o.submitHumanAction({ action: "offer", offer: { unitPrice: "abc", deliveryDays: 20, paymentDays: 30, contractMonths: 12 } }), /needs a number/);
  assert.equal(o.turns.filter((t) => t.speaker.id === "vendor").length, 0, "invalid input did not consume a turn");
  const fresh = startPractice(makeStore(), "vendor", "buyer");
  await assert.rejects(fresh.submitHumanAction({ action: "accept" }), /not available/);
  const s = startPractice(makeStore(), "vendor", "vendor");
  await s.autoplay();
  await s.submitHumanAction({ action: "accept" });
  await assert.rejects(s.submitHumanAction({ action: "offer", offer: {} }), /already finished/);
});

test("practice: odd values are snapped to each term's step and out-of-limit human offers produce a warning", async () => {
  const o = startPractice(makeStore(), "vendor", "buyer");
  await o.autoplay();
  await o.submitHumanAction({ action: "offer", offer: { unitPrice: 55.3, deliveryDays: 35.4, paymentDays: 33, contractMonths: 12 }, message: "x" });
  const t = humanTurns(o)[0];
  assert.equal(t.offer.unitPrice, 55.5);
  assert.equal(t.offer.paymentDays, 35);
  assert.ok(t.reasoning.metrics.warnings.length >= 1);
});

test("practice: final round — the human can only accept or reject; rejecting ends in breakdown", async () => {
  const o = startPractice(makeStore(), "budget", "department", { manager: "Aggressive" });
  await playHuman(o, "unreasonable");
  assert.equal(o.status, "breakdown");
  const finals = o.turns.filter((t) => t.phase === "final" && t.reasoning);
  assert.ok(finals.length >= 1 && finals.length <= 3);
});

test("practice: the session keeps its complete state — history, offers and metrics grow turn by turn", async () => {
  const o = startPractice(makeStore(), "job", "candidate");
  await o.autoplay();
  const candidate = o.agentById("candidate");
  for (let i = 0; i < 3 && !o.finished; i++) {
    const before = o.turns.length;
    await o.submitHumanAction({ action: "offer", offer: offerAt(o.scenario, candidate, 0.2 + i * 0.1), message: `Round ${i + 1}` });
    await o.autoplay();
    assert.ok(o.turns.length >= before + 2);
    const s = o.getState();
    assert.equal(s.turns.length, o.turns.length);
    assert.equal(s.series.length, o.agentTurnCount);
    assert.ok(s.stances.every((x) => x.label));
  }
});
