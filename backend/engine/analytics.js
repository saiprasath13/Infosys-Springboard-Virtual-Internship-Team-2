"use strict";
/**
 * Performance Analytics Backend.
 *
 *  toHistoryRecord(orchestrator, { origin })  compact, serialisable record of one finished session
 *  computeAnalytics(records, filters)         metrics across many sessions, ready for the dashboard
 *
 * Metrics: agreement rate, unsuccessful negotiations, agent goal achievement, concession
 * patterns by round, negotiation efficiency (rounds to outcome), deadlock triggers, recurring
 * failure patterns and ranked improvement areas.
 */
const sum = (xs) => xs.reduce((s, x) => s + x, 0);
const avg = (xs) => (xs.length ? sum(xs) / xs.length : null);
const r3 = (x) => (x == null ? null : Math.round(x * 1000) / 1000);
const r1 = (x) => (x == null ? null : Math.round(x * 10) / 10);

const TRIGGER_LABELS = {
  noChange: "No meaningful change in offers",
  repeatedReject: "Similar proposals rejected repeatedly",
  samePositions: "Agents returning to earlier positions",
  maxRounds: "Maximum rounds reached",
  noFeasibleCompromise: "No feasible mediator compromise",
};

const PATTERNS = {
  "stalled-positions": { label: "Stalled positions", advice: "Change at least one term whenever an offer is rejected." },
  "repeated-rejections": { label: "Repeated rejections", advice: "Attach a counteroffer to every rejection." },
  "position-flip-flopping": { label: "Flip-flopping between positions", advice: "Commit to a concession path instead of returning to earlier offers." },
  "round-limit-reached": { label: "Round limit reached", advice: "Start conceding earlier so the deal closes before the round limit." },
  "no-zone-of-agreement": { label: "No feasible compromise", advice: "Check whether walk-away limits overlap; relax a non-critical limit." },
  "all-aggressive": { label: "Aggressive vs Aggressive", advice: "Pair an Aggressive agent with a Collaborative or Risk-Averse one." },
  "late-concessions": { label: "Concessions only late in the session", advice: "Make small concessions from the second round on." },
  "one-sided-concessions": { label: "One-sided concessions", advice: "Tie each concession to a concession from the other side." },
  "unreasonable-offers": { label: "Offers outside the other side's limits", advice: "Stay inside limits the other side has revealed through rejections." },
  "mediator-needed": { label: "Mediator needed to close", advice: "Try to move to the midpoint once both offers are within reach." },
};

const PATH_NAMES = ["Direct agreement", "Mediator compromise", "Stance revision", "Final round", "No agreement"];

function failurePatterns(o, summary) {
  const tags = new Set();
  const triggers = new Set(o.deadlockEvents.flatMap((e) => e.triggers));
  if (triggers.has("noChange")) tags.add("stalled-positions");
  if (triggers.has("repeatedReject")) tags.add("repeated-rejections");
  if (triggers.has("samePositions")) tags.add("position-flip-flopping");
  if (triggers.has("maxRounds") || /maximum number of rounds|Safety limit/i.test(o.outcome.reason || "")) tags.add("round-limit-reached");
  if (o.deadlockEvents.some((e) => e.noFeasibleCompromise)) tags.add("no-zone-of-agreement");
  const personalities = o.agents.filter((a) => !o.isHuman(a.id)).map((a) => o.config.personalities[a.id]);
  if (personalities.length >= 2 && personalities.every((p) => p === "Aggressive")) tags.add("all-aggressive");
  if (summary.agents.every((a) => a.totalConcession >= 0.05 && a.earlyConcessionShare <= 0.2)) tags.add("late-concessions");
  if (summary.resolutionScore.balance < 0.4 && Math.max(...summary.agents.map((a) => a.totalConcession)) > 0.15) tags.add("one-sided-concessions");
  if (summary.agents.some((a) => a.unreasonableOffers >= 2)) tags.add("unreasonable-offers");
  if (o.outcome.status === "agreed" && (o.outcome.resolutionStage || 0) >= 1) tags.add("mediator-needed");
  return [...tags];
}

