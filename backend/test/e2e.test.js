"use strict";
/**
 * End-to-end tests through the real HTTP API (the same contract the React frontend uses).
 * They cover Simulation Mode (AI vs AI), Practice Mode (Human vs AI) and the integration of
 * Orchestrator, Agent Reasoning, Counteroffer Evaluation and Deadlock Detection with the
 * Post-Interaction Summary Agent, Sentiment Tracking, Resolution Scoring and Performance Analytics.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const { createApp } = require("../app");
const { ReasoningEngine } = require("../engine/reasoning");
const { HistoryStore } = require("../engine/history");
const { silent } = require("./helpers");
const { getScenario } = require("../engine/scenarios");
const U = require("../engine/utility");

function boot({ llm = null } = {}) {
  const reasoning = new ReasoningEngine({ llm, logger: silent });
  const auth = (req, res, next) => {
    const uid = req.headers["x-test-user"];
    if (!uid) return res.status(401).json({ error: "Please sign in first." });
    req.user = { uid };
    next();
  };
  const app = createApp({ authenticate: auth, reasoning, allowedOrigins: ["http://localhost:5173"], history: new HistoryStore({ logger: silent }) });
  return new Promise((resolve) => {
    const server = app.listen(0, () => {
      const base = `http://127.0.0.1:${server.address().port}`;
      const call = async (method, path, body, user = "alice") => {
        const res = await fetch(base + path, { method, headers: { "content-type": "application/json", ...(user ? { "x-test-user": user } : {}) }, body: body ? JSON.stringify(body) : undefined });
        const text = await res.text();
        let json = null;
        try { json = JSON.parse(text); } catch { /* markdown */ }
        return { status: res.status, json, text };
      };
      resolve({ call, close: () => server.close() });
    });
  });
}

const offerFor = (scenario, agent, fraction) => U.offerAtConcession(agent, scenario, fraction);

test("E2E Simulation Mode: create → step turn by turn → outcome, summary, sentiment and analytics appear automatically", async () => {
  const { call, close } = await boot();
  try {
    const created = await call("POST", "/api/sessions", { scenarioId: "vendor", mode: "ai-vs-ai", personalities: { buyer: "Aggressive", vendor: "Collaborative" } });
    assert.equal(created.status, 200);
    const id = created.json.state.sessionId;
    assert.equal(created.json.state.summary, null, "no summary while running");
    assert.equal((await call("GET", `/api/sessions/${id}/summary`)).status, 409, "summary is refused while the session is running");
    let state = created.json.state;
    let guard = 0;
    while (state.status !== "agreed" && state.status !== "breakdown" && guard++ < 80) {
      state = (await call("POST", `/api/sessions/${id}/step`)).json.state;
      assert.ok(state.sentiment.participants.every((p) => p.points.length <= state.turns.length));
    }
    assert.equal(state.status, "agreed");
    assert.ok(state.summary, "the last step already carries the summary");
    assert.equal(state.sentiment.participants.length, 2);
    const summary = (await call("GET", `/api/sessions/${id}/summary`)).json.summary;
    assert.equal(summary.sessionId, id);
    assert.equal(summary.outcome.label, "Agreement");
    const sentiment = (await call("GET", `/api/sessions/${id}/sentiment`)).json.sentiment;
    assert.equal(sentiment.participants.length, 2);
    const analytics = (await call("GET", "/api/analytics")).json;
    assert.equal(analytics.totalSessions, 1);
    assert.equal(analytics.overview.agreements, 1);
    assert.equal((await call("GET", `/api/analytics/sessions/${id}`)).json.session.score, summary.resolutionScore.score);
  } finally { close(); }
});

test("E2E Simulation Mode: 'finish now' (run) on every scenario yields a complete, consistent summary", async () => {
  const { call, close } = await boot();
  try {
    for (const scenarioId of ["vendor", "job", "budget"]) {
      const created = await call("POST", "/api/sessions", { scenarioId, mode: "ai-vs-ai" });
      const run = await call("POST", `/api/sessions/${created.json.state.sessionId}/run`);
      const s = run.json.state;
      assert.ok(["agreed", "breakdown"].includes(s.status), scenarioId);
      assert.equal(s.summary.outcome.status, s.status);
      assert.equal(s.summary.outcome.rounds, s.outcome.rounds);
      assert.equal(s.summary.agents.length, s.scenario.agents.length);
      assert.equal(s.summary.sentiment.participants.length, s.scenario.agents.length);
    }
    assert.equal((await call("GET", "/api/analytics")).json.totalSessions, 3);
  } finally { close(); }
});

