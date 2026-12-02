"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { makeStore, aiVsAi, threePartyScenario } = require("./helpers");
const { listScenarioIds, getScenario } = require("../engine/scenarios");
const { PERSONALITY_NAMES, getProfile } = require("../engine/personalities");
const U = require("../engine/utility");

const agentTurns = (o) => o.turns.filter((t) => t.reasoning);

test("the orchestrator manages turn order, round counts, history and state", async () => {
  const o = await aiVsAi(makeStore(), "vendor");
  const turns = agentTurns(o);
  const order = o.agents.map((a) => a.id);
  turns.forEach((t, i) => {
    assert.equal(t.speaker.id, order[i % 2], `turn ${i} follows the defined sequence`);
    assert.equal(t.round, Math.floor(i / 2) + 1, `round number for turn ${i}`);
    assert.equal(t.agentTurnIndex, i);
  });
  assert.deepEqual(o.turns.map((t) => t.turn), o.turns.map((_, i) => i + 1), "history is complete and numbered");
  const s = o.getState();
  assert.ok(["agreed", "breakdown"].includes(s.status));
  assert.equal(s.metrics.agentTurns, turns.length);
  assert.equal(s.series.length, turns.length, "one convergence data point per agent turn");
  assert.equal(s.currentAgentId, null);
  assert.ok(s.outcome.summary);
});

test("AI vs AI works for all three scenarios and ends with a clear outcome", async () => {
  for (const id of listScenarioIds()) {
    const o = await aiVsAi(makeStore(), id);
    const s = o.getState();
    assert.ok(["agreed", "breakdown"].includes(s.outcome.status), id);
    assert.ok(s.turns.length > 4, `${id} produced a real exchange`);
    const first = agentTurns(o)[0];
    assert.equal(first.decision, "offer", "negotiation opens with an offer");
    assert.ok(o.turns[o.turns.length - 1].type === "outcome", "final system event announces the outcome");
  }
});

test("every agent turn evaluates the incoming offer before deciding, and carries an explanation", async () => {
  const o = await aiVsAi(makeStore(), "job");
  for (const t of agentTurns(o).slice(1)) {
    if (!["accept", "reject", "counter"].includes(t.decision)) continue;
    assert.ok(t.reasoning.metrics.incomingUtility !== null, `turn ${t.turn} has an evaluation of the incoming offer`);
    assert.ok(t.reasoning.explanation.length > 30);
  }
});

test("matrix: all 27 scenario × personality pairings finish correctly and consistently", async () => {
  const store = makeStore();
  const seen = { direct: 0, mediated: 0, finalRound: 0, breakdown: 0 };
  for (const id of listScenarioIds()) {
    const sc = getScenario(id);
    for (const a of PERSONALITY_NAMES) {
      for (const b of PERSONALITY_NAMES) {
        const o = await aiVsAi(store, id, { [sc.agents[0].id]: a, [sc.agents[1].id]: b });
        const label = `${id} ${a} vs ${b}`;
        const s = o.getState();
        assert.ok(["agreed", "breakdown"].includes(s.status), label);
        assert.ok(o.agentTurnCount < o.hardCap, `${label} terminates`);
        // no agent speaks twice in a row
        const t = agentTurns(o);
        t.forEach((x, i) => i && assert.notEqual(x.speaker.id, t[i - 1].speaker.id, label));
        // no repeated wording from the same agent
        for (const ag of sc.agents) {
          const msgs = t.filter((x) => x.speaker.id === ag.id).map((x) => x.message);
          assert.equal(new Set(msgs).size, msgs.length, `${label}: ${ag.name} never repeats a message`);
        }
        if (s.status === "agreed") {
          const terms = s.outcome.terms;
          const last = t[t.length - 1];
          assert.equal(last.decision, "accept", label);
          assert.deepEqual(terms, o.pending.offer, `${label}: agreed terms are exactly the accepted offer`);
          for (const ag of sc.agents) {
            assert.equal(U.hardViolations(ag, sc, terms, 0).length, 0, `${label}: ${ag.id} limits respected`);
            assert.ok(s.outcome.utilities[ag.id] >= getProfile(o.config.personalities[ag.id]).uReserve - 1e-9, `${label}: ${ag.id} above walk-away level`);
          }
          if (s.outcome.resolutionStage === 0) seen.direct++;
          else if (s.outcome.resolutionStage <= 2) seen.mediated++;
          else seen.finalRound++;
        } else {
          seen.breakdown++;
          assert.ok(s.outcome.reason);
        }
      }
    }
  }
  assert.ok(seen.direct > 0 && seen.mediated > 0 && seen.finalRound > 0, `different outcomes are demonstrated: ${JSON.stringify(seen)}`);
});

