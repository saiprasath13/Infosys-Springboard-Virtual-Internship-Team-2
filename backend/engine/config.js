"use strict";
/**
 * Scenario-to-agent configuration logic and validation (Task 1).
 *
 *  loadScenarioConfiguration(id)   -> agents, roles, goals, constraints and default
 *                                      personalities for the chosen scenario.
 *  buildConfiguration(request)     -> applies the user's personality choices.
 *  validateConfiguration(request)  -> validates everything before a negotiation
 *                                      can begin; returns errors and warnings.
 *
 * The resulting configuration object is exactly what the Orchestrator Agent and
 * the negotiation agents receive.
 */
const { getScenario, listScenarioIds } = require("./scenarios");
const { PERSONALITY_NAMES } = require("./personalities");

const DEFAULT_SETTINGS = Object.freeze({
  maxRounds: null, // falls back to the scenario's maxRounds
  deadlock: {
    enabled: true,
    noChangeRounds: 3,
    changeEpsilon: 0.02,
    repeatedRejections: 3,
    similarityThreshold: 0.03,
    positionRepeatLimit: 2,
  },
  resolution: {
    enabled: true,
    compromiseWindowRounds: 1,
    stanceWindowRounds: 2,
  },
  preferences: {
    responseStyle: "Balanced",
    responseLength: "Medium",
  },
});

function loadScenarioConfiguration(scenarioId) {
  const scenario = getScenario(scenarioId);
  if (!scenario) return null;
  return {
    scenarioId: scenario.id,
    title: scenario.title,
    description: scenario.description,
    agents: scenario.agents.map((a) => ({
      id: a.id,
      name: a.name,
      role: a.role,
      description: a.description,
      goal: a.goal,
      objectives: a.objectives,
      constraints: a.constraints,
      personality: a.defaultPersonality,
    })),
  };
}

function isPlainObject(x) {
  return x && typeof x === "object" && !Array.isArray(x);
}

function mergeSettings(raw) {
  const s = isPlainObject(raw) ? raw : {};
  return {
    maxRounds: s.maxRounds ?? DEFAULT_SETTINGS.maxRounds,
    deadlock: { ...DEFAULT_SETTINGS.deadlock, ...(isPlainObject(s.deadlock) ? s.deadlock : {}) },
    resolution: { ...DEFAULT_SETTINGS.resolution, ...(isPlainObject(s.resolution) ? s.resolution : {}) },
    preferences: { ...DEFAULT_SETTINGS.preferences, ...(isPlainObject(s.preferences) ? s.preferences : {}) },
  };
}