test("E2E Practice Mode: the human negotiates through the API and the summary describes both sides", async () => {
  const { call, close } = await boot();
  try {
    const created = await call("POST", "/api/sessions", { scenarioId: "vendor", mode: "practice", humanAgentId: "buyer", personalities: { vendor: "Collaborative" } });
    assert.equal(created.json.state.awaiting, "human", "AI speaks only after the human opens");
    const id = created.json.state.sessionId;
    const sc = getScenario("vendor");
    const buyer = sc.agents[0];
    let state = created.json.state;
    let n = 0;
    while (state.status !== "agreed" && state.status !== "breakdown" && n++ < 30) {
      const pending = state.pending && state.pending.proposerId !== "buyer" ? state.pending : null;
      let action;
      if (pending && U.utility(buyer, pending.offer) >= 0.4) action = { action: "accept", message: "That works for me." };
      else action = { action: "offer", offer: offerFor(sc, buyer, Math.min(0.5, 0.15 + 0.05 * n)), message: "Here is my proposal." };
      if (state.phase === "final" && action.action === "offer") action = { action: "reject" };
      const r = await call("POST", `/api/sessions/${id}/human-action`, action);
      assert.equal(r.status, 200, JSON.stringify(r.json));
      state = r.json.state;
    }
    assert.ok(["agreed", "breakdown"].includes(state.status));
    assert.ok(state.summary);
    const human = state.summary.agents.find((a) => a.isHuman);
    assert.equal(human.agentId, "buyer");
    assert.ok(human.recommendations.length >= 2);
    assert.equal(state.sentiment.participants.find((p) => p.isHuman).agentId, "buyer");
    assert.equal((await call("GET", "/api/analytics?mode=practice")).json.totalSessions, 1);
    assert.equal((await call("GET", "/api/analytics?mode=ai-vs-ai")).json.totalSessions, 0);
  } finally { close(); }
});

test("E2E Practice Mode: the AI opponent's private numbers are not leaked through sentiment or analytics while the session runs", async () => {
  const { call, close } = await boot();
  try {
    const created = await call("POST", "/api/sessions", { scenarioId: "vendor", mode: "practice", humanAgentId: "buyer", personalities: { vendor: "Aggressive" } });
    const id = created.json.state.sessionId;
    const sc = getScenario("vendor");
    const r = await call("POST", `/api/sessions/${id}/human-action`, { action: "offer", offer: offerFor(sc, sc.agents[0], 0.2), message: "Opening proposal." });
    const ai = r.json.state.sentiment.participants.find((p) => !p.isHuman);
    assert.ok(ai.points.length >= 1);
    assert.ok(ai.points.every((p) => p.stance.standingUtility === null && p.stance.target === null));
    assert.equal(r.json.state.summary, null);
    const s2 = await call("GET", `/api/sessions/${id}/sentiment`);
    assert.ok(s2.json.sentiment.participants.find((p) => !p.isHuman).points.every((p) => p.stance.standingUtility === null));
  } finally { close(); }
});

test("E2E integration: deadlock detection → mediator → summary and analytics agree with each other", async () => {
  const { call, close } = await boot();
  try {
    const created = await call("POST", "/api/sessions", { scenarioId: "vendor", mode: "ai-vs-ai", personalities: { buyer: "Aggressive", vendor: "Aggressive" } });
    const state = (await call("POST", `/api/sessions/${created.json.state.sessionId}/run`)).json.state;
    const types = state.turns.map((t) => t.type);
    assert.ok(types.includes("mediator_proposal"), "deadlock detection triggered the mediator");
    const summary = state.summary;
    assert.ok(summary.keyEvents.some((e) => e.type === "mediator_proposal"));
    assert.ok(summary.deadlock.events.length >= 1 && summary.deadlock.events[0].triggers.length >= 1);
    assert.ok(summary.outcome.resolutionStage >= 1 || state.status === "breakdown");
    assert.ok(summary.agents.some((a) => a.weaknesses.some((w) => w.title === "Needed outside help to close")) || state.status === "breakdown");
    const a = (await call("GET", "/api/analytics")).json;
    assert.equal(a.deadlock.sessionsWithDeadlock, 1);
    assert.equal(a.deadlock.triggers[0].id, summary.deadlock.events[0].triggers[0]);
    assert.equal(a.sessions[0].score, summary.resolutionScore.score);
  } finally { close(); }
});

test("E2E integration: LLM-written agent messages still produce summary, sentiment and analytics", async () => {
  const llm = {
    async generateJSON({ system }) {
      if (/Post-Interaction Summary Agent/.test(system)) return { narrative: "The two parties exchanged proposals and finally settled on mutually acceptable terms." };
      throw new Error("model unavailable"); // reasoning calls fall back to the rule-based composer
    },
  };
  const { call, close } = await boot({ llm });
  try {
    const created = await call("POST", "/api/sessions", { scenarioId: "job", mode: "ai-vs-ai" });
    const state = (await call("POST", `/api/sessions/${created.json.state.sessionId}/run`)).json.state;
    assert.equal(state.engine, "llm");
    assert.ok(state.turns.filter((t) => t.reasoning).every((t) => t.reasoning.source === "rule-based" && t.reasoning.fallbackReason));
    assert.equal(state.summary.narrativeSource, "llm");
    assert.ok(state.sentiment.participants.every((p) => p.points.length >= 2));
    assert.equal((await call("GET", "/api/analytics")).json.totalSessions, 1);
  } finally { close(); }
});

