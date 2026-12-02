"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { SCENARIOS, listScenarioIds, toPublicScenario, getScenario } = require("../engine/scenarios");
const { loadScenarioConfiguration, validateConfiguration } = require("../engine/config");
const { PERSONALITY_NAMES } = require("../engine/personalities");

test("exactly the three required scenarios exist", () => {
  assert.deepEqual(listScenarioIds(), ["vendor", "job", "budget"]);
  assert.equal(SCENARIOS.vendor.title, "Vendor Pricing Negotiation");
  assert.equal(SCENARIOS.job.title, "Job Offer Negotiation");
  assert.equal(SCENARIOS.budget.title, "Project Budget Allocation");
});

test("each scenario defines description, agents, roles, goals, objectives, constraints and default personalities", () => {
  for (const id of listScenarioIds()) {
    const s = getScenario(id);
    assert.ok(s.description && s.context, `${id} description`);
    assert.ok(s.constraints.length >= 2, `${id} scenario constraints`);
    assert.ok(s.agents.length >= 2, `${id} agents`);
    for (const a of s.agents) {
      assert.ok(a.name && a.role && a.description && a.goal, `${id}/${a.id} identity`);
      assert.ok(a.objectives.length >= 3, `${id}/${a.id} objectives`);
      assert.ok(a.constraints.length >= 3, `${id}/${a.id} constraints`);
      assert.ok(PERSONALITY_NAMES.includes(a.defaultPersonality));
      const sum = Object.values(a.preferences).reduce((x, p) => x + p.weight, 0);
      assert.ok(Math.abs(sum - 1) < 1e-9, `${id}/${a.id} weights sum to 1`);
      for (const issue of s.issues) assert.ok(a.preferences[issue.id], `${a.id} has preference for ${issue.id}`);
    }
  }
});

test("every scenario has a zone of possible agreement on every hard issue", () => {
  for (const id of listScenarioIds()) {
    const s = getScenario(id);
    for (const issue of s.issues) {
      let lo = issue.min;
      let hi = issue.max;
      for (const a of s.agents) {
        const p = a.preferences[issue.id];
        if (!p.hard) continue;
        if (p.ideal > p.reservation) lo = Math.max(lo, p.reservation);
        else hi = Math.min(hi, p.reservation);
      }
      assert.ok(lo <= hi, `${id}/${issue.id} feasible interval`);
    }
  }
});

test("selecting a scenario loads agents, roles, goals, constraints and default personalities", () => {
  const cfg = loadScenarioConfiguration("job");
  assert.equal(cfg.agents.length, 2);
  assert.deepEqual(cfg.agents.map((a) => [a.id, a.personality]), [["candidate", "Collaborative"], ["recruiter", "Risk-Averse"]]);
  assert.ok(cfg.agents.every((a) => a.goal && a.constraints.length && a.role));
  assert.equal(loadScenarioConfiguration("nope"), null);
});

test("validation accepts a correct configuration and exposes it to the orchestrator", () => {
  const r = validateConfiguration({ scenarioId: "vendor", personalities: { buyer: "Aggressive", vendor: "Risk-Averse" } });
  assert.equal(r.valid, true);
  assert.equal(r.configuration.personalities.buyer, "Aggressive");
  assert.equal(r.configuration.agents.length, 2);
  assert.equal(r.configuration.settings.maxRounds, 10);
});

test("validation rejects unknown scenario, bad personality, unknown agent and missing human role", () => {
  assert.equal(validateConfiguration({ scenarioId: "x" }).valid, false);
  assert.equal(validateConfiguration(null).valid, false);
  const bad = validateConfiguration({ scenarioId: "vendor", personalities: { buyer: "Sneaky" } });
  assert.equal(bad.valid, false);
  assert.match(bad.errors[0].message, /Aggressive, Collaborative, Risk-Averse/);
  assert.equal(validateConfiguration({ scenarioId: "vendor", personalities: { ghost: "Aggressive" } }).valid, false);
  assert.equal(validateConfiguration({ scenarioId: "vendor", mode: "practice" }).valid, false);
  assert.equal(validateConfiguration({ scenarioId: "vendor", mode: "practice", humanAgentId: "buyer" }).valid, true);
  assert.equal(validateConfiguration({ scenarioId: "vendor", mode: "weird" }).valid, false);
});

test("validation checks the configurable deadlock and round settings", () => {
  assert.equal(validateConfiguration({ scenarioId: "vendor", settings: { maxRounds: 1 } }).valid, false);
  assert.equal(validateConfiguration({ scenarioId: "vendor", settings: { deadlock: { noChangeRounds: 0 } } }).valid, false);
  assert.equal(validateConfiguration({ scenarioId: "vendor", settings: { deadlock: { noChangeRounds: 2, repeatedRejections: 4 } } }).valid, true);
});

test("all-aggressive configuration produces a warning, not an error", () => {
  const r = validateConfiguration({ scenarioId: "vendor", personalities: { buyer: "Aggressive", vendor: "Aggressive" } });
  assert.equal(r.valid, true);
  assert.equal(r.warnings.length, 1);
});

test("public view hides the AI opponent's private numbers in practice mode", () => {
  const view = toPublicScenario(getScenario("vendor"), { revealPrivateFor: "buyer" });
  assert.ok(view.agents[0].preferences);
  assert.equal(view.agents[1].preferences, undefined);
  assert.ok(view.agents[0].walkAwayLimits.length > 0);
});