function validateConfiguration(request, { scenarioOverride } = {}) {
  const errors = [];
  const warnings = [];
  const req = isPlainObject(request) ? request : {};

  const scenario = scenarioOverride || getScenario(req.scenarioId);
  if (!scenario) {
    errors.push({ field: "scenarioId", message: `Please select one of the available scenarios (${listScenarioIds().join(", ")}).` });
    return { valid: false, errors, warnings, configuration: null };
  }

  // Personalities: every agent needs exactly one valid personality.
  const personalities = isPlainObject(req.personalities) ? req.personalities : {};
  const chosen = {};
  for (const agent of scenario.agents) {
    const value = personalities[agent.id] ?? agent.defaultPersonality;
    if (!PERSONALITY_NAMES.includes(value)) {
      errors.push({ field: `personalities.${agent.id}`, message: `${agent.name} needs a personality: ${PERSONALITY_NAMES.join(", ")}.` });
    } else {
      chosen[agent.id] = value;
    }
  }
  for (const key of Object.keys(personalities)) {
    if (!scenario.agents.some((a) => a.id === key)) {
      errors.push({ field: `personalities.${key}`, message: `"${key}" is not an agent in this scenario.` });
    }
  }

  // Mode.
  const mode = req.mode ?? "ai-vs-ai";
  if (!["ai-vs-ai", "practice"].includes(mode)) {
    errors.push({ field: "mode", message: 'Mode must be "ai-vs-ai" or "practice".' });
  }
  let humanAgentId = null;
  if (mode === "practice") {
    humanAgentId = req.humanAgentId ?? null;
    if (!humanAgentId || !scenario.agents.some((a) => a.id === humanAgentId)) {
      errors.push({ field: "humanAgentId", message: "Practice mode needs the role you want to play." });
    }
  }

  // Settings.
  const settings = mergeSettings(req.settings);
  const maxRounds = settings.maxRounds ?? scenario.maxRounds;
  if (!Number.isInteger(maxRounds) || maxRounds < 2 || maxRounds > 30) {
    errors.push({ field: "settings.maxRounds", message: "Maximum rounds must be a whole number between 2 and 30." });
  }
  const d = settings.deadlock;
  const intIn = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  const numIn = (v, lo, hi) => typeof v === "number" && v >= lo && v <= hi;
  if (!intIn(d.noChangeRounds, 1, 10)) errors.push({ field: "settings.deadlock.noChangeRounds", message: "No-change rounds must be between 1 and 10." });
  if (!intIn(d.repeatedRejections, 2, 10)) errors.push({ field: "settings.deadlock.repeatedRejections", message: "Repeated rejections must be between 2 and 10." });
  if (!intIn(d.positionRepeatLimit, 1, 10)) errors.push({ field: "settings.deadlock.positionRepeatLimit", message: "Position repeat limit must be between 1 and 10." });
  if (!numIn(d.changeEpsilon, 0, 0.5)) errors.push({ field: "settings.deadlock.changeEpsilon", message: "Change threshold must be between 0 and 0.5." });
  if (!numIn(d.similarityThreshold, 0, 0.5)) errors.push({ field: "settings.deadlock.similarityThreshold", message: "Similarity threshold must be between 0 and 0.5." });
  if (!["Short", "Medium", "Detailed"].includes(settings.preferences.responseLength)) {
    settings.preferences.responseLength = "Medium";
  }
  if (!["Balanced", "Collaborative", "Firm"].includes(settings.preferences.responseStyle)) {
    settings.preferences.responseStyle = "Balanced";
  }

  // Scenario sanity (guards custom scenarios used in tests).
  for (const agent of scenario.agents) {
    const sum = Object.values(agent.preferences).reduce((acc, p) => acc + p.weight, 0);
    if (Math.abs(sum - 1) > 1e-6) {
      errors.push({ field: `agents.${agent.id}`, message: `Issue weights for ${agent.name} must add up to 1 (found ${sum.toFixed(2)}).` });
    }
  }
  if (scenario.agents.length < 2) errors.push({ field: "agents", message: "A negotiation needs at least two agents." });

  // Warning: both sides aggressive makes a stall likely.
  const all = scenario.agents.map((a) => chosen[a.id]);
  if (all.length >= 2 && all.every((p) => p === "Aggressive")) {
    warnings.push("All agents are Aggressive – expect a long stand-off and deadlock handling to be triggered.");
  }
  if (all.length >= 2 && all.every((p) => p === "Risk-Averse")) {
    warnings.push("All agents are Risk-Averse – they will protect their limits strictly and settle cautiously.");
  }

  if (errors.length) return { valid: false, errors, warnings, configuration: null };

  const configuration = {
    scenarioId: scenario.id,
    mode,
    humanAgentId,
    personalities: chosen,
    settings: { ...settings, maxRounds },
    agents: scenario.agents.map((a) => ({
      id: a.id,
      name: a.name,
      role: a.role,
      goal: a.goal,
      objectives: a.objectives,
      constraints: a.constraints,
      personality: chosen[a.id],
      isHuman: mode === "practice" && a.id === humanAgentId,
    })),
  };
  return { valid: true, errors, warnings, configuration };
}

module.exports = { DEFAULT_SETTINGS, loadScenarioConfiguration, validateConfiguration, mergeSettings };
