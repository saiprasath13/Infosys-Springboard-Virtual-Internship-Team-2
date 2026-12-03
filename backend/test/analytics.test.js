"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { makeStore, aiVsAi, startPractice, playHuman } = require("./helpers");
const { toHistoryRecord, computeAnalytics, PATH_NAMES } = require("../engine/analytics");
const { HistoryStore } = require("../engine/history");
const { SessionStore } = require("../engine/sessions");
const { ReasoningEngine } = require("../engine/reasoning");
const { getScenario } = require("../engine/scenarios");
const { silent } = require("./helpers");

async function corpus() {
  const store = makeStore();
  const records = [];
  const run = async (id, p, settings) => records.push(toHistoryRecord(await aiVsAi(store, id, p, settings)));
  await run("vendor", { buyer: "Aggressive", vendor: "Aggressive" });
  await run("vendor", { buyer: "Collaborative", vendor: "Collaborative" });
  await run("job", { candidate: "Risk-Averse", recruiter: "Aggressive" });
  await run("budget", { manager: "Aggressive", department: "Aggressive" });
  const sc = JSON.parse(JSON.stringify(getScenario("vendor")));
  sc.agents[0].preferences.unitPrice = { ideal: 22, reservation: 28, weight: 0.45, hard: true };
  const { orchestrator: bad } = store.create({ scenarioId: "vendor", mode: "ai-vs-ai", personalities: { buyer: "Collaborative", vendor: "Aggressive" } }, "t", { scenarioOverride: sc });
  await bad.runToCompletion();
  records.push(toHistoryRecord(bad));
  const p = startPractice(store, "job", "candidate");
  await playHuman(p, "unreasonable");
  records.push(toHistoryRecord(p));
  return records;
}

test("history record is compact, JSON-serialisable and carries the metrics analytics need", async () => {
  const r = (await corpus())[0];
  JSON.parse(JSON.stringify(r));
  for (const k of ["id", "scenarioId", "mode", "status", "agreed", "rounds", "maxRounds", "path", "score", "components", "perAgent", "deadlock", "patterns", "pair"]) assert.ok(k in r, k);
  assert.ok(PATH_NAMES.includes(r.path));
  assert.ok(JSON.stringify(r).length < 6000, `record is ${JSON.stringify(r).length} bytes`);
});

test("analytics: agreement rate, unsuccessful count and efficiency are computed from the sessions", async () => {
  const records = await corpus();
  const a = computeAnalytics(records);
  assert.equal(a.totalSessions, 6);
  assert.equal(a.overview.agreements + a.overview.noAgreements, 6);
  assert.equal(a.overview.noAgreements, records.filter((r) => !r.agreed).length);
  assert.ok(a.overview.noAgreements >= 2, "the impossible scenario and the unreasonable human both fail");
  assert.equal(a.overview.agreementRate, Number((a.overview.agreements / 6).toFixed(3)));
  const meanRounds = records.reduce((s, r) => s + r.rounds, 0) / 6;
  assert.ok(Math.abs(a.overview.avgRounds - meanRounds) < 0.06);
  assert.equal(a.efficiency.roundsHistogram.reduce((s, h) => s + h.agreed + h.failed, 0), 6);
  assert.equal(a.byResolutionPath.reduce((s, p) => s + p.count, 0), 6);
  assert.equal(a.efficiency.trend.length, 6);
});

test("analytics: goal achievement and concession patterns per personality and per round", async () => {
  const a = computeAnalytics(await corpus());
  const keys = a.agents.byPersonality.map((p) => p.key);
  assert.ok(keys.includes("Aggressive") && keys.includes("Collaborative"));
  for (const p of a.agents.byPersonality) {
    assert.ok(p.avgGoalAchievement >= 0 && p.avgGoalAchievement <= 1);
    assert.ok(p.agreementRate >= 0 && p.agreementRate <= 1);
  }
  assert.equal(a.concessionPatterns.byPersonality.Aggressive.length, a.concessionPatterns.rounds.length);
  assert.ok(a.concessionPatterns.byPersonality.Aggressive.some((v) => v > 0));
  assert.ok(a.agents.byController.some((c) => c.key === "Human") && a.agents.byController.some((c) => c.key === "AI"));
  assert.ok(a.agents.byRole.length >= 4);
});

