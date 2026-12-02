"use strict";
/**
 * Generates the evidence files for the project documentation by actually running the
 * simulations (nothing in the output is hand-written):
 *   docs/test-results/ai-vs-ai-matrix.md|json
 *   docs/test-results/practice-mode-results.md|json
 *   docs/test-results/unit-test-output.txt
 *   docs/transcripts/*.md
 */
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { makeStore, aiVsAi, startPractice, playHuman } = require("../test/helpers");
const { listScenarioIds, getScenario } = require("../engine/scenarios");
const { PERSONALITY_NAMES } = require("../engine/personalities");
const { toMarkdown } = require("../engine/transcript");

const root = path.resolve(__dirname, "..", "..", "docs");
const results = path.join(root, "test-results");
const transcripts = path.join(root, "transcripts");
fs.mkdirSync(results, { recursive: true });
fs.mkdirSync(transcripts, { recursive: true });
for (const f of fs.readdirSync(transcripts)) fs.unlinkSync(path.join(transcripts, f));

const pct = (x) => `${Math.round(x * 100)}%`;
const stageName = ["direct agreement", "after mediator compromise", "after stance revision", "in final round"];

function summarise(o) {
  const s = o.getState();
  const dec = {};
  o.positions.forEach((p) => (dec[p.decision] = (dec[p.decision] || 0) + 1));
  return {
    status: s.status,
    rounds: s.outcome.rounds,
    resolutionStage: s.outcome.resolutionStage,
    utilities: s.outcome.utilities,
    decisions: dec,
    attempts: s.resolution.attempts.map((a) => `${a.name}: ${a.result}`),
    terms: s.outcome.terms,
  };
}

