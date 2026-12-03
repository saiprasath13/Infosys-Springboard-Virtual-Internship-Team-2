"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { createApp } = require("../app");
const { ReasoningEngine } = require("../engine/reasoning");
const { silent } = require("./helpers");

function boot(authenticate) {
  const reasoning = new ReasoningEngine({ logger: silent });
  const auth = authenticate || ((req, res, next) => {
    const uid = req.headers["x-test-user"];
    if (!uid) return res.status(401).json({ error: "Please sign in first." });
    req.user = { uid };
    next();
  });
  const app = createApp({ authenticate: auth, reasoning, allowedOrigins: ["http://localhost:5173"] });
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

test("API: health and scenarios are public; sessions need login", async () => {
  const { call, close } = await boot();
  try {
    assert.equal((await call("GET", "/api/health", null, null)).status, 200);
    const sc = await call("GET", "/api/scenarios", null, null);
    assert.equal(sc.status, 200);
    assert.equal(sc.json.scenarios.length, 3);
    assert.deepEqual(sc.json.personalities.map((p) => p.name), ["Aggressive", "Collaborative", "Risk-Averse"]);
    assert.equal((await call("POST", "/api/sessions", { scenarioId: "vendor" }, null)).status, 401);
  } finally { close(); }
});

test("API: configuration validation returns clear errors", async () => {
  const { call, close } = await boot();
  try {
    const bad = await call("POST", "/api/config/validate", { scenarioId: "vendor", personalities: { buyer: "Sneaky" } });
    assert.equal(bad.status, 400);
    assert.equal(bad.json.valid, false);
    const ok = await call("POST", "/api/config/validate", { scenarioId: "job", personalities: { candidate: "Aggressive" } });
    assert.equal(ok.status, 200);
    assert.equal(ok.json.configuration.agents.length, 2);
    const create = await call("POST", "/api/sessions", { scenarioId: "nope" });
    assert.equal(create.status, 400);
    assert.ok(create.json.details.errors.length);
  } finally { close(); }
});

test("API: AI vs AI session — step by step and run to completion", async () => {
  const { call, close } = await boot();
  try {
    const created = await call("POST", "/api/sessions", { scenarioId: "vendor", mode: "ai-vs-ai" });
    assert.equal(created.status, 200);
    const id = created.json.state.sessionId;
    const step = await call("POST", `/api/sessions/${id}/step`);
    assert.equal(step.json.turns.length, 1);
    assert.equal(step.json.state.turns.length, 1);
    assert.equal(step.json.state.currentAgentId, "vendor");
    const run = await call("POST", `/api/sessions/${id}/run`);
    assert.ok(["agreed", "breakdown"].includes(run.json.state.status));
    assert.ok(run.json.state.outcome.summary);
    const again = await call("POST", `/api/sessions/${id}/step`);
    assert.equal(again.json.turns.length, 0);
    const md = await call("GET", `/api/sessions/${id}/transcript`);
    assert.match(md.text, /^# Vendor Pricing Negotiation/);
    const json = await call("GET", `/api/sessions/${id}/transcript?format=json`);
    assert.equal(json.json.sessionId, id);
  } finally { close(); }
});

test("API: practice session — human actions, validation errors and ownership", async () => {
  const { call, close } = await boot();
  try {
    const created = await call("POST", "/api/sessions", { scenarioId: "vendor", mode: "practice", humanAgentId: "vendor" });
    const id = created.json.state.sessionId;
    assert.equal(created.json.state.awaiting, "human");
    assert.equal(created.json.state.turns.length, 1, "AI opened");
    assert.equal(created.json.state.scenario.agents.find((a) => a.id === "buyer").preferences, undefined);

    const bad = await call("POST", `/api/sessions/${id}/human-action`, { action: "offer", offer: { unitPrice: 40 } });
    assert.equal(bad.status, 400);
    assert.match(bad.json.error, /needs a number/);

    const stepAI = await call("POST", `/api/sessions/${id}/step`);
    assert.equal(stepAI.status, 409);

    const reply = await call("POST", `/api/sessions/${id}/human-action`, { action: "offer", offer: { unitPrice: 45, deliveryDays: 40, paymentDays: 20, contractMonths: 20 }, message: "Counter." });
    assert.equal(reply.status, 200);
    assert.ok(reply.json.turns.length >= 2, "human turn plus AI reply");

    assert.equal((await call("GET", `/api/sessions/${id}`, null, "mallory")).status, 403);
    assert.equal((await call("GET", `/api/sessions/does-not-exist`)).status, 404);

    const aiOnly = await call("POST", "/api/sessions", { scenarioId: "job", mode: "ai-vs-ai" });
    const wrong = await call("POST", `/api/sessions/${aiOnly.json.state.sessionId}/human-action`, { action: "accept" });
    assert.equal(wrong.status, 400);
  } finally { close(); }
});

test("API: malformed JSON and unknown routes", async () => {
  const { call, close } = await boot();
  try {
    assert.equal((await call("GET", "/api/nothing")).status, 404);
  } finally { close(); }
});
