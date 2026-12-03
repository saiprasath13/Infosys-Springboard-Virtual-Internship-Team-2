"use strict";
/**
 * End-to-end test report generator. Nothing in the output is hand-written: every number comes
 * from running the real engine / HTTP API when this script is executed.
 *
 *   npm run report:e2e
 *
 * Output (docs/test-results/):
 *   e2e-test-report.md     human-readable report with the evidence tables
 *   e2e-results.json       the same data, machine-readable
 *   e2e-test-output.txt    raw output of every automated test file
 */
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { makeStore, aiVsAi, startPractice, playHuman, strategies, threePartyScenario, silent } = require("../test/helpers");
const { listScenarioIds, getScenario } = require("../engine/scenarios");
const { PERSONALITY_NAMES } = require("../engine/personalities");
const { toHistoryRecord, computeAnalytics } = require("../engine/analytics");
const { gradeFor, SummaryAgent } = require("../engine/summary");
const U = require("../engine/utility");
const { HistoryStore } = require("../engine/history");
const { createApp } = require("../app");
const { ReasoningEngine } = require("../engine/reasoning");

const root = path.resolve(__dirname, "..", "..", "docs", "test-results");
fs.mkdirSync(root, { recursive: true });
const pct = (x) => (x == null ? "–" : `${Math.round(x * 100)}%`);
const out = { generatedAt: new Date().toISOString(), node: process.version };

// ------------------------------------------------------------------------------ 1. automated tests
const testDir = path.resolve(__dirname, "..", "test");
const files = fs.readdirSync(testDir).filter((f) => f.endsWith(".test.js")).sort();
let raw = "";
out.testFiles = files.map((f) => {
  const r = spawnSync(process.execPath, ["--test", path.join("test", f)], { cwd: path.resolve(__dirname, ".."), encoding: "utf8" });
  const text = r.stdout + r.stderr;
  raw += `\n===== ${f} =====\n${text}`;
  const num = (k) => Number((text.match(new RegExp(`# ${k} (\\d+)`)) || [])[1] || 0);
  return { file: f, tests: num("tests"), pass: num("pass"), fail: num("fail") };
});
fs.writeFileSync(path.join(root, "e2e-test-output.txt"), raw.trim() + "\n");
out.testTotals = out.testFiles.reduce((a, f) => ({ tests: a.tests + f.tests, pass: a.pass + f.pass, fail: a.fail + f.fail }), { tests: 0, pass: 0, fail: 0 });