(async () => {
  // ---------------------------------------------------------------- unit tests
  const run = spawnSync("node", ["--test", "--test-reporter=spec", ...fs.readdirSync(path.join(__dirname, "..", "test")).filter((f) => f.endsWith(".test.js")).map((f) => path.join("test", f))], { cwd: path.join(__dirname, ".."), encoding: "utf8" });
  const output = (run.stdout || "") + (run.stderr || "");
  fs.writeFileSync(path.join(results, "unit-test-output.txt"), output.replace(/\u001b\[[0-9;]*m/g, ""));
  const pass = (output.match(/ℹ pass (\d+)/) || [])[1];
  const fail = (output.match(/ℹ fail (\d+)/) || [])[1];

  // -------------------------------------------------------------- AI vs AI matrix
  const store = makeStore();
  const matrix = [];
  const best = {};
  for (const id of listScenarioIds()) {
    const sc = getScenario(id);
    for (const a of PERSONALITY_NAMES) {
      for (const b of PERSONALITY_NAMES) {
        const o = await aiVsAi(store, id, { [sc.agents[0].id]: a, [sc.agents[1].id]: b });
        const sum = summarise(o);
        matrix.push({ scenario: id, agents: [sc.agents[0].name, sc.agents[1].name], personalities: [a, b], ...sum });
        const key = sum.status === "agreed" ? ["direct", "mediated", "mediated", "final"][sum.resolutionStage] : "breakdown";
        if (!best[key]) best[key] = { o, id, a, b };
      }
    }
  }
  let md = "# AI vs AI test matrix\n\nEvery scenario was run with every combination of personalities (3 scenarios × 9 pairings = 27 runs) using the rule-based reasoning engine.\n\n";
  md += "| Scenario | Agent 1 (personality) | Agent 2 (personality) | Outcome | Rounds | How it ended | Satisfaction 1 / 2 | Rejects | Counters |\n|---|---|---|---|---|---|---|---|---|\n";
  for (const r of matrix) {
    const u = r.utilities ? `${pct(Object.values(r.utilities)[0])} / ${pct(Object.values(r.utilities)[1])}` : "–";
    md += `| ${r.scenario} | ${r.agents[0]} (${r.personalities[0]}) | ${r.agents[1]} (${r.personalities[1]}) | ${r.status} | ${r.rounds} | ${stageName[r.resolutionStage]} | ${u} | ${r.decisions.reject || 0} | ${r.decisions.counter || 0} |\n`;
  }
  const agreed = matrix.filter((m) => m.status === "agreed").length;
  md += `\n**${agreed} of ${matrix.length} runs ended in a valid agreement.** Satisfaction = share of an agent's ideal outcome reached (0% = walk-away limits, 100% = ideal).\n`;
  fs.writeFileSync(path.join(results, "ai-vs-ai-matrix.md"), md);
  fs.writeFileSync(path.join(results, "ai-vs-ai-matrix.json"), JSON.stringify(matrix, null, 2));

  // ------------------------------------------------ no zone of agreement (breakdown)
  const impossible = JSON.parse(JSON.stringify(getScenario("vendor")));
  impossible.agents[0].preferences.unitPrice = { ideal: 22, reservation: 28, weight: 0.45, hard: true };
  const { orchestrator: bd } = store.create({ scenarioId: "vendor", mode: "ai-vs-ai", personalities: { buyer: "Collaborative", vendor: "Aggressive" } }, "report", { scenarioOverride: impossible });
  await bd.runToCompletion();
  best.breakdown = { o: bd, id: "vendor (modified: buyer's maximum price $28 < vendor's minimum $30)", a: "Collaborative", b: "Aggressive" };

  // ----------------------------------------------------------------- transcripts
  const files = [
    ["01-direct-agreement", "direct"],
    ["02-agreement-after-mediation", "mediated"],
    ["03-agreement-in-final-round", "final"],
    ["04-breakdown-no-zone-of-agreement", "breakdown"],
  ];
  const index = [];
  for (const [file, key] of files) {
    const hit = best[key];
    if (!hit) continue;
    fs.writeFileSync(path.join(transcripts, `${file}.md`), toMarkdown(hit.o.getState()));
    index.push(`- **${file}.md** — ${hit.id}, ${hit.a} vs ${hit.b}: ${hit.o.getState().outcome.summary.slice(0, 140)}`);
  }

  // ------------------------------------------------------------- practice mode
  const strategyDesc = {
    cooperative: "Meets the AI half-way after each response and accepts a fair offer",
    aggressive: "Barely moves, says 'take it or leave it', rejects mediator and final offers",
    unreasonable: "Asks for the extreme value on every term every time",
    changing: "Holds firm for two rounds, then suddenly softens and cooperates",
    oscillating: "Flips between two offers (back-and-forth)",
  };
  const practice = [];
  for (const id of listScenarioIds()) {
    const sc = getScenario(id);
    for (const strategy of Object.keys(strategyDesc)) {
      const role = sc.agents[strategy === "cooperative" || strategy === "changing" ? 0 : 1].id;
      const o = startPractice(makeStore(), id, role);
      await playHuman(o, strategy);
      const s = o.getState();
      const aiId = sc.agents.find((a) => a.id !== role).id;
      const ai = o.turns.filter((t) => t.reasoning && t.speaker.id === aiId);
      const dec = {};
      ai.forEach((t) => (dec[t.decision] = (dec[t.decision] || 0) + 1));
      practice.push({
        scenario: id,
        strategy,
        humanRole: role,
        status: s.status,
        rounds: s.outcome.rounds,
        aiDecisions: dec,
        resolution: s.resolution.attempts.map((a) => `${a.name}: ${a.result}`),
        humanSatisfaction: s.outcome.utilities ? s.outcome.utilities[role] : null,
        aiSatisfaction: s.outcome.utilities ? s.outcome.utilities[aiId] : null,
      });
      if (id === "vendor") fs.writeFileSync(path.join(transcripts, `practice-vendor-${strategy}.md`), toMarkdown(s));
    }
  }
  let pm = "# Practice Mode test results (Human vs AI)\n\nA scripted 'human' plays each strategy against the AI in every scenario.\n\n";
  pm += "| Scenario | Human strategy | Human plays | Result | Rounds | AI decisions | Resolution steps used |\n|---|---|---|---|---|---|---|\n";
  for (const r of practice) {
    pm += `| ${r.scenario} | ${r.strategy} | ${r.humanRole} | ${r.status} | ${r.rounds} | ${Object.entries(r.aiDecisions).map(([k, v]) => `${k} ×${v}`).join(", ")} | ${r.resolution.join("; ") || "none"} |\n`;
  }
  pm += "\n## Strategies\n\n" + Object.entries(strategyDesc).map(([k, v]) => `- **${k}** — ${v}`).join("\n") + "\n";
  fs.writeFileSync(path.join(results, "practice-mode-results.md"), pm);
  fs.writeFileSync(path.join(results, "practice-mode-results.json"), JSON.stringify(practice, null, 2));

  fs.writeFileSync(path.join(transcripts, "README.md"), `# Sample transcripts\n\nGenerated by \`npm run report\` from real simulation runs.\n\n${index.join("\n")}\n- **practice-vendor-*.md** — Practice Mode (Human vs AI) runs with five human behaviours.\n`);
  console.log(`Unit tests: ${pass} passed, ${fail} failed. Matrix: ${agreed}/${matrix.length} agreed. Practice runs: ${practice.length}.`);
  console.log("Transcript categories:", Object.keys(best).join(", "));
})();