function toHistoryRecord(o, { origin = "played" } = {}) {
  const summary = o.summary;
  const agreed = o.outcome.status === "agreed";
  const comps = Object.fromEntries(summary.resolutionScore.components.map((c) => [c.id, c.score]));
  return {
    id: o.id,
    finishedAt: o.now().toISOString(),
    origin,
    scenarioId: o.scenario.id,
    scenarioTitle: o.scenario.title,
    mode: o.mode,
    agents: summary.agents.map((a) => ({ id: a.agentId, name: a.name, role: a.role, personality: a.personality, isHuman: a.isHuman })),
    pair: summary.agents.map((a) => (a.isHuman ? "Human" : a.personality)).join(" vs "),
    status: o.outcome.status,
    agreed,
    rounds: o.outcome.rounds,
    maxRounds: o.maxRounds,
    turns: o.outcome.turns,
    resolutionStage: o.outcome.resolutionStage || 0,
    path: agreed ? PATH_NAMES[Math.min(o.outcome.resolutionStage || 0, 3)] : PATH_NAMES[4],
    utilities: o.outcome.utilities || null,
    jointUtility: o.outcome.jointUtility ?? null,
    balance: o.outcome.balance ?? null,
    score: summary.resolutionScore.score,
    grade: summary.resolutionScore.grade,
    components: comps,
    concessionBalance: summary.resolutionScore.balance,
    perAgent: summary.agents.map((a) => ({
      agentId: a.agentId,
      name: a.name,
      role: a.role,
      personality: a.personality,
      isHuman: a.isHuman,
      goalAchievement: a.goalAchievement,
      openingUtility: a.openingUtility,
      totalConcession: a.totalConcession,
      concessionCount: a.concessionCount,
      avgConcession: a.avgConcession,
      earlyConcessionShare: a.earlyConcessionShare,
      concessionByRound: a.concessionByRound,
      reciprocity: a.reciprocity,
      offersMade: a.offersMade,
      rejections: a.rejections,
      unreasonableOffers: a.unreasonableOffers,
      repeatedOffers: a.repeatedOffers,
      sentiment: a.sentiment,
    })),
    deadlock: {
      events: o.deadlockEvents.map((e) => ({ round: e.round, triggers: e.triggers, noFeasibleCompromise: !!e.noFeasibleCompromise })),
      attempts: o.resolution.attempts.map((a) => ({ name: a.name, result: a.result })),
    },
    patterns: failurePatterns(o, summary),
    headline: summary.headline,
  };
}

// ---------------------------------------------------------------------------------------------
function group(list, keyFn) {
  const map = new Map();
  for (const item of list) {
    const k = keyFn(item);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(item);
  }
  return map;
}

function filterRecords(records, { scenarioId, mode, origin, limit } = {}) {
  let out = records.slice().sort((a, b) => String(a.finishedAt).localeCompare(String(b.finishedAt)));
  if (scenarioId) out = out.filter((r) => r.scenarioId === scenarioId);
  if (mode) out = out.filter((r) => r.mode === mode);
  if (origin) out = out.filter((r) => r.origin === origin);
  if (limit && out.length > limit) out = out.slice(-limit);
  return out;
}