test("personality changes behaviour: aggressive sides concede later and less than risk-averse sides", async () => {
  const store = makeStore();
  const first = async (p) => {
    const o = await aiVsAi(store, "vendor", { buyer: p, vendor: "Collaborative" });
    return o.memory.buyer.concessions.slice(0, 4).reduce((s, c) => s + c, 0);
  };
  assert.ok((await first("Aggressive")) < (await first("Risk-Averse")));
});

test("the whole run is deterministic", async () => {
  const strip = (o) => o.turns.map((t) => ({ ...t, timestamp: 0 }));
  const a = await aiVsAi(makeStore(), "budget", { manager: "Aggressive", department: "Collaborative" });
  const b = await aiVsAi(makeStore(), "budget", { manager: "Aggressive", department: "Collaborative" });
  assert.deepEqual(strip(a), strip(b));
});

test("an aggressive stand-off triggers deadlock detection and the resolution ladder, in order", async () => {
  const o = await aiVsAi(makeStore(), "budget", { manager: "Aggressive", department: "Aggressive" });
  const s = o.getState();
  assert.ok(s.resolution.attempts.length >= 1);
  assert.deepEqual(s.resolution.attempts.map((a) => a.stage), [1, 2, 3].slice(0, s.resolution.attempts.length));
  const types = o.turns.map((t) => t.type);
  assert.ok(types.includes("mediator_proposal"));
  assert.ok(types.indexOf("mediator_proposal") < (types.indexOf("stance_request") === -1 ? Infinity : types.indexOf("stance_request")));
});

test("no zone of agreement: the ladder runs and the negotiation is declared a breakdown", async () => {
  const sc = JSON.parse(JSON.stringify(getScenario("vendor")));
  sc.agents[0].preferences.unitPrice = { ideal: 22, reservation: 28, weight: 0.45, hard: true }; // buyer max $28, vendor min $30
  const store = makeStore();
  const { orchestrator: o } = store.create({ scenarioId: "vendor", mode: "ai-vs-ai" }, "t", { scenarioOverride: sc });
  await o.runToCompletion();
  const s = o.getState();
  assert.equal(s.status, "breakdown");
  assert.ok(s.outcome.reason);
  assert.ok(s.resolution.attempts.some((a) => a.result === "no feasible compromise"));
  assert.ok(o.turns.some((t) => t.type === "final_round"));
  assert.ok(o.turns.filter((t) => t.phase === "final" && t.reasoning).length <= 3, "final round is at most three turns");
});

test("with resolution disabled the negotiation ends at the maximum rounds", async () => {
  const o = await aiVsAi(makeStore(), "budget", { manager: "Aggressive", department: "Aggressive" }, { maxRounds: 4, resolution: { enabled: false } });
  const s = o.getState();
  assert.ok(o.agentTurnCount <= 8);
  if (s.status === "breakdown") assert.match(s.outcome.reason, /maximum number of rounds/i);
});

test("configurable max rounds are honoured", async () => {
  const o = await aiVsAi(makeStore(), "vendor", {}, { maxRounds: 3 });
  assert.equal(o.getState().maxRounds, 3);
  const inNegotiation = agentTurns(o).filter((t) => t.phase === "negotiation").length;
  assert.ok(inNegotiation <= 6 + 6, "extension turns come only from resolution");
});

test("the orchestrator is not hard-wired to two agents (three-party round robin)", async () => {
  const sc = threePartyScenario();
  const store = makeStore();
  const { orchestrator: o } = store.create({ scenarioId: "three", mode: "ai-vs-ai" }, "t", { scenarioOverride: sc });
  await o.runToCompletion();
  const t = agentTurns(o);
  t.forEach((x, i) => assert.equal(x.speaker.id, ["a", "b", "c"][i % 3]));
  assert.ok(["agreed", "breakdown"].includes(o.status));
  if (o.status === "agreed") {
    const required = ["a", "b", "c"].filter((id) => id !== o.pending.proposerId);
    assert.ok(required.every((id) => o.pending.acceptedBy.includes(id)), "every other party accepted");
  }
});

test("serialised sessions: concurrent step calls are queued, not interleaved", async () => {
  const store = makeStore();
  const { orchestrator: o } = store.create({ scenarioId: "vendor", mode: "ai-vs-ai" }, "t");
  await Promise.all([o.exclusive(() => o.stepAI()), o.exclusive(() => o.stepAI()), o.exclusive(() => o.stepAI())]);
  assert.deepEqual(agentTurns(o).map((t) => t.agentTurnIndex), [0, 1, 2]);
});
