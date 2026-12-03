"use strict";
/**
 * Express application factory. Authentication and the reasoning engine are
 * injected so the same app runs in production (Firebase + Gemini) and in tests.
 */
const express = require("express");
const cors = require("cors");
const { SCENARIOS, listScenarioIds, toPublicScenario } = require("./engine/scenarios");
const { PROFILES } = require("./engine/personalities");
const { DEFAULT_SETTINGS, validateConfiguration } = require("./engine/config");
const { SessionStore } = require("./engine/sessions");
const { HttpError } = require("./engine/orchestrator");
const { toMarkdown } = require("./engine/transcript");
const { HistoryStore } = require("./engine/history");
const { computeAnalytics, toHistoryRecord } = require("./engine/analytics");
const { ReasoningEngine } = require("./engine/reasoning");

function createRateLimiter({ windowMs = 60_000, max = 240 } = {}) {
  const hits = new Map();
  return (req, res, next) => {
    const key = req.user?.uid || req.ip;
    const now = Date.now();
    const entry = hits.get(key) || { start: now, count: 0 };
    if (now - entry.start > windowMs) {
      entry.start = now;
      entry.count = 0;
    }
    entry.count += 1;
    hits.set(key, entry);
    if (entry.count > max) return res.status(429).json({ error: "Too many requests. Please slow down." });
    next();
  };
}

const intOr = (value, fallback, lo, hi) => {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
};

function analyticsFilters(query) {
  const filters = {};
  if (query.scenarioId && listScenarioIds().includes(query.scenarioId)) filters.scenarioId = query.scenarioId;
  if (["ai-vs-ai", "practice"].includes(query.mode)) filters.mode = query.mode;
  if (["played", "batch"].includes(query.origin)) filters.origin = query.origin;
  if (query.limit) filters.limit = intOr(query.limit, 300, 1, 300);
  return filters;
}