function computeAnalytics(allRecords, filters = {}) {
  const records = filterRecords(allRecords, filters);
  const n = records.length;
  const empty = { filters, generatedAt: new Date().toISOString(), totalSessions: 0, empty: true };
  if (!n) return empty;

  const agreed = records.filter((r) => r.agreed);
  const failed = records.filter((r) => !r.agreed);

  // ---- overview ---------------------------------------------------------------------------
  const overview = {
    totalSessions: n,
    agreements: agreed.length,
    noAgreements: failed.length,
    agreementRate: r3(agreed.length / n),
    avgRounds: r1(avg(records.map((r) => r.rounds))),
    avgRoundsToAgreement: r1(avg(agreed.map((r) => r.rounds))),
    avgResolutionScore: r1(avg(records.map((r) => r.score))),
    avgJointUtility: r3(avg(agreed.map((r) => r.jointUtility))),
    directAgreementRate: r3(records.filter((r) => r.agreed && r.resolutionStage === 0).length / n),
    mediatedRate: r3(agreed.filter((r) => r.resolutionStage >= 1).length / n),
    sessionsWithDeadlock: records.filter((r) => r.deadlock.events.length > 0).length,
  };

  // ---- breakdowns ---------------------------------------------------------------------------
  const rate = (list) => r3(list.filter((r) => r.agreed).length / list.length);
  const breakdown = (keyFn, labelFn = (k) => k) =>
    [...group(records, keyFn).entries()].map(([key, list]) => ({
      key,
      label: labelFn(key, list),
      sessions: list.length,
      agreementRate: rate(list),
      avgRounds: r1(avg(list.map((r) => r.rounds))),
      avgScore: r1(avg(list.map((r) => r.score))),
    }));
  const byScenario = breakdown((r) => r.scenarioId, (k, l) => l[0].scenarioTitle);
  const byMode = breakdown((r) => r.mode, (k) => (k === "practice" ? "Practice (Human vs AI)" : "Simulation (AI vs AI)"));
  const byPairing = breakdown((r) => r.pair).sort((a, b) => b.sessions - a.sessions);
  const byResolutionPath = PATH_NAMES.map((p) => {
    const list = records.filter((r) => r.path === p);
    return { path: p, count: list.length, share: r3(list.length / n), avgRounds: r1(avg(list.map((r) => r.rounds))) };
  });

  // ---- agent performance ----------------------------------------------------------------------
  const agentRows = records.flatMap((r) => r.perAgent.map((a) => ({ ...a, agreed: r.agreed, scenarioId: r.scenarioId, rounds: r.rounds })));
  const agentSummary = (list) => ({
    sessions: list.length,
    agreementRate: r3(list.filter((a) => a.agreed).length / list.length),
    avgGoalAchievement: r3(avg(list.map((a) => a.goalAchievement))),
    avgGoalWhenAgreed: r3(avg(list.filter((a) => a.agreed).map((a) => a.goalAchievement))),
    avgOpening: r3(avg(list.filter((a) => a.openingUtility != null).map((a) => a.openingUtility))),
    avgTotalConcession: r3(avg(list.map((a) => a.totalConcession))),
    avgConcessionStep: r3(avg(list.filter((a) => a.concessionCount > 0).map((a) => a.avgConcession))),
    avgRejections: r1(avg(list.map((a) => a.rejections))),
    avgReciprocity: r3(avg(list.filter((a) => a.reciprocity != null).map((a) => a.reciprocity))),
    positiveFinishRate: r3(list.filter((a) => ["Confident", "Interested"].includes(a.sentiment?.final)).length / list.length),
  });
  // A human player has no AI personality profile, so people are reported under "Human" (see byController).
  const byPersonality = [...group(agentRows.filter((a) => !a.isHuman), (a) => a.personality).entries()].map(([k, list]) => ({ key: k, ...agentSummary(list) }));
  const byRole = [...group(agentRows, (a) => `${a.scenarioId}:${a.role}`).entries()].map(([k, list]) => ({ key: k, label: list[0].role, scenarioId: list[0].scenarioId, ...agentSummary(list) }));
  const byController = [...group(agentRows, (a) => (a.isHuman ? "Human" : "AI")).entries()].map(([k, list]) => ({ key: k, ...agentSummary(list) }));

  // ---- concession patterns by round ---------------------------------------------------------------
  const maxRound = Math.max(...records.map((r) => r.rounds));
  const roundsAxis = Array.from({ length: maxRound }, (_, i) => i + 1);
  const concessionSeries = {};
  for (const [personality, list] of group(agentRows, (a) => (a.isHuman ? "Human" : a.personality))) {
    concessionSeries[personality] = roundsAxis.map((round) => {
      const vals = list.filter((a) => a.rounds >= round).map((a) => a.concessionByRound?.[round] || 0);
      return r3(avg(vals) ?? 0);
    });
  }
  const concessionPatterns = {
    rounds: roundsAxis,
    byPersonality: concessionSeries,
    avgTotal: r3(avg(agentRows.map((a) => a.totalConcession))),
    avgEarlyShare: r3(avg(agentRows.filter((a) => a.totalConcession > 0).map((a) => a.earlyConcessionShare))),
    agreedVsFailed: {
      agreed: r3(avg(agentRows.filter((a) => a.agreed).map((a) => a.totalConcession))),
      failed: r3(avg(agentRows.filter((a) => !a.agreed).map((a) => a.totalConcession))),
    },
  };

  // ---- efficiency ------------------------------------------------------------------------------
  const histogram = roundsAxis.map((round) => ({ rounds: round, agreed: agreed.filter((r) => r.rounds === round).length, failed: failed.filter((r) => r.rounds === round).length }));
  const efficiency = {
    avgRounds: overview.avgRounds,
    avgRoundsToAgreement: overview.avgRoundsToAgreement,
    avgRoundsUsedShare: r3(avg(records.map((r) => r.rounds / r.maxRounds))),
    avgEffectivenessScore: r1(avg(records.map((r) => (r.components.effectiveness / 20) * 100))),
    roundsHistogram: histogram,
    byScenario: byScenario.map((s) => ({ key: s.key, label: s.label, avgRounds: s.avgRounds })),
    trend: records.slice(-30).map((r, i) => ({ index: i + 1, id: r.id, rounds: r.rounds, score: r.score, agreed: r.agreed, label: r.scenarioTitle })),
  };

  // ---- deadlock triggers and failure patterns ----------------------------------------------------
  const triggerCounts = {};
  for (const r of records) for (const e of r.deadlock.events) {
    for (const t of e.triggers) triggerCounts[t] = (triggerCounts[t] || 0) + 1;
    if (e.noFeasibleCompromise) triggerCounts.noFeasibleCompromise = (triggerCounts.noFeasibleCompromise || 0) + 1;
  }
  const totalEvents = sum(Object.values(triggerCounts));
  const triggers = Object.entries(triggerCounts)
    .map(([id, count]) => ({ id, label: TRIGGER_LABELS[id] || id, count, share: r3(count / Math.max(1, totalEvents)) }))
    .sort((a, b) => b.count - a.count);
  const patternCounts = {};
  for (const r of records) for (const p of r.patterns) patternCounts[p] = (patternCounts[p] || 0) + 1;
  const patterns = Object.entries(patternCounts)
    .map(([id, count]) => ({ id, label: PATTERNS[id]?.label || id, advice: PATTERNS[id]?.advice || "", count, share: r3(count / n), inFailures: failed.filter((r) => r.patterns.includes(id)).length }))
    .sort((a, b) => b.count - a.count);
  const attempts = records.flatMap((r) => r.deadlock.attempts);
  const resolution = {
    attempts: attempts.length,
    progressResumed: attempts.filter((a) => /progress resumed/.test(a.result)).length,
    agreementReached: attempts.filter((a) => /agreement reached/.test(a.result)).length,
    failed: attempts.filter((a) => /no agreement|no feasible/.test(a.result)).length,
  };
  const deadlock = { sessionsWithDeadlock: overview.sessionsWithDeadlock, rate: r3(overview.sessionsWithDeadlock / n), triggers, patterns, resolution };

  // ---- challenges and areas for improvement -------------------------------------------------------
  const challenges = [];
  const push = (severity, title, detail) => challenges.push({ severity, title, detail });
  if (failed.length) push(failed.length / n >= 0.3 ? "high" : "medium", `${failed.length} of ${n} negotiations ended without agreement`, `Agreement rate is ${Math.round(overview.agreementRate * 100)}%.`);
  const worstPair = byPairing.filter((p) => p.sessions >= 2).sort((a, b) => a.agreementRate - b.agreementRate || b.avgRounds - a.avgRounds)[0];
  if (worstPair && (worstPair.agreementRate < 1 || worstPair.avgRounds >= 8)) push("medium", `Hardest pairing: ${worstPair.key}`, `${Math.round(worstPair.agreementRate * 100)}% agreement over ${worstPair.sessions} sessions, ${worstPair.avgRounds} rounds on average.`);
  if (triggers[0]) push("medium", `Most common deadlock trigger: ${triggers[0].label}`, `${triggers[0].count} occurrence(s), ${Math.round(triggers[0].share * 100)}% of all triggers.`);
  if (patterns[0]) push("medium", `Most frequent pattern: ${patterns[0].label}`, `${patterns[0].count} of ${n} sessions. ${patterns[0].advice}`);
  if (concessionPatterns.avgEarlyShare != null && concessionPatterns.avgEarlyShare < 0.25) push("low", "Concessions arrive late", `Only ${Math.round(concessionPatterns.avgEarlyShare * 100)}% of concessions are made in the first 40% of the session.`);
  if (overview.mediatedRate >= 0.3) push("low", "Many deals need the mediator", `${Math.round(overview.mediatedRate * 100)}% of sessions were closed after a mediator step.`);
  const lowGoal = byPersonality.filter((p) => p.sessions >= 2).sort((a, b) => a.avgGoalAchievement - b.avgGoalAchievement)[0];
  if (lowGoal && lowGoal.avgGoalAchievement < 0.3) push("medium", `${lowGoal.key} agents achieve the least`, `Average goal achievement ${Math.round(lowGoal.avgGoalAchievement * 100)}% across ${lowGoal.sessions} sessions.`);
  const order = { high: 0, medium: 1, low: 2 };
  challenges.sort((a, b) => order[a.severity] - order[b.severity]);

  // ---- session comparison ----------------------------------------------------------------------------
  const sessions = records
    .slice(-25)
    .reverse()
    .map((r) => ({
      id: r.id,
      finishedAt: r.finishedAt,
      origin: r.origin,
      scenarioId: r.scenarioId,
      scenarioTitle: r.scenarioTitle,
      mode: r.mode,
      pair: r.pair,
      agents: r.agents,
      status: r.status,
      path: r.path,
      rounds: r.rounds,
      maxRounds: r.maxRounds,
      score: r.score,
      grade: r.grade,
      components: r.components,
      avgGoal: r3(avg(r.perAgent.map((a) => a.goalAchievement))),
      goals: Object.fromEntries(r.perAgent.map((a) => [a.name, a.goalAchievement])),
      totalConcession: r3(sum(r.perAgent.map((a) => a.totalConcession))),
      patterns: r.patterns,
    }));

  return {
    filters,
    generatedAt: new Date().toISOString(),
    empty: false,
    totalSessions: n,
    overview,
    byScenario,
    byMode,
    byPairing,
    byResolutionPath,
    agents: { byPersonality, byRole, byController },
    concessionPatterns,
    efficiency,
    deadlock,
    challenges,
    sessions,
  };
}

module.exports = { toHistoryRecord, computeAnalytics, failurePatterns, TRIGGER_LABELS, PATTERNS, PATH_NAMES };
