"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { SENTIMENTS, classifyTurn, classifyStance, textCue } = require("../engine/sentiment");
const { makeStore, aiVsAi, startPractice, playHuman } = require("./helpers");
const { getScenario } = require("../engine/scenarios");

const base = { decision: "counter", hasIncoming: true, incomingUtility: 0.3, previousIncomingUtility: null, ownUtility: 0.5, target: 0.6, concession: 0, violationCount: 0, rejectionStreak: 0, deadlockStatus: "none", phase: "negotiation", mediated: false, message: "", useText: false };

test("sentiment classifier: every label is one of the five required sentiments", () => {
  assert.deepEqual(SENTIMENTS, ["Neutral", "Interested", "Confident", "Frustrated", "Disappointed"]);
  const cases = [
    { ...base, decision: "accept", incomingUtility: 0.7 },
    { ...base, decision: "accept", incomingUtility: 0.1 },
    { ...base, decision: "reject", violationCount: 1 },
    { ...base, decision: "reject", rejectionStreak: 3 },
    { ...base, hasIncoming: false, decision: "offer", ownUtility: 0.9 },
    { ...base, decision: "final_offer", ownUtility: 0.1 },
  ];
  for (const c of cases) {
    const r = classifyTurn(c);
    assert.ok(SENTIMENTS.includes(r.sentiment));
    assert.ok(r.intensity >= 0 && r.intensity <= 1);
    assert.ok(r.reasons.length >= 1, "each label comes with a reason");
  }
});

test("sentiment classifier: key situations map to the expected emotion", () => {
  assert.equal(classifyTurn({ ...base, decision: "accept", incomingUtility: 0.7 }).sentiment, "Confident");
  assert.equal(classifyTurn({ ...base, decision: "accept", incomingUtility: 0.1 }).sentiment, "Disappointed");
  assert.equal(classifyTurn({ ...base, decision: "reject", rejectionStreak: 3 }).sentiment, "Frustrated");
  assert.equal(classifyTurn({ ...base, decision: "reject", violationCount: 1, rejectionStreak: 1 }).sentiment, "Disappointed");
  assert.equal(classifyTurn({ ...base, hasIncoming: false, decision: "offer", ownUtility: 0.9 }).sentiment, "Confident");
  assert.equal(classifyTurn({ ...base, incomingUtility: 0.5, previousIncomingUtility: 0.3 }).sentiment, "Interested");
  assert.equal(classifyTurn({ ...base, concession: 0.1, incomingUtility: 0.2, previousIncomingUtility: 0.2, target: 0.8 }).sentiment, "Disappointed");
  assert.equal(classifyTurn({ ...base, mediated: true }).sentiment, "Interested");
});

test("sentiment classifier: keyword cues are used for human messages only when asked to", () => {
  assert.equal(textCue("This is ridiculous, I am fed up."), "frustrated");
  assert.equal(textCue("I'm disappointed with this."), "disappointed");
  assert.equal(textCue("Sounds good, let's work together."), "interested");
  assert.equal(textCue(""), null);
  const neutral = { ...base, incomingUtility: 0.3, target: 0.6, ownUtility: 0.4 };
  assert.equal(classifyTurn({ ...neutral, message: "This is ridiculous!", useText: false }).sentiment, "Neutral");
  assert.equal(classifyTurn({ ...neutral, message: "This is ridiculous!", useText: true }).sentiment, "Frustrated");
});

test("stance classifier: opening, softened, hardened, steady, agreed", () => {
  assert.equal(classifyStance({ decision: "offer", hadStanding: false, hasOffer: true, standingBefore: null, standingAfter: 0.9 }).direction, "opening");
  assert.equal(classifyStance({ decision: "counter", hadStanding: true, hasOffer: true, standingBefore: 0.9, standingAfter: 0.8 }).direction, "softened");
  assert.equal(classifyStance({ decision: "counter", hadStanding: true, hasOffer: true, standingBefore: 0.6, standingAfter: 0.7 }).direction, "hardened");
  assert.equal(classifyStance({ decision: "reject", hadStanding: true, hasOffer: true, standingBefore: 0.7, standingAfter: 0.7 }).direction, "steady");
  assert.equal(classifyStance({ decision: "accept", hadStanding: true, hasOffer: false, standingBefore: 0.7, standingAfter: 0.7 }).direction, "agreed");
});