test("analytics: deadlock triggers, repeated failure patterns and challenges are reported", async () => {
  const a = computeAnalytics(await corpus());
  assert.ok(a.deadlock.sessionsWithDeadlock >= 2);
  assert.ok(a.deadlock.triggers.length >= 1);
  assert.ok(a.deadlock.triggers.every((t) => t.count >= 1 && t.label));
  assert.ok(a.deadlock.triggers.some((t) => t.id === "noFeasibleCompromise"), "the impossible scenario shows up as 'no feasible compromise'");
  assert.ok(a.deadlock.patterns.length >= 1 && a.deadlock.patterns.every((p) => p.advice));
  assert.ok(a.deadlock.patterns.some((p) => p.id === "no-zone-of-agreement" && p.inFailures >= 1));
  assert.ok(a.challenges.length >= 2);
  assert.ok(a.challenges.some((c) => /without agreement/.test(c.title)));
});

test("analytics: filters by scenario, mode and limit; comparison list is newest first; empty input is handled", async () => {
  const records = await corpus();
  assert.equal(computeAnalytics(records, { scenarioId: "vendor" }).totalSessions, 3);
  assert.equal(computeAnalytics(records, { mode: "practice" }).totalSessions, 1);
  assert.equal(computeAnalytics(records, { limit: 2 }).totalSessions, 2);
  assert.equal(computeAnalytics(records, { origin: "batch" }).totalSessions, 0);
  const all = computeAnalytics(records);
  assert.ok(all.sessions.length === 6 && all.sessions[0].finishedAt >= all.sessions[5].finishedAt);
  const e = computeAnalytics([]);
  assert.equal(e.empty, true);
  assert.equal(e.totalSessions, 0);
});

test("analytics on a single session does not divide by zero", async () => {
  const a = computeAnalytics([toHistoryRecord(await aiVsAi(makeStore(), "vendor", { buyer: "Risk-Averse", vendor: "Risk-Averse" }))]);
  assert.equal(a.totalSessions, 1);
  assert.equal(a.overview.agreementRate, 1);
  assert.equal(a.deadlock.triggers.length, 0);
  JSON.stringify(a); // must be serialisable (no NaN/Infinity surprises)
  assert.ok(!JSON.stringify(a).includes("null,null,null,null"));
});

test("history store: finished sessions are stored per user automatically, deduplicated, persisted to disk and clearable", async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "neg-")), "history.json");
  const history = new HistoryStore({ file, logger: silent });
  const store = new SessionStore({ reasoning: new ReasoningEngine({ logger: silent }), history });
  const mk = async (uid) => {
    const { orchestrator: o } = store.create({ scenarioId: "vendor", mode: "ai-vs-ai", personalities: { buyer: "Collaborative", vendor: "Collaborative" } }, uid);
    await o.runToCompletion();
    return o;
  };
  const a = await mk("alice");
  await mk("alice");
  await mk("bob");
  assert.equal(history.list("alice").length, 2);
  assert.equal(history.list("bob").length, 1);
  assert.equal(history.get("alice", a.id).scenarioId, "vendor");
  history.add("alice", history.get("alice", a.id));
  assert.equal(history.list("alice").length, 2, "same session id is not stored twice");
  const reloaded = new HistoryStore({ file, logger: silent });
  assert.equal(reloaded.list("alice").length, 2, "records survive a restart");
  assert.equal(reloaded.clear("alice"), 2);
  assert.equal(reloaded.list("alice").length, 0);
  assert.equal(reloaded.list("bob").length, 1);
  assert.equal(new HistoryStore({ file: "/nonexistent-dir-xyz/h.json", logger: silent }).list("x").length, 0);
});

test("history store: a corrupt file does not stop the server from starting", () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "neg-")), "history.json");
  fs.writeFileSync(file, "{not json");
  const h = new HistoryStore({ file, logger: silent });
  assert.equal(h.list("a").length, 0);
});

test("history store: respects the per-user cap", () => {
  const h = new HistoryStore({ maxPerUser: 3, logger: silent });
  for (let i = 0; i < 5; i++) h.add("u", { id: `r${i}` });
  assert.deepEqual(h.list("u").map((r) => r.id), ["r2", "r3", "r4"]);
});

test("regression: human players are reported as Human, not under an AI personality", async () => {
  const records = await corpus();
  const practiceRecord = records.find((r) => r.mode === "practice");
  assert.ok(practiceRecord.pair.startsWith("Human vs") || practiceRecord.pair.endsWith("vs Human"));
  const a = computeAnalytics(records);
  const personalityRows = a.agents.byPersonality.reduce((s, p) => s + p.sessions, 0);
  const aiAgents = records.flatMap((r) => r.perAgent).filter((x) => !x.isHuman).length;
  assert.equal(personalityRows, aiAgents, "only AI agents are grouped by personality");
  assert.ok(a.agents.byController.find((c) => c.key === "Human"));
  assert.ok(a.concessionPatterns.byPersonality.Human, "human concessions have their own series");
  assert.ok(!records.some((r) => r.patterns.includes("all-aggressive") && r.mode === "practice"));
});
