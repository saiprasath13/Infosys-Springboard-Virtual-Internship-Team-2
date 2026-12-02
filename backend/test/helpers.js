"use strict";
const B = "../engine/";
const { SessionStore } = require(B + "sessions");
const { ReasoningEngine } = require(B + "reasoning");
const { getScenario } = require(B + "scenarios");
const U = require(B + "utility");
const { strategies, playHuman, offerAt, mid } = require(B + "practice-bots");

const silent = { warn() {}, info() {}, error() {} };

function makeStore(llm = null) {
  return new SessionStore({ reasoning: new ReasoningEngine({ llm, logger: silent }) });
}

async function aiVsAi(store, scenarioId, personalities = {}, settings = {}) {
  const { orchestrator } = store.create({ scenarioId, mode: "ai-vs-ai", personalities, settings }, "tester");
  await orchestrator.runToCompletion();
  return orchestrator;
}

function startPractice(store, scenarioId, humanAgentId, personalities = {}, settings = {}, scenarioOverride) {
  const { orchestrator } = store.create(
    { scenarioId, mode: "practice", humanAgentId, personalities, settings },
    "tester",
    { scenarioOverride }
  );
  return orchestrator;
}

/** Three-party scenario used to prove the orchestrator is not hard-wired to two agents. */
function threePartyScenario() {
  const base = getScenario("vendor");
  const issues = base.issues.slice(0, 2);
  const mk = (id, name, idealA, resA, idealB, resB, wa) => ({
    id,
    name,
    role: name,
    description: name,
    goal: "Reach a good deal",
    objectives: ["Good deal"],
    constraints: ["Stay within limits"],
    defaultPersonality: "Collaborative",
    justifications: {},
    preferences: {
      unitPrice: { ideal: idealA, reservation: resA, weight: wa, hard: true },
      deliveryDays: { ideal: idealB, reservation: resB, weight: 1 - wa, hard: false },
    },
  });
  return {
    ...base,
    id: "three",
    title: "Three-party test",
    issues,
    agents: [mk("a", "Alpha", 30, 50, 14, 40, 0.6), mk("b", "Beta", 50, 32, 45, 20, 0.5), mk("c", "Gamma", 42, 34, 25, 18, 0.5)],
  };
}

module.exports = { makeStore, aiVsAi, startPractice, strategies, playHuman, offerAt, mid, threePartyScenario, silent };