test("AI vs AI: the journey tracks both participants round by round, with stance and a final state", async () => {
  const o = await aiVsAi(makeStore(), "vendor", { buyer: "Aggressive", vendor: "Collaborative" });
  const j = o.getState().sentiment;
  assert.equal(j.participants.length, 2);
  assert.ok(j.rounds >= 2);
  for (const p of j.participants) {
    assert.ok(p.points.length >= 3);
    assert.ok(p.points.every((pt) => SENTIMENTS.includes(pt.sentiment)));
    assert.ok(p.points[p.points.length - 1].final, "the last point is the final emotional state");
    assert.ok(p.byRound.length >= 2);
    assert.equal(p.transitions.length, p.byRound.length - 1);
    assert.ok(p.transitions.every((t) => t.toRound > t.fromRound && typeof t.changed === "boolean"));
    assert.ok(["improving", "declining", "stable"].includes(p.summary.trend));
    assert.ok(p.points.some((pt) => pt.stance.direction === "opening"), "records the opening stance");
    const shifts = p.summary.stanceShifts;
    assert.ok(shifts.softened + shifts.hardened + shifts.steady >= 1, "records stance changes");
  }
  // at least one participant changes sentiment during a long negotiation
  assert.ok(j.participants.some((p) => p.summary.shifts >= 1));
});

test("an agreement ends with constructive final sentiments, a breakdown with negative ones", async () => {
  const ok = await aiVsAi(makeStore(), "vendor", { buyer: "Collaborative", vendor: "Risk-Averse" });
  const fin = ok.getState().sentiment.participants.map((p) => p.points[p.points.length - 1].sentiment);
  assert.ok(fin.every((s) => ["Confident", "Interested", "Disappointed"].includes(s)));
  const sc = JSON.parse(JSON.stringify(getScenario("vendor")));
  sc.agents[0].preferences.unitPrice = { ideal: 22, reservation: 28, weight: 0.45, hard: true };
  const { orchestrator: bad } = makeStore().create({ scenarioId: "vendor", mode: "ai-vs-ai" }, "t", { scenarioOverride: sc });
  await bad.runToCompletion();
  assert.equal(bad.status, "breakdown");
  const finals = bad.getState().sentiment.participants.map((p) => p.points[p.points.length - 1].sentiment);
  assert.ok(finals.every((s) => ["Frustrated", "Disappointed"].includes(s)), `breakdown final sentiments: ${finals}`);
});

test("practice mode: the human's frustrated wording is detected and the AI's private numbers stay hidden while running", async () => {
  const o = startPractice(makeStore(), "vendor", "buyer", { vendor: "Aggressive" });
  await o.autoplay();
  await o.submitHumanAction({ action: "offer", offer: o.scenario.issues.reduce((a, i) => ({ ...a, [i.id]: i.min }), {}), message: "This is ridiculous, you are wasting my time." });
  await o.autoplay(); // the API does this after every human action
  const mid = o.getState();
  const human = mid.sentiment.participants.find((p) => p.isHuman);
  assert.equal(human.points[0].sentiment, "Frustrated");
  const ai = mid.sentiment.participants.find((p) => !p.isHuman);
  assert.ok(ai.points.length >= 1);
  assert.ok(ai.points.every((p) => p.stance.standingUtility === null && p.stance.delta === null), "AI numbers hidden during the session");
  await playHuman(o, "cooperative");
  const end = o.getState();
  const aiEnd = end.sentiment.participants.find((p) => !p.isHuman);
  assert.ok(aiEnd.points.some((p) => p.stance.standingUtility !== null), "numbers are revealed once the session is over");
});

test("three-party negotiations are tracked for every participant", async () => {
  const { threePartyScenario } = require("./helpers");
  const sc = threePartyScenario();
  const { orchestrator: o } = makeStore().create({ scenarioId: "three", mode: "ai-vs-ai" }, "t", { scenarioOverride: sc });
  await o.runToCompletion();
  const j = o.getState().sentiment;
  assert.equal(j.participants.length, 3);
  assert.ok(j.participants.every((p) => p.points.length >= 2));
});
