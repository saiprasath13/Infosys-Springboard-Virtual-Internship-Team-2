"use strict";
const crypto = require("crypto");
const { getScenario } = require("./scenarios");
const { validateConfiguration } = require("./config");
const { Orchestrator, HttpError } = require("./orchestrator");
const { toHistoryRecord } = require("./analytics");

/** In-memory session store with a time-to-live. */
class SessionStore {
  constructor({ reasoning, history = null, ttlMs = 2 * 60 * 60 * 1000, maxSessions = 500 }) {
    this.reasoning = reasoning;
    this.history = history;
    this.ttlMs = ttlMs;
    this.maxSessions = maxSessions;
    this.sessions = new Map();
  }

  sweep() {
    const cutoff = Date.now() - this.ttlMs;
    for (const [id, s] of this.sessions) if (s.touched < cutoff) this.sessions.delete(id);
    while (this.sessions.size > this.maxSessions) this.sessions.delete(this.sessions.keys().next().value);
  }

  create(request, ownerUid, { scenarioOverride, origin = "played" } = {}) {
    const result = validateConfiguration(request, { scenarioOverride });
    if (!result.valid) {
      const err = new HttpError(400, "The configuration is not valid.");
      err.details = result;
      throw err;
    }
    this.sweep();
    const scenario = scenarioOverride || getScenario(result.configuration.scenarioId);
    const id = crypto.randomUUID();
    const orchestrator = new Orchestrator({
      id,
      scenario,
      configuration: result.configuration,
      reasoning: this.reasoning,
      // completed negotiations feed the Performance Analytics module
      onFinish: (o) => this.history?.add(ownerUid, toHistoryRecord(o, { origin })),
    });
    this.sessions.set(id, { orchestrator, ownerUid, touched: Date.now() });
    return { orchestrator, warnings: result.warnings };
  }

  get(id, ownerUid) {
    const entry = this.sessions.get(id);
    if (!entry) throw new HttpError(404, "Session not found or expired. Please start the negotiation again.");
    if (entry.ownerUid !== ownerUid) throw new HttpError(403, "This session belongs to another user.");
    entry.touched = Date.now();
    return entry.orchestrator;
  }
}

module.exports = { SessionStore };