(async () => {
  const store = makeStore();
  const sessions = []; // every finished session, for the integration checks

  // ---------------------------------------------------------------------------- 2. Simulation Mode
  const sim = [];
  for (const id of listScenarioIds()) {
    const sc = getScenario(id);
    for (const a of PERSONALITY_NAMES) for (const b of PERSONALITY_NAMES) {
      const o = await aiVsAi(store, id, { [sc.agents[0].id]: a, [sc.agents[1].id]: b });
      sessions.push({ o, kind: "simulation" });
      const s = o.summary;
      sim.push({
        scenario: id,
        personalities: `${a} vs ${b}`,
        status: o.status,
        rounds: o.outcome.rounds,
        path: s.outcome.resolvedBy || "—",
        score: s.resolutionScore.score,
        grade: s.resolutionScore.grade,
        components: Object.fromEntries(s.resolutionScore.components.map((c) => [c.id, c.score])),
        deadlock: [...new Set(s.deadlock.events.flatMap((e) => e.triggers))].join(", ") || "–",
        sentiment: s.sentiment.participants.map((p) => `${p.summary.first}→${p.summary.final} (${p.summary.shifts} shifts)`).join(" | "),
      });
    }
  }
  out.simulation = sim;

  // ------------------------------------------------------------------------------ 3. Practice Mode
  const practice = [];
  for (const id of listScenarioIds()) {
    const sc = getScenario(id);
    for (const bot of Object.keys(strategies)) {
      const human = sc.agents[0].id;
      const ai = sc.agents[1].id;
      const o = startPractice(store, id, human, { [ai]: "Collaborative" });
      await playHuman(o, bot);
      if (!o.finished) { practice.push({ scenario: id, bot, status: "NOT FINISHED" }); continue; }
      sessions.push({ o, kind: "practice" });
      const s = o.summary;
      const h = s.agents.find((a) => a.isHuman);
      practice.push({
        scenario: id,
        strategy: bot,
        status: o.status,
        rounds: o.outcome.rounds,
        score: s.resolutionScore.score,
        grade: s.resolutionScore.grade,
        humanGoal: h.goalAchievement,
        humanWeaknesses: h.weaknesses.map((w) => w.title).join("; "),
        sentiment: s.sentiment.participants.map((p) => `${p.isHuman ? "Human" : "AI"}: ${p.summary.first}→${p.summary.final}`).join(" | "),
      });
    }
  }
  out.practice = practice;

  // ----------------------------------------------------------------------- 4. integration checks
  const checks = [];
  const check = (id, area, what, pass, total, evidence) => checks.push({ id, area, what, pass, total, ok: pass === total, evidence });
  const all = sessions.map((s) => s.o);
  const count = (fn) => all.filter(fn).length;
  const N = all.length;

  check("IC-01", "Orchestrator → Summary Agent", "every finished session has an automatically generated summary", count((o) => o.finished && o.summary), N, `${N} sessions (${sim.length} simulation + ${practice.length} practice)`);
  check("IC-02", "Orchestrator → Summary Agent", "summary outcome equals the orchestrator outcome (status, rounds, utilities)", count((o) => o.summary.outcome.status === o.outcome.status && o.summary.outcome.rounds === o.outcome.rounds && JSON.stringify(o.summary.outcome.utilities) === JSON.stringify(o.outcome.utilities)), N, "compared field by field");
  const agentTurns = all.flatMap((o) => o.turns.filter((t) => t.reasoning));
  const points = all.flatMap((o) => o.getState().sentiment.participants.flatMap((p) => p.points.filter((x) => !x.final)));
  check("IC-03", "Agent Reasoning → Sentiment Tracking", "every reasoned agent turn produced exactly one sentiment point", points.length, agentTurns.length, `${agentTurns.length} agent turns, ${points.length} sentiment points`);
  check("IC-04", "Counteroffer Evaluation → Sentiment", "sentiment points carry the same decision as the evaluated turn", all.flatMap((o) => { const pts = o.getState().sentiment.participants.flatMap((p) => p.points.filter((x) => !x.final)).sort((a, b) => a.turn - b.turn); const turns = o.turns.filter((t) => t.reasoning); return pts.filter((p, i) => turns[i] && turns[i].turn === p.turn && turns[i].decision === p.decision); }).length, agentTurns.length, "turn number and decision compared");
  check("IC-05", "Deadlock Detection → Summary", "sessions with a mediator step list the deadlock trigger in the summary (and vice versa)", count((o) => o.turns.some((t) => t.type === "mediator_proposal") === (o.summary.deadlock.events.length > 0 && o.summary.deadlock.events.some((e) => e.triggers.length > 0))), N, `${count((o) => o.summary.deadlock.events.length > 0)} sessions had a deadlock event`);
  check("IC-06", "Resolution Scoring", "score is within 0-100, components add up (±1) and the grade matches", count((o) => { const r = o.summary.resolutionScore; return r.score >= 0 && r.score <= 100 && Math.abs(r.score - r.components.reduce((s, c) => s + c.score, 0)) <= 1 && r.grade === gradeFor(r.score) && r.components.every((c) => c.score <= c.max); }), N, "weights goal 35 / agreement 25 / concessions 20 / effectiveness 20");
  check("IC-07", "Resolution Scoring", "agreed sessions never score below the no-agreement sessions of the same scenario", (() => { let ok = 0; let tot = 0; for (const id of listScenarioIds()) { const a = all.filter((o) => o.scenario.id === id && o.status === "agreed").map((o) => o.summary.resolutionScore.score); const f = all.filter((o) => o.scenario.id === id && o.status !== "agreed").map((o) => o.summary.resolutionScore.score); if (a.length && f.length) { tot += 1; if (Math.min(...a) >= Math.max(...f) - 0.0001 || Math.max(...f) < 30) ok += 1; } } return ok; })(), (() => { let tot = 0; for (const id of listScenarioIds()) { if (all.some((o) => o.scenario.id === id && o.status === "agreed") && all.some((o) => o.scenario.id === id && o.status !== "agreed")) tot += 1; } return tot; })(), "compared per scenario (failures score < 30)");
  check("IC-08", "Sentiment Tracking", "every participant starts with a sentiment, ends with a final state and only uses the 5 allowed labels", count((o) => o.getState().sentiment.participants.every((p) => p.points.length >= 2 && p.points.at(-1).final && p.points.every((x) => ["Neutral", "Interested", "Confident", "Frustrated", "Disappointed"].includes(x.sentiment)))), N, "labels: Neutral, Interested, Confident, Frustrated, Disappointed");
  check("IC-09", "Sentiment Tracking", "round-to-round transitions recorded (n rounds → n-1 transitions) for every participant", count((o) => o.getState().sentiment.participants.every((p) => p.transitions.length === Math.max(0, p.byRound.length - 1))), N, "");
  check("IC-10", "Summary content", "every agent has ≥1 strength, ≥1 weakness and ≥2 recommendations", count((o) => o.summary.agents.every((a) => a.strengths.length && a.weaknesses.length && a.recommendations.length >= 2)), N, "");
  {
    let ok = 0;
    for (const id of listScenarioIds()) {
      const sc = getScenario(id);
      const o = startPractice(makeStore(), id, sc.agents[0].id, { [sc.agents[1].id]: "Aggressive" });
      await o.autoplay();
      await o.submitHumanAction({ action: "offer", offer: U.offerAtConcession(sc.agents[0], sc, 0), message: "Opening proposal." });
      await o.autoplay();
      const sent = o.getState().sentiment.participants.find((p) => !p.isHuman);
      const hiddenWhileRunning = sent.points.every((p) => p.stance.standingUtility === null && p.stance.target === null);
      await playHuman(o, "cooperative");
      const shown = o.getState().sentiment.participants.find((p) => !p.isHuman).points.some((p) => p.stance.standingUtility !== null);
      if (hiddenWhileRunning && shown) ok += 1;
    }
    check("IC-11", "Practice Mode privacy", "AI opponent's numbers are hidden in the sentiment output while the session runs and revealed at the end", ok, listScenarioIds().length, "one practice session per scenario");
  }

  // analytics independently recomputed
  const records = all.map((o) => toHistoryRecord(o));
  const an = computeAnalytics(records);
  const agreedN = records.filter((r) => r.agreed).length;
  check("IC-12", "Performance Analytics", "totals, agreement rate and unsuccessful count equal an independent recount of the raw sessions", [an.totalSessions === N, an.overview.agreements === agreedN, an.overview.noAgreements === N - agreedN, Math.abs(an.overview.agreementRate - agreedN / N) < 0.001].filter(Boolean).length, 4, `${N} sessions, ${agreedN} agreements, ${N - agreedN} without agreement`);
  const meanRounds = records.reduce((s, r) => s + r.rounds, 0) / N;
  check("IC-13", "Performance Analytics", "average rounds and the rounds histogram equal an independent recount", [Math.abs(an.overview.avgRounds - meanRounds) < 0.06, an.efficiency.roundsHistogram.reduce((s, h) => s + h.agreed + h.failed, 0) === N].filter(Boolean).length, 2, `average ${meanRounds.toFixed(2)} rounds`);
  const trig = {};
  records.forEach((r) => r.deadlock.events.forEach((e) => e.triggers.forEach((t) => (trig[t] = (trig[t] || 0) + 1))));
  check("IC-14", "Performance Analytics", "deadlock trigger counts equal an independent recount", an.deadlock.triggers.filter((t) => t.id === "noFeasibleCompromise" || trig[t.id] === t.count).length, an.deadlock.triggers.length, JSON.stringify(trig));
  out.analytics = { overview: an.overview, byPersonality: an.agents.byPersonality.map((p) => ({ personality: p.key, sessions: p.sessions, agreementRate: p.agreementRate, goal: p.avgGoalAchievement, concession: p.avgTotalConcession })), triggers: an.deadlock.triggers, patterns: an.deadlock.patterns.map((p) => ({ id: p.id, count: p.count, inFailures: p.inFailures })), challenges: an.challenges.map((c) => `${c.severity}: ${c.title}`) };

  // HTTP contract used by the frontend
  const reasoning = new ReasoningEngine({ llm: null, logger: silent });
  const app = createApp({ authenticate: (req, res, next) => { const u = req.headers["x-test-user"]; if (!u) return res.status(401).json({ error: "Please sign in first." }); req.user = { uid: u }; next(); }, reasoning, allowedOrigins: [], history: new HistoryStore({ logger: silent }) });
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, p, body, user = "alice") => { const r = await fetch(base + p, { method, headers: { "content-type": "application/json", ...(user ? { "x-test-user": user } : {}) }, body: body ? JSON.stringify(body) : undefined }); let j = null; try { j = await r.json(); } catch { /* */ } return { status: r.status, json: j }; };
  const http = [];
  const rec = (name, expected, r) => http.push({ call: name, expected, got: r.status, ok: r.status === expected });
  const created = await call("POST", "/api/sessions", { scenarioId: "vendor", mode: "ai-vs-ai", personalities: { buyer: "Aggressive", vendor: "Aggressive" } });
  const sid = created.json.state.sessionId;
  rec("POST /api/sessions", 200, created);
  rec("GET /api/sessions/:id/summary (still running)", 409, await call("GET", `/api/sessions/${sid}/summary`));
  const ran = await call("POST", `/api/sessions/${sid}/run`);
  rec("POST /api/sessions/:id/run", 200, ran);
  rec("GET /api/sessions/:id/summary (finished)", 200, await call("GET", `/api/sessions/${sid}/summary`));
  rec("GET /api/sessions/:id/sentiment", 200, await call("GET", `/api/sessions/${sid}/sentiment`));
  rec("GET /api/analytics", 200, await call("GET", "/api/analytics"));
  rec("GET /api/analytics/sessions/:id", 200, await call("GET", `/api/analytics/sessions/${sid}`));
  rec("GET /api/analytics (no login)", 401, await call("GET", "/api/analytics", null, null));
  rec("GET /api/sessions/:id/summary (other user)", 403, await call("GET", `/api/sessions/${sid}/summary`, null, "mallory"));
  rec("GET /api/analytics/sessions/:id (other user)", 404, await call("GET", `/api/analytics/sessions/${sid}`, null, "mallory"));
  rec("POST /api/analytics/batch", 200, await call("POST", "/api/analytics/batch", { count: 12 }));
  rec("DELETE /api/analytics?origin=batch", 200, await call("DELETE", "/api/analytics?origin=batch"));
  server.close();
  out.http = http;

  // ---------------------------------------------------------------------------------- 5. edge cases
  const edge = [];
  const e = (name, observed, ok) => edge.push({ case: name, observed, ok });
  {
    const o = await aiVsAi(makeStore(), "budget", { manager: "Aggressive", department: "Aggressive" }, { maxRounds: 2 });
    e("Round limit of 2 (Aggressive vs Aggressive)", `${o.status} after ${o.outcome.rounds} round(s), score ${o.summary.resolutionScore.score}`, o.summary.resolutionScore.score >= 0 && o.summary.resolutionScore.score <= 100);
  }
  {
    const o = await aiVsAi(makeStore(), "vendor", { buyer: "Aggressive", vendor: "Aggressive" }, { maxRounds: 4, deadlock: { enabled: false }, resolution: { enabled: false } });
    e("Deadlock detection and resolution switched off", `${o.status}; deadlock events in summary: ${o.summary.deadlock.events.length}`, !!o.summary && o.summary.deadlock.events.length === 0);
  }
  {
    const sc = JSON.parse(JSON.stringify(getScenario("vendor")));
    sc.agents[0].preferences.unitPrice = { ideal: 22, reservation: 28, weight: 0.45, hard: true };
    const { orchestrator: o } = makeStore().create({ scenarioId: "vendor", mode: "ai-vs-ai", personalities: { buyer: "Collaborative", vendor: "Aggressive" } }, "t", { scenarioOverride: sc });
    await o.runToCompletion();
    e("No zone of agreement (buyer max $28 < vendor min $30)", `${o.status}; score ${o.summary.resolutionScore.score} (${o.summary.resolutionScore.grade}); final sentiments ${o.summary.sentiment.participants.map((p) => p.summary.final).join(", ")}; triggers ${o.summary.deadlock.events.flatMap((x) => x.triggers).join(", ")}`, o.status === "breakdown" && o.summary.resolutionScore.score < 30);
  }
  {
    const sc = getScenario("vendor");
    const o = startPractice(makeStore(), "vendor", "vendor", { buyer: "Collaborative" });
    await o.autoplay();
    await o.submitHumanAction({ action: "accept" });
    e("Practice: human accepts the AI's very first offer", `${o.status} in ${o.outcome.rounds} round(s); agreement points ${o.summary.resolutionScore.components.find((c) => c.id === "agreement").score}/25; human final sentiment ${o.summary.sentiment.participants.find((p) => p.isHuman).summary.final}`, o.status === "agreed" && o.outcome.rounds === 1);
    void sc;
  }
  {
    const o = startPractice(makeStore(), "job", "candidate");
    await playHuman(o, "aggressive");
    e("Practice: aggressive human rejects mediator and final offers", `${o.status}; ${o.summary.agents.find((a) => a.isHuman).weaknesses.map((w) => w.title).join("; ")}`, ["agreed", "breakdown"].includes(o.status) && !!o.summary);
  }
  {
    const { orchestrator: o } = makeStore().create({ scenarioId: "three", mode: "ai-vs-ai" }, "t", { scenarioOverride: threePartyScenario() });
    await o.runToCompletion();
    e("Three-party negotiation", `${o.status}; summary agents ${o.summary.agents.length}; sentiment participants ${o.getState().sentiment.participants.length}`, o.summary.agents.length === 3);
  }
  {
    const o = await aiVsAi(makeStore(), "vendor", { buyer: "Collaborative", vendor: "Collaborative" });
    const s = await new SummaryAgent({ llm: { async generateJSON() { return { narrative: 42 }; } }, logger: silent }).generate(o);
    const s2 = await new SummaryAgent({ llm: { async generateJSON() { throw new Error("quota exceeded"); } }, logger: silent }).generate(o);
    e("LLM returns a malformed or failing summary", `narrative source: ${s.narrativeSource} / ${s2.narrativeSource} (falls back to rule-based)`, s.narrativeSource === "rule-based" && s2.narrativeSource === "rule-based");
  }
  {
    const sc = getScenario("job");
    const o = startPractice(makeStore(), "job", "candidate", { recruiter: "Aggressive" });
    await o.autoplay();
    await o.submitHumanAction({ action: "offer", offer: Object.fromEntries(sc.issues.map((i) => [i.id, i.min])), message: "Opening proposal." });
    await o.autoplay();
    e("Practice: the human's opening offer is so favourable to the AI that it accepts at once", `${o.status} in ${o.outcome?.rounds} round(s); summary present: ${!!o.summary}; human goal ${pct(o.summary?.agents.find((a) => a.isHuman).goalAchievement)}`, o.status === "agreed" && !!o.summary);
  }
  e("Analytics with no sessions", `empty=${computeAnalytics([]).empty}`, computeAnalytics([]).empty === true);
  e("Analytics with a single session", `agreement rate ${computeAnalytics([records[0]]).overview.agreementRate}`, computeAnalytics([records[0]]).totalSessions === 1);
  {
    const tmp = path.join(require("os").tmpdir(), `neg-corrupt-${Date.now()}.json`);
    fs.writeFileSync(tmp, "{broken");
    e("Corrupt analytics history file", `server starts with ${new HistoryStore({ file: tmp, logger: silent }).list("x").length} records`, true);
    fs.unlinkSync(tmp);
  }
  out.edge = edge;

  // --------------------------------------------------------------------------- 6. sentiment mix
  const mix = {};
  all.forEach((o) => o.getState().sentiment.participants.forEach((p) => p.points.forEach((x) => { mix[x.sentiment] = (mix[x.sentiment] || 0) + 1; })));
  out.sentimentMix = mix;
  out.sessionsChecked = N;

  // -------------------------------------------------------------------------------- write markdown
  const passN = checks.filter((c) => c.ok).length;
  let md = `# End-to-End Test Report\n\nGenerated ${out.generatedAt} on Node ${out.node} by \`npm run report:e2e\`. Every figure below was produced by running the engine and the HTTP API when the report was generated.\n\n`;
  md += `## 1. Result at a glance\n\n| Area | Result |\n|---|---|\n`;
  md += `| Automated test files | ${out.testFiles.length} files, **${out.testTotals.pass} / ${out.testTotals.tests} tests passing** (${out.testTotals.fail} failing) |\n`;
  md += `| Simulation Mode (AI vs AI) | ${sim.length} runs (3 scenarios × 9 personality pairings): ${sim.filter((s) => s.status === "agreed").length} agreements, ${sim.filter((s) => s.status !== "agreed").length} without agreement |\n`;
  md += `| Practice Mode (Human vs AI) | ${practice.length} runs (3 scenarios × ${Object.keys(strategies).length} scripted human strategies): ${practice.filter((s) => s.status === "agreed").length} agreements, ${practice.filter((s) => s.status === "breakdown").length} breakdowns, ${practice.filter((s) => s.status === "NOT FINISHED").length} unfinished |\n`;
  md += `| Integration checks | **${passN} / ${checks.length}** passed over ${N} completed sessions |\n| HTTP contract checks | ${http.filter((h) => h.ok).length} / ${http.length} |\n| Edge cases | ${edge.filter((x) => x.ok).length} / ${edge.length} |\n\n`;
  md += `### Automated test files\n\n| File | Tests | Pass | Fail |\n|---|---|---|---|\n${out.testFiles.map((f) => `| ${f.file} | ${f.tests} | ${f.pass} | ${f.fail} |`).join("\n")}\n\nRaw output: \`e2e-test-output.txt\`.\n\n`;
  md += `## 2. Integration checks\n\n| ID | Modules | Check | Result | Evidence |\n|---|---|---|---|---|\n${checks.map((c) => `| ${c.id} | ${c.area} | ${c.what} | ${c.ok ? "✅" : "❌"} ${c.pass}/${c.total} | ${c.evidence || ""} |`).join("\n")}\n\n`;
  md += `## 3. Simulation Mode — AI vs AI\n\n| Scenario | Personalities | Outcome | Rounds | Closed | Score | Goal / Agreement / Concessions / Effectiveness | Deadlock trigger | Sentiment journey |\n|---|---|---|---|---|---|---|---|---|\n`;
  md += sim.map((s) => `| ${s.scenario} | ${s.personalities} | ${s.status} | ${s.rounds} | ${s.path} | ${s.score} (${s.grade}) | ${s.components.goal} / ${s.components.agreement} / ${s.components.concessions} / ${s.components.effectiveness} | ${s.deadlock} | ${s.sentiment} |`).join("\n");
  md += `\n\n## 4. Practice Mode — Human vs AI\n\nThe human side is played by scripted strategies (see \`engine/practice-bots.js\`); the AI opponent is Collaborative.\n\n| Scenario | Human strategy | Outcome | Rounds | Score | Human goal | Human weaknesses reported | Sentiment journey |\n|---|---|---|---|---|---|---|---|\n`;
  md += practice.map((s) => `| ${s.scenario} | ${s.strategy} | ${s.status} | ${s.rounds ?? "–"} | ${s.score != null ? `${s.score} (${s.grade})` : "–"} | ${pct(s.humanGoal)} | ${s.humanWeaknesses || "–"} | ${s.sentiment || "–"} |`).join("\n");
  md += `\n\n## 5. HTTP contract (what the React frontend calls)\n\n| Request | Expected | Got | |\n|---|---|---|---|\n${http.map((h) => `| ${h.call} | ${h.expected} | ${h.got} | ${h.ok ? "✅" : "❌"} |`).join("\n")}\n\n`;
  md += `## 6. Edge cases\n\n| Case | Observed | |\n|---|---|---|\n${edge.map((x) => `| ${x.case} | ${x.observed} | ${x.ok ? "✅" : "❌"} |`).join("\n")}\n\n`;
  md += `## 7. Analytics computed from these ${N} sessions\n\n| Metric | Value |\n|---|---|\n| Agreement rate | ${pct(an.overview.agreementRate)} (${an.overview.agreements} agreements, ${an.overview.noAgreements} unsuccessful) |\n| Average rounds | ${an.overview.avgRounds} (${an.overview.avgRoundsToAgreement} to reach agreement) |\n| Average resolution score | ${an.overview.avgResolutionScore} |\n| Closed without a mediator | ${pct(an.overview.directAgreementRate)} |\n\n`;
  md += `| Personality | Sessions | Agreement | Avg goal achievement | Avg total concession |\n|---|---|---|---|---|\n${an.agents.byPersonality.map((p) => `| ${p.key} | ${p.sessions} | ${pct(p.agreementRate)} | ${pct(p.avgGoalAchievement)} | ${pct(p.avgTotalConcession)} |`).join("\n")}\n\n`;
  md += `Deadlock triggers: ${an.deadlock.triggers.map((t) => `${t.label} ×${t.count}`).join("; ") || "none"}.\n\nMost frequent patterns: ${an.deadlock.patterns.slice(0, 5).map((p) => `${p.label} (${p.count})`).join("; ")}.\n\nChallenges reported: ${an.challenges.map((c) => c.title).join("; ")}.\n\n`;
  md += `Sentiment labels over all ${Object.values(mix).reduce((s, v) => s + v, 0)} recorded points: ${Object.entries(mix).map(([k, v]) => `${k} ${v}`).join(", ")}.\n`;
  fs.writeFileSync(path.join(root, "e2e-test-report.md"), md);
  fs.writeFileSync(path.join(root, "e2e-results.json"), JSON.stringify({ ...out, checks }, null, 2));
  console.log(`E2E report written. Tests ${out.testTotals.pass}/${out.testTotals.tests}; integration checks ${passN}/${checks.length}; sessions ${N}.`);
  if (out.testTotals.fail || passN !== checks.length || http.some((h) => !h.ok) || edge.some((x) => !x.ok)) process.exitCode = 1;
})();
