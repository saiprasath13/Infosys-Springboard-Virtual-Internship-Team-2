"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { makeStore, aiVsAi, startPractice, playHuman, silent, threePartyScenario } = require("./helpers");
const { getScenario } = require("../engine/scenarios");
const { gradeFor, SCORE_WEIGHTS, SummaryAgent } = require("../engine/summary");
const { SessionStore } = require("../engine/sessions");
const { ReasoningEngine } = require("../engine/reasoning");

const impossible = () => {
  const sc = JSON.parse(JSON.stringify(getScenario("vendor")));
  sc.agents[0].preferences.unitPrice = { ideal: 22, reservation: 28, weight: 0.45, hard: true };
  return sc;
};

test("the summary is generated automatically when an AI-vs-AI negotiation ends", async () => {
  const o = await aiVsAi(makeStore(), "vendor", { buyer: "Collaborative", vendor: "Risk-Averse" });
  const s = o.summary;
  assert.ok(s, "summary exists without any extra call");
  assert.equal(o.getState().summary.sessionId, o.id);
  assert.equal(s.agent, "Post-Interaction Summary Agent");
  assert.equal(s.outcome.label, "Agreement");
  assert.ok(s.outcome.termsText.includes("Unit price"));
  assert.ok(s.headline.includes("Resolution Quality"));
  assert.ok(s.narrative.length > 60);
  assert.ok(s.keyEvents.length >= 4);
  assert.ok(s.keyEvents.some((e) => e.type === "offer") && s.keyEvents.some((e) => e.type === "accept"));
  assert.ok(s.keyEvents.some((e) => e.type === "counter" || e.type === "reject"));
  assert.ok(s.keyEvents.at(-1).type === "outcome");
  assert.equal(s.agents.length, 2);
});

test("Resolution Quality Score: 0-100, four components with the documented weights", async () => {
  const o = await aiVsAi(makeStore(), "job", { candidate: "Aggressive", recruiter: "Aggressive" });
  const r = o.summary.resolutionScore;
  assert.deepEqual(r.components.map((c) => c.id), ["goal", "agreement", "concessions", "effectiveness"]);
  assert.deepEqual(r.components.map((c) => c.max), [SCORE_WEIGHTS.goal, SCORE_WEIGHTS.agreement, SCORE_WEIGHTS.concessions, SCORE_WEIGHTS.effectiveness]);
  assert.equal(SCORE_WEIGHTS.goal + SCORE_WEIGHTS.agreement + SCORE_WEIGHTS.concessions + SCORE_WEIGHTS.effectiveness, 100);
  assert.ok(r.components.every((c) => c.score >= 0 && c.score <= c.max && c.note.length > 10));
  assert.ok(Math.abs(r.score - r.components.reduce((s, c) => s + c.score, 0)) <= 1);
  assert.ok(r.score >= 0 && r.score <= 100);
  assert.equal(r.grade, gradeFor(r.score));
});

test("score ordering: a direct, fast, balanced agreement beats a long mediated one, and both beat a breakdown", async () => {
  const store = makeStore();
  const fast = await aiVsAi(store, "vendor", { buyer: "Risk-Averse", vendor: "Risk-Averse" });
  const slow = await aiVsAi(store, "vendor", { buyer: "Aggressive", vendor: "Aggressive" });
  const { orchestrator: bad } = store.create({ scenarioId: "vendor", mode: "ai-vs-ai" }, "t", { scenarioOverride: impossible() });
  await bad.runToCompletion();
  assert.equal(fast.summary.outcome.resolutionStage, 0);
  assert.ok(slow.summary.outcome.resolutionStage >= 1);
  assert.ok(fast.summary.resolutionScore.score > slow.summary.resolutionScore.score);
  assert.ok(slow.summary.resolutionScore.score > bad.summary.resolutionScore.score);
  const b = bad.summary;
  assert.equal(b.outcome.label, "No Agreement");
  assert.equal(b.outcome.terms, null);
  assert.equal(b.resolutionScore.components.find((c) => c.id === "goal").score, 0);
  assert.equal(b.resolutionScore.components.find((c) => c.id === "agreement").score, 0);
  assert.ok(b.resolutionScore.score < 30, `breakdown score ${b.resolutionScore.score}`);
  assert.ok(["Poor", "Failed"].includes(b.resolutionScore.grade));
});

test("every agent gets strengths, weaknesses and personalised recommendations", async () => {
  const store = makeStore();
  for (const [sc, p] of [["vendor", { buyer: "Aggressive", vendor: "Aggressive" }], ["budget", { manager: "Risk-Averse", department: "Aggressive" }], ["job", {}]]) {
    const o = await aiVsAi(store, sc, p);
    for (const a of o.summary.agents) {
      assert.ok(a.strengths.length >= 1 && a.weaknesses.length >= 1 && a.recommendations.length >= 2, `${sc}/${a.name}`);
      assert.ok(a.strengths.every((x) => x.title && x.detail));
      assert.ok(a.recommendations.every((t) => typeof t === "string" && t.length > 20));
      assert.ok(a.goalAchievement >= 0 && a.goalAchievement <= 1);
    }
  }
  // recommendations are specific to the agent: they mention its own most important issue
  const { orchestrator: bad } = store.create({ scenarioId: "vendor", mode: "ai-vs-ai", personalities: { buyer: "Collaborative", vendor: "Aggressive" } }, "t", { scenarioOverride: impossible() });
  await bad.runToCompletion();
  const buyer = bad.summary.agents.find((a) => a.agentId === "buyer");
  assert.ok(buyer.weaknesses.some((w) => w.title === "No deal reached"));
  assert.ok(buyer.recommendations.join(" ").toLowerCase().includes("unit price"));
});