function createApp({ authenticate, reasoning, allowedOrigins = [], store, history }) {
  const app = express();
  const records = history || new HistoryStore();
  const sessions = store || new SessionStore({ reasoning, history: records });

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.includes(origin)) callback(null, true);
        else callback(new Error("Not allowed by CORS"));
      },
    })
  );
  app.use(express.json({ limit: "1mb" }));

  // ---- public ---------------------------------------------------------------------------
  app.get("/api/health", (req, res) => res.json({ ok: true, engine: reasoning.mode }));

  app.get("/api/scenarios", (req, res) => {
    res.json({
      scenarios: listScenarioIds().map((id) => toPublicScenario(SCENARIOS[id])),
      personalities: Object.values(PROFILES).map((p) => ({ name: p.name, summary: p.summary })),
      defaultSettings: DEFAULT_SETTINGS,
    });
  });

  // ---- authenticated ------------------------------------------------------------------------
  const limiter = createRateLimiter();
  app.use("/api", authenticate, limiter);

  app.post("/api/config/validate", (req, res) => {
    const result = validateConfiguration(req.body);
    res.status(result.valid ? 200 : 400).json(result);
  });

  const respond = (res, orchestrator, extra = {}) => res.json({ state: orchestrator.getState(), ...extra });

  app.post("/api/sessions", async (req, res) => {
    const { orchestrator, warnings } = sessions.create(req.body, req.user.uid);
    // If an AI agent speaks first in Practice Mode, play until the human's turn.
    if (orchestrator.mode === "practice") await orchestrator.exclusive(() => orchestrator.autoplay());
    respond(res, orchestrator, { warnings });
  });

  app.get("/api/sessions/:id", (req, res) => {
    respond(res, sessions.get(req.params.id, req.user.uid));
  });

  app.post("/api/sessions/:id/step", async (req, res) => {
    const o = sessions.get(req.params.id, req.user.uid);
    if (o.finished) return respond(res, o, { turns: [] });
    if (o.awaiting === "human") throw new HttpError(409, "It is the human participant's turn.");
    const before = o.turns.length;
    await o.exclusive(() => o.stepAI());
    respond(res, o, { turns: o.turns.slice(before) });
  });

  app.post("/api/sessions/:id/run", async (req, res) => {
    const o = sessions.get(req.params.id, req.user.uid);
    const before = o.turns.length;
    await o.exclusive(() => o.runToCompletion());
    respond(res, o, { turns: o.turns.slice(before) });
  });

  app.post("/api/sessions/:id/human-action", async (req, res) => {
    const o = sessions.get(req.params.id, req.user.uid);
    if (o.mode !== "practice") throw new HttpError(400, "This session is not in Practice Mode.");
    const before = o.turns.length;
    await o.exclusive(async () => {
      await o.submitHumanAction(req.body || {});
      await o.autoplay();
    });
    respond(res, o, { turns: o.turns.slice(before) });
  });

  app.get("/api/sessions/:id/transcript", (req, res) => {
    const o = sessions.get(req.params.id, req.user.uid);
    const state = o.getState();
    if (req.query.format === "json") return res.json(state);
    res.type("text/markdown").send(toMarkdown(state));
  });

  app.get("/api/sessions/:id/summary", async (req, res) => {
    const o = sessions.get(req.params.id, req.user.uid);
    if (!o.finished) throw new HttpError(409, "The negotiation is still running; the summary is created when it ends.");
    if (!o.summary) await o.exclusive(() => o.finalizeIfDone());
    res.json({ summary: o.summary });
  });

  app.get("/api/sessions/:id/sentiment", (req, res) => {
    res.json({ sentiment: sessions.get(req.params.id, req.user.uid).getState().sentiment });
  });

  // ---- performance analytics -----------------------------------------------------------------------
  app.get("/api/analytics", (req, res) => {
    res.json(computeAnalytics(records.list(req.user.uid), analyticsFilters(req.query)));
  });

  app.get("/api/analytics/sessions", (req, res) => {
    const list = records.list(req.user.uid).map(({ perAgent, deadlock, ...rest }) => rest);
    res.json({ sessions: list.reverse() });
  });

  app.get("/api/analytics/sessions/:id", (req, res) => {
    const record = records.get(req.user.uid, req.params.id);
    if (!record) throw new HttpError(404, "That negotiation is not in your history.");
    res.json({ session: record });
  });

  app.delete("/api/analytics", (req, res) => {
    const origin = ["played", "batch"].includes(req.query.origin) ? req.query.origin : null;
    res.json({ removed: records.clear(req.user.uid, origin) });
  });

  /**
   * Runs a batch of simulated negotiations (rule-based engine, so it is instant and free) and
   * stores them as "batch" sessions: AI-vs-AI runs plus Practice-Mode runs in which a scripted
   * human (cooperative, aggressive, unreasonable, changing, oscillating) plays against the AI.
   * Used to fill the dashboard for demonstrations and tests.
   */
  app.post("/api/analytics/batch", async (req, res) => {
    const count = intOr(req.body?.count, 36, 1, 60);
    const includePractice = req.body?.includePractice !== false;
    const quiet = { warn() {}, info() {}, error() {} };
    const batchStore = new SessionStore({ reasoning: new ReasoningEngine({ llm: null, logger: quiet }), history: null, maxSessions: 1000 });
    const { PERSONALITY_NAMES } = require("./engine/personalities");
    const { playHuman } = require("./engine/practice-bots");
    const combos = [];
    for (const cap of [null, 6, 4]) {
      for (const id of listScenarioIds()) {
        for (const a of PERSONALITY_NAMES) for (const b of PERSONALITY_NAMES) combos.push({ cap, id, a, b });
      }
    }
    const bots = ["cooperative", "aggressive", "unreasonable", "changing", "oscillating"];
    const practiceCount = includePractice ? Math.floor(count / 3) : 0;
    const created = [];
    for (let i = 0; i < count - practiceCount; i++) {
      const { cap, id, a, b } = combos[(i * 37) % combos.length];
      const [first, second] = SCENARIOS[id].agents;
      const { orchestrator } = batchStore.create(
        { scenarioId: id, mode: "ai-vs-ai", personalities: { [first.id]: a, [second.id]: b }, settings: cap ? { maxRounds: cap } : {} },
        req.user.uid
      );
      await orchestrator.runToCompletion();
      created.push(toHistoryRecord(orchestrator, { origin: "batch" }));
    }
    const scenarioIds = listScenarioIds();
    for (let i = 0; i < practiceCount; i++) {
      const id = scenarioIds[i % scenarioIds.length];
      const [first, second] = SCENARIOS[id].agents;
      const human = i % 2 === 0 ? first : second;
      const ai = human === first ? second : first;
      const { orchestrator } = batchStore.create(
        { scenarioId: id, mode: "practice", humanAgentId: human.id, personalities: { [ai.id]: PERSONALITY_NAMES[(i + 1) % PERSONALITY_NAMES.length] } },
        req.user.uid
      );
      await playHuman(orchestrator, bots[i % bots.length]);
      if (orchestrator.finished) created.push(toHistoryRecord(orchestrator, { origin: "batch" }));
    }
    records.addMany(req.user.uid, created);
    res.json({ added: created.length, agreements: created.filter((r) => r.agreed).length, noAgreements: created.filter((r) => !r.agreed).length });
  });

  // ---- errors ---------------------------------------------------------------------------------
  app.use("/api", (req, res) => res.status(404).json({ error: "Not found." }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: err.message, ...(err.details ? { details: err.details } : {}) });
    }
    if (err.type === "entity.parse.failed") return res.status(400).json({ error: "Invalid JSON." });
    if (err.message === "Not allowed by CORS") return res.status(403).json({ error: err.message });
    console.error("Unexpected error:", err);
    res.status(500).json({ error: "Something went wrong on the server." });
  });

  return app;
}

module.exports = { createApp };