test("E2E edge cases: tiny round limit, detection switched off, human accepts immediately", async () => {
  const { call, close } = await boot();
  try {
    const tiny = await call("POST", "/api/sessions", { scenarioId: "budget", mode: "ai-vs-ai", personalities: { manager: "Aggressive", department: "Aggressive" }, settings: { maxRounds: 2 } });
    const t = (await call("POST", `/api/sessions/${tiny.json.state.sessionId}/run`)).json.state;
    assert.ok(["agreed", "breakdown"].includes(t.status));
    assert.ok(t.summary.resolutionScore.score >= 0 && t.summary.resolutionScore.score <= 100);

    const off = await call("POST", "/api/sessions", { scenarioId: "vendor", mode: "ai-vs-ai", personalities: { buyer: "Aggressive", vendor: "Aggressive" }, settings: { maxRounds: 4, deadlock: { enabled: false }, resolution: { enabled: false } } });
    const o = (await call("POST", `/api/sessions/${off.json.state.sessionId}/run`)).json.state;
    assert.ok(["agreed", "breakdown"].includes(o.status));
    assert.ok(o.summary, "a summary exists even when deadlock handling is disabled");
    assert.equal(o.summary.deadlock.events.length, 0);

    const prac = await call("POST", "/api/sessions", { scenarioId: "vendor", mode: "practice", humanAgentId: "vendor", personalities: { buyer: "Collaborative" } });
    // the AI buyer opens; accept right away
    const accept = await call("POST", `/api/sessions/${prac.json.state.sessionId}/human-action`, { action: "accept" });
    assert.equal(accept.status, 200);
    assert.equal(accept.json.state.status, "agreed");
    assert.equal(accept.json.state.summary.outcome.rounds, 1);
    assert.equal(accept.json.state.summary.resolutionScore.components.find((c) => c.id === "agreement").score, 25);
  } finally { close(); }
});

test("E2E analytics API: batch fill, filters, per-user isolation, delete, validation", async () => {
  const { call, close } = await boot();
  try {
    assert.equal((await call("GET", "/api/analytics", null, null)).status, 401);
    const empty = await call("GET", "/api/analytics");
    assert.equal(empty.json.empty, true);
    const batch = await call("POST", "/api/analytics/batch", { count: 30 });
    assert.equal(batch.status, 200);
    assert.equal(batch.json.added, 30);
    assert.equal(batch.json.agreements + batch.json.noAgreements, 30);
    const all = (await call("GET", "/api/analytics")).json;
    assert.equal(all.totalSessions, 30);
    assert.ok(all.byMode.some((m) => m.key === "practice") && all.byMode.some((m) => m.key === "ai-vs-ai"));
    assert.equal((await call("GET", "/api/analytics?mode=practice")).json.totalSessions, all.byMode.find((m) => m.key === "practice").sessions);
    assert.equal((await call("GET", "/api/analytics?scenarioId=nope")).json.totalSessions, 30, "unknown filter values are ignored");
    assert.equal((await call("GET", "/api/analytics?limit=5")).json.totalSessions, 5);
    assert.equal((await call("GET", "/api/analytics", null, "bob")).json.empty, true, "other users do not see alice's history");
    assert.equal((await call("GET", `/api/analytics/sessions/${all.sessions[0].id}`, null, "bob")).status, 404);
    assert.equal((await call("GET", "/api/analytics/sessions")).json.sessions.length, 30);
    const big = await call("POST", "/api/analytics/batch", { count: 9999 });
    assert.equal(big.json.added, 60, "batch size is capped");
    const del = await call("DELETE", "/api/analytics?origin=batch");
    assert.equal(del.json.removed, 90);
    assert.equal((await call("GET", "/api/analytics")).json.empty, true);
  } finally { close(); }
});

test("E2E: a session of another user cannot be summarised, and unknown sessions return 404", async () => {
  const { call, close } = await boot();
  try {
    const created = await call("POST", "/api/sessions", { scenarioId: "vendor", mode: "ai-vs-ai" });
    const id = created.json.state.sessionId;
    await call("POST", `/api/sessions/${id}/run`);
    assert.equal((await call("GET", `/api/sessions/${id}/summary`, null, "mallory")).status, 403);
    assert.equal((await call("GET", `/api/sessions/${id}/sentiment`, null, "mallory")).status, 403);
    assert.equal((await call("GET", "/api/sessions/does-not-exist/summary")).status, 404);
  } finally { close(); }
});