test("practice mode: the summary describes the human and the AI and is created after the human's final move", async () => {
  const o = startPractice(makeStore(), "vendor", "buyer", { vendor: "Collaborative" });
  await playHuman(o, "cooperative");
  assert.ok(o.summary);
  assert.equal(o.summary.mode, "practice");
  assert.equal(o.summary.agents.find((a) => a.agentId === "buyer").isHuman, true);
  const human = o.summary.agents.find((a) => a.agentId === "buyer");
  assert.ok(human.strengths.length >= 1 && human.recommendations.length >= 2);
  assert.ok(o.summary.agents.find((a) => a.agentId === "vendor").isHuman === false);
});

test("practice mode: an unreasonable human produces a No Agreement summary that names the cause", async () => {
  const o = startPractice(makeStore(), "job", "candidate");
  await playHuman(o, "unreasonable");
  assert.equal(o.status, "breakdown");
  const s = o.summary;
  assert.equal(s.outcome.label, "No Agreement");
  const human = s.agents.find((a) => a.isHuman);
  assert.ok(human.weaknesses.some((w) => /limits|No deal/.test(w.title)));
  assert.ok(s.deadlock.events.length >= 1);
});

test("the summary is created exactly once and the onFinish hook fires once", async () => {
  let calls = 0;
  const store = new SessionStore({ reasoning: new ReasoningEngine({ logger: silent }) });
  const { orchestrator: o } = store.create({ scenarioId: "vendor", mode: "ai-vs-ai" }, "t");
  o.onFinish = () => (calls += 1);
  await o.runToCompletion();
  const first = o.summary;
  await o.finalizeIfDone();
  await o.finalizeIfDone();
  assert.equal(o.summary, first);
  assert.equal(calls, 1);
});

test("LLM narrative is used when valid and the rule-based narrative is the fallback", async () => {
  const good = { calls: 0, async generateJSON() { this.calls++; return { narrative: "The buyer and the vendor settled on a balanced contract after several rounds of give and take." }; } };
  const bad = { async generateJSON() { return { narrative: 42 }; } };
  const boom = { async generateJSON() { throw new Error("network down"); } };
  const o = await aiVsAi(makeStore(), "vendor", { buyer: "Collaborative", vendor: "Collaborative" });
  const withGood = await new SummaryAgent({ llm: good, logger: silent }).generate(o);
  assert.equal(withGood.narrativeSource, "llm");
  assert.match(withGood.narrative, /balanced contract/);
  for (const llm of [bad, boom]) {
    const s = await new SummaryAgent({ llm, logger: silent }).generate(o);
    assert.equal(s.narrativeSource, "rule-based");
    assert.ok(s.narrative.includes("Resolution Quality Score"));
  }
});

test("generate() refuses to summarise a running negotiation; three-party sessions are supported", async () => {
  const store = makeStore();
  const { orchestrator: running } = store.create({ scenarioId: "vendor", mode: "ai-vs-ai" }, "t");
  await running.stepAI();
  await assert.rejects(() => new SummaryAgent().generate(running), /not finished/);
  const { orchestrator: three } = store.create({ scenarioId: "three", mode: "ai-vs-ai" }, "t", { scenarioOverride: threePartyScenario() });
  await three.runToCompletion();
  assert.equal(three.summary.agents.length, 3);
  assert.ok(three.summary.resolutionScore.score >= 0);
});

test("regression: a human who accepts a deal beyond their own limit gets 0% goal achievement (never negative) and a clear weakness", async () => {
  const sc = getScenario("job");
  const o = startPractice(makeStore(), "job", "candidate", { recruiter: "Aggressive" });
  await o.autoplay();
  await o.submitHumanAction({ action: "offer", offer: Object.fromEntries(sc.issues.map((i) => [i.id, i.min])), message: "Opening proposal." });
  await o.autoplay();
  assert.equal(o.status, "agreed");
  const human = o.summary.agents.find((a) => a.isHuman);
  assert.ok(o.outcome.utilities.candidate < 0, "the raw utility is negative");
  assert.equal(human.goalAchievement, 0);
  assert.equal(human.belowLimit, true);
  assert.ok(human.weaknesses.some((w) => /beyond its own walk-away limit/.test(w.title)));
  assert.ok(human.recommendations[0].includes("walk-away limits"));
  assert.ok(o.summary.resolutionScore.components.every((c) => c.score >= 0));
});

test("regression: humans get no AI-personality advice and extended sessions are labelled", async () => {
  const o = startPractice(makeStore(), "vendor", "buyer", { vendor: "Aggressive" });
  await playHuman(o, "aggressive");
  const text = o.summary.agents.find((a) => a.isHuman).recommendations.join(" ");
  assert.ok(!/Your (Aggressive|Risk-Averse|Collaborative) profile/.test(text));
  const long = await aiVsAi(makeStore(), "budget", { manager: "Aggressive", department: "Aggressive" }, { maxRounds: 2 });
  assert.ok(long.summary.outcome.rounds > 2);
  assert.equal(long.summary.outcome.extendedBeyondLimit, true);
  assert.match(long.summary.resolutionScore.components.find((c) => c.id === "effectiveness").note, /extended by the resolution steps/);
});
