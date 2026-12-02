"use strict";
/**
 * Orchestrator Agent (Task 2) with Practice-Mode support and deadlock handling (Task 4).
 *
 * Responsibilities
 *  - manage the turn order and make sure agents act in sequence
 *  - pass the relevant negotiation history and state to the active agent
 *  - maintain the negotiation state (pending offer, standing offers, phase, outcome)
 *  - count rounds (a round = every agent has acted once)
 *  - keep going until a final outcome (agreement or breakdown) is reached
 *  - detect deadlocks and run the resolution ladder:
 *       1. mediator compromise  2. request stance revision  3. final round  4. breakdown
 */
const U = require("./utility");
const E = require("./evaluator");
const { getProfile } = require("./personalities");
const { detectDeadlock, proposeCompromise } = require("./deadlock");
const { joinList, termsClauses } = require("./templates");
const { SentimentTracker } = require("./sentiment");
const { SummaryAgent } = require("./summary");

const MEDIATOR = { id: "mediator", name: "Mediator", role: "Neutral facilitator", personality: null };

function newMemory() {
  return {
    aspiration: null,
    standingOffer: null,
    stanceShift: 0,
    lastIncomingUtility: {},
    lastIncomingOffer: null,
    concessions: [],
    usedPhrases: new Set(),
    usedMessages: new Set(),
    finalOfferMade: false,
    violationStreak: 0,
    stanceNote: false,
    feedbackIssues: null,
    aspirationTrail: [],
  };
}

class Orchestrator {
  constructor({ id, scenario, configuration, reasoning, now = () => new Date(), summaryAgent = null, onFinish = null }) {
    this.id = id;
    this.scenario = scenario;
    this.config = configuration;
    this.settings = configuration.settings;
    this.mode = configuration.mode;
    this.humanAgentId = configuration.humanAgentId;
    this.reasoning = reasoning;
    this.now = now;

    this.agents = scenario.agents;
    this.profiles = Object.fromEntries(this.agents.map((a) => [a.id, getProfile(configuration.personalities[a.id])]));
    this.memory = Object.fromEntries(this.agents.map((a) => [a.id, newMemory()]));
    this.offerHistory = Object.fromEntries(this.agents.map((a) => [a.id, []]));

    this.N = this.agents.length;
    this.maxRounds = this.settings.maxRounds;
    this.maxTurns = this.maxRounds * this.N;
    this.hardCap = this.maxTurns * 3 + 12;

    this.turns = [];
    this.positions = [];
    this.series = [];
    this.agentTurnCount = 0;
    this.nextIndex = 0;
    this.pending = null;
    this.phase = "negotiation";
    this.status = "ready"; // ready | running | agreed | breakdown
    this.outcome = null;
    this.deadlock = { status: "none", stallScore: 0, reasons: [], conditions: [] };
    this.resolution = { stage: 0, active: false, baselineTurn: 0, deadlineTurn: null, attempts: [] };
    this.lock = Promise.resolve();

    // Sentiment tracking, post-interaction summary and analytics hooks.
    this.sentiment = new SentimentTracker(
      this.agents.map((a) => ({ id: a.id, name: a.name, role: a.role, personality: configuration.personalities[a.id] })),
      { humanAgentId: this.humanAgentId }
    );
    this.deadlockEvents = [];
    this.summary = null;
    this.summaryAgent = summaryAgent || new SummaryAgent({ llm: reasoning?.llm || null, logger: reasoning?.logger || console });
    this.onFinish = onFinish;
  }

  // ------------------------------------------------------------------ helpers
  get currentAgent() {
    return this.agents[this.nextIndex % this.N];
  }
  agentById(id) {
    return this.agents.find((a) => a.id === id);
  }
  isHuman(agentId) {
    return this.mode === "practice" && agentId === this.humanAgentId;
  }
  get finished() {
    return this.status === "agreed" || this.status === "breakdown";
  }
  get round() {
    return Math.min(Math.floor(this.agentTurnCount / this.N) + 1, this.maxRounds + 99);
  }
  get awaiting() {
    if (this.finished) return null;
    return this.isHuman(this.currentAgent.id) ? "human" : "ai";
  }
  speakerOf(agent) {
    return { id: agent.id, name: agent.name, role: agent.role, personality: this.config.personalities[agent.id] };
  }

  /** Serialise async work per session. */
  exclusive(fn) {
    const run = this.lock.then(fn, fn);
    this.lock = run.catch(() => {});
    return run;
  }

  // ---------------------------------------------------------------- context
  buildContext(agent) {
    const memory = this.memory[agent.id];
    const incoming = this.pending && this.pending.proposerId !== agent.id && !this.pending.acceptedBy.includes(agent.id)
      ? {
          offer: this.pending.offer,
          proposerId: this.pending.proposerId,
          proposerName: this.pending.proposerId === "mediator" ? "the Mediator" : this.agentById(this.pending.proposerId).name,
          kind: this.pending.kind,
        }
      : null;
    const others = this.agents.filter((a) => a.id !== agent.id);
    const counterpart = (incoming && incoming.proposerId !== "mediator" && this.agentById(incoming.proposerId)) || others[0];
    const history = this.turns.filter((t) => t.message);
    const proposerHist = incoming && this.offerHistory[incoming.proposerId];
    const proposerPrevious = proposerHist && proposerHist.length >= 2 ? proposerHist[proposerHist.length - 2] : null;
    const note = this.resolution.active
      ? ["", "A mediator compromise is on the table.", "The mediator asked both sides to revise their stance.", "This is the final round: best-and-final offers only."][this.resolution.stage] || ""
      : "";
    return {
      scenario: this.scenario,
      agent,
      profile: this.profiles[agent.id],
      memory,
      incoming,
      counterpart,
      agentTurnIndex: this.agentTurnCount,
      maxTurns: this.maxTurns,
      phase: this.phase,
      mediated: !!incoming && incoming.kind === "mediator",
      finalOfferMade: memory.finalOfferMade,
      history,
      proposerPrevious,
      turnIndex: this.turns.length + 1,
      preferences: this.settings.preferences,
      stanceRevision: memory.stanceNote,
      directiveNote: note,
      humanSignals: this.humanSignals(agent),
      stateSummary: {
        round: this.round,
        maxRounds: this.maxRounds,
        phase: this.phase,
        deadlockStatus: this.deadlock.status,
      },
    };
  }

  humanSignals(agent) {
    const m = this.memory[agent.id];
    return { unreasonableStreak: m.violationStreak, threshold: this.mode === "practice" ? 2 : 4 };
  }

  // ------------------------------------------------------------- turn playing
  /** Play the turn of the current AI agent. */
  async stepAI() {
    if (this.finished) throw new Error("The negotiation has already finished.");
    const agent = this.currentAgent;
    if (this.isHuman(agent.id)) throw new Error("It is the human participant's turn.");
    this.status = "running";

    const ctx = this.buildContext(agent);
    const plan = E.planTurn(ctx);
    plan.explanation = E.explainPlan(ctx, plan);
    const response = await this.reasoning.respond(ctx, plan);
    const offer = plan.decision === "accept" ? null : response.offer || plan.offer;

    // track unreasonable incoming proposals for tone
    if (ctx.incoming) {
      const bad = plan.facts.violations.length > 0 || (plan.facts.incomingUtility ?? 1) < 0.1;
      ctx.memory.violationStreak = bad ? ctx.memory.violationStreak + 1 : 0;
    }
    const standingBefore = ctx.memory.standingOffer;
    const concession = {
      ...(plan.concession || { timeBased: 0, reciprocal: 0 }),
      amount: offer && standingBefore ? Math.max(0, U.utility(agent, standingBefore) - U.utility(agent, offer)) : 0,
    };

    const turn = this.commitTurn({
      agent,
      decision: plan.decision,
      offer,
      message: response.message,
      incoming: ctx.incoming,
      reasoning: {
        explanation: plan.explanation,
        source: response.source,
        fallbackReason: response.fallbackReason,
        rationale: response.rationale,
        reasons: plan.reasons,
        metrics: {
          incomingUtility: plan.facts.incomingUtility,
          targetUtility: plan.targetUtility ?? null,
          acceptThreshold: plan.facts.acceptThreshold ?? null,
          rejectBelow: plan.facts.rejectBelow ?? null,
          concession,
          violations: plan.facts.violations.map((v) => v.label),
          violationIds: plan.facts.violations.map((v) => v.issueId),
        },
      },
      plan,
    });
    await this.afterTurn();
    await this.finalizeIfDone();
    return turn;
  }

  /** Human participant's action (Practice Mode). */
  async submitHumanAction({ action, offer, message }) {
    if (this.finished) throw new HttpError(409, "The negotiation has already finished.");
    const agent = this.currentAgent;
    if (!this.isHuman(agent.id)) throw new HttpError(409, "It is not your turn yet.");
    this.status = "running";

    const allowed = this.allowedActions();
    if (!allowed.includes(action)) throw new HttpError(400, `Action "${action}" is not available right now (allowed: ${allowed.join(", ")}).`);
    const text = typeof message === "string" ? message.trim().slice(0, 1500) : "";

    let cleanOffer = null;
    if (action === "offer" || (action === "reject" && offer)) {
      cleanOffer = this.validateOffer(offer);
    }
    if (action === "accept" && !text) {
      /* optional message */
    }

    const ctx = this.buildContext(agent);
    let decision = action;
    if (action === "offer") {
      decision = this.phase === "final" ? "final_offer" : ctx.incoming ? "counter" : "offer";
    }
    const own = U.utility(agent, cleanOffer || ctx.incoming?.offer || this.memory[agent.id].standingOffer || {});
    const incomingScore = ctx.incoming ? U.utility(agent, ctx.incoming.offer) : null;
    const warnings = cleanOffer ? U.hardViolations(agent, this.scenario, cleanOffer, 0).map((v) => `${v.label} is beyond your own walk-away limit`) : [];
    if (action === "accept" && ctx.incoming) {
      U.hardViolations(agent, this.scenario, ctx.incoming.offer, 0).forEach((v) => warnings.push(`${v.label} is beyond your own walk-away limit`));
    }

    const defaultText = {
      accept: "I accept your proposal.",
      reject: "I reject this proposal.",
      offer: "Here is my proposal.",
      counter: "Here is my counterproposal.",
      final_offer: "This is my final offer.",
    }[decision];
    const before = this.memory[agent.id].standingOffer;
    const concessionAmount = cleanOffer && before ? Math.max(0, U.utility(agent, before) - U.utility(agent, cleanOffer)) : 0;

    const turn = this.commitTurn({
      agent,
      decision,
      offer: decision === "accept" ? null : cleanOffer,
      message: text || defaultText,
      incoming: ctx.incoming,
      reasoning: {
        explanation: "Human participant — decision made by the user.",
        source: "human",
        fallbackReason: null,
        rationale: "",
        reasons: ["human"],
        metrics: {
          incomingUtility: incomingScore,
          targetUtility: null,
          acceptThreshold: null,
          rejectBelow: null,
          concession: { amount: concessionAmount, timeBased: 0, reciprocal: 0 },
          violations: [],
          ownScore: own,
          warnings,
        },
      },
      plan: null,
    });
    await this.afterTurn();
    await this.finalizeIfDone();
    return turn;
  }

  /** Let AI agents keep playing until it is a human's turn or the negotiation ends. */
  async autoplay(limit = 200) {
    let n = 0;
    while (!this.finished && this.awaiting === "ai" && n++ < limit) await this.stepAI();
  }

  async runToCompletion() {
    while (!this.finished) {
      if (this.awaiting === "human") break;
      await this.stepAI();
    }
  }

  allowedActions() {
    if (this.finished) return [];
    const agent = this.currentAgent;
    const canRespond = this.pending && this.pending.proposerId !== agent.id && !this.pending.acceptedBy.includes(agent.id);
    if (canRespond) return this.phase === "final" ? ["accept", "reject"] : ["accept", "reject", "offer"];
    return ["offer"];
  }

  validateOffer(offer) {
    if (!offer || typeof offer !== "object") throw new HttpError(400, "Please enter values for every term.");
    const clean = {};
    for (const issue of this.scenario.issues) {
      const v = Number(offer[issue.id]);
      if (offer[issue.id] === "" || offer[issue.id] === null || offer[issue.id] === undefined || !Number.isFinite(v)) {
        throw new HttpError(400, `"${issue.label}" needs a number.`);
      }
      if (v < issue.min || v > issue.max) {
        throw new HttpError(400, `"${issue.label}" must be between ${issue.min} and ${issue.max} (${issue.unit}).`);
      }
      clean[issue.id] = v;
    }
    return U.snapOffer(this.scenario, clean);
  }

  // ----------------------------------------------------- committing a turn
  commitTurn({ agent, decision, offer, message, incoming, reasoning, plan }) {
    const memory = this.memory[agent.id];
    const agentTurnIndex = this.agentTurnCount;
    const round = Math.floor(agentTurnIndex / this.N) + 1;

    // --- memory: what this agent learned from the incoming offer
    if (incoming && incoming.proposerId !== "mediator") {
      memory.lastIncomingUtility[incoming.proposerId] = U.utility(agent, incoming.offer);
      memory.lastIncomingOffer = incoming.offer;
    } else if (incoming) {
      memory.lastIncomingUtility.mediator = U.utility(agent, incoming.offer);
    }

    // --- feedback: a rejection that names violated limits tells the proposer what to fix
    if (decision === "reject" && incoming && incoming.proposerId !== "mediator" && reasoning.metrics.violationIds?.length) {
      this.memory[incoming.proposerId].feedbackIssues = new Set(reasoning.metrics.violationIds);
    }
    if (offer && decision !== "accept") memory.feedbackIssues = null;

    // --- state transitions
    const respondingTo = incoming ? { proposerId: incoming.proposerId, offer: incoming.offer } : null;
    let outcomeNote = null;
    if (decision === "accept") {
      this.pending.acceptedBy.push(agent.id);
    } else if (offer) {
      this.pending = { offer, proposerId: agent.id, kind: decision === "final_offer" || (decision === "reject" && this.phase === "final") ? "final" : "offer", acceptedBy: [] };
      memory.standingOffer = offer;
      this.offerHistory[agent.id].push(offer);
      if (plan && plan.targetUtility != null) {
        memory.aspiration = plan.targetUtility;
      } else if (!plan) {
        memory.aspiration = U.utility(agent, offer);
      }
      memory.aspirationTrail.push(memory.aspiration);
      if (decision === "final_offer" || (decision === "reject" && this.phase === "final")) memory.finalOfferMade = true;
      const amount = reasoning.metrics.concession?.amount || 0;
      memory.concessions.push(amount);
    } else if (decision === "reject") {
      this.pending = null;
    }
    if (plan && plan.decision === "reject" && memory.aspiration == null) memory.aspiration = plan.targetUtility;
    if (memory.stanceNote) memory.stanceNote = false;

    const turn = {
      turn: this.turns.length + 1,
      round,
      agentTurnIndex,
      speaker: this.speakerOf(agent),
      type: decision,
      decision,
      message,
      offer: offer || (decision === "accept" && incoming ? incoming.offer : null),
      respondingTo: incoming ? { proposerId: incoming.proposerId, name: incoming.proposerName } : null,
      reasoning,
      offerScores: Object.fromEntries(
        this.agents.map((a) => [a.id, U.utility(a, offer || (decision === "accept" && incoming ? incoming.offer : this.memory[agent.id].standingOffer || {}))])
      ),
      phase: this.phase,
      timestamp: this.now().toISOString(),
    };
    if (!turn.offer) turn.offerScores = null;
    this.turns.push(turn);
    memory.usedMessages.add(message);

    this.positions.push({
      turnIndex: agentTurnIndex,
      agentId: agent.id,
      decision,
      offer: decision === "accept" ? null : offer || null,
      respondingTo,
    });
    this.agentTurnCount += 1;
    this.nextIndex = (this.nextIndex + 1) % this.N;
    this.recordSeries(turn);

    // --- sentiment tracking (emotional state + stance of the agent that just acted)
    const standingNow = memory.standingOffer ? U.utility(agent, memory.standingOffer) : null;
    this.sentiment.recordTurn({
      turn: turn.turn,
      round,
      agentId: agent.id,
      decision,
      hasIncoming: !!incoming,
      hasOffer: !!offer && decision !== "accept",
      incomingUtility: reasoning.metrics?.incomingUtility ?? null,
      ownUtility: decision === "accept" && incoming ? U.utility(agent, incoming.offer) : standingNow,
      target: memory.aspiration,
      concession: reasoning.metrics?.concession?.amount || 0,
      violationCount: reasoning.metrics?.violationIds?.length || 0,
      deadlockStatus: this.deadlock.status,
      phase: this.phase,
      mediated: !!incoming && incoming.kind === "mediator",
      message,
      useText: reasoning.source === "human" || reasoning.source === "llm",
    });

    // --- outcome checks
    if (decision === "accept" && this.pending) {
      const required = this.agents.filter((a) => a.id !== this.pending.proposerId);
      if (required.every((a) => this.pending.acceptedBy.includes(a.id))) {
        this.finish("agreed", { terms: this.pending.offer, by: this.pending.proposerId });
      }
    } else if (this.phase === "final" && decision === "reject") {
      if (!offer || memory.finalOfferMadeBefore === true || this.finalClosed(agent.id)) {
        this.finish("breakdown", { reason: "The final round ended without an agreement." });
      }
    }
    return turn;
  }

  /** In the final round the second rejection (or a rejection with no offer) closes the round. */
  finalClosed(agentId) {
    const finalTurns = this.turns.filter((t) => t.phase === "final" && t.speaker.id !== "mediator");
    const rejections = finalTurns.filter((t) => t.decision === "reject").length;
    return rejections >= 2 || finalTurns.length >= 3;
  }

  recordSeries(turn) {
    const row = { turn: turn.turn, round: turn.round, agentId: turn.speaker.id };
    row.utilities = {};
    for (const a of this.agents) {
      const standing = this.memory[a.id].standingOffer;
      row.utilities[a.id] = standing ? U.utility(a, standing) : null;
    }
    row.aspiration = Object.fromEntries(this.agents.map((a) => [a.id, this.memory[a.id].aspiration]));
    this.series.push(row);
  }

  // -------------------------------------------------- deadlock & resolution
  async afterTurn() {
    if (this.finished) return;
    const dl = this.settings.deadlock;
    if (this.agentTurnCount >= this.hardCap) {
      return this.finish("breakdown", { reason: "Safety limit reached without an agreement." });
    }
    if (dl.enabled) {
      this.deadlock = detectDeadlock({
        scenario: this.scenario,
        positions: this.positions,
        numAgents: this.N,
        maxTurns: this.maxTurns,
        settings: dl,
        sinceTurn: this.resolution.baselineTurn,
      });
    } else {
      this.deadlock = { status: "none", stallScore: 0, reasons: [], conditions: [] };
    }
    const exceeded = this.agentTurnCount >= this.maxTurns;
    const res = this.settings.resolution;

    if (!res.enabled || !dl.enabled) {
      if (exceeded) this.finish("breakdown", { reason: "The maximum number of rounds was reached without an agreement." });
      return;
    }
    if (this.phase === "final") return;

    if (this.resolution.active) {
      if (this.agentTurnCount >= this.resolution.deadlineTurn) {
        const moved = this.everyAgentMovedSince(this.resolution.baselineTurn);
        if (!exceeded && moved) {
          this.resolution.active = false;
          this.resolution.baselineTurn = this.agentTurnCount;
          this.systemTurn("system", "Mediator", `Both sides are moving again, so the mediation step is closed. The negotiation continues.`);
          this.resolution.attempts[this.resolution.attempts.length - 1].result = "progress resumed";
        } else {
          this.resolution.attempts[this.resolution.attempts.length - 1].result = "no agreement";
          this.escalate();
        }
      }
      return;
    }
    if (this.deadlock.status === "deadlock") this.escalate();
  }

  everyAgentMovedSince(baseline) {
    const eps = this.settings.deadlock.changeEpsilon;
    const moved = new Set();
    const last = {};
    for (const p of this.positions) {
      if (!p.offer) continue;
      const before = last[p.agentId];
      if (p.turnIndex >= baseline && before && U.distance(this.scenario, p.offer, before) > eps) moved.add(p.agentId);
      last[p.agentId] = p.offer;
    }
    return moved.size === this.N;
  }

  escalate() {
    const res = this.settings.resolution;
    const reasons = this.deadlock.reasons.length ? this.deadlock.reasons.join("; ") : "negotiation stalled";
    const stage = this.resolution.stage + 1;
    this.resolution.stage = stage;
    this.resolution.baselineTurn = this.agentTurnCount;

    if (stage === 1) {
      const triggers = (this.deadlock.conditions || []).filter((c) => c.triggered).map((c) => c.id);
      if (!triggers.length && this.agentTurnCount >= this.maxTurns) triggers.push("maxRounds");
      const event = { round: Math.floor(this.agentTurnCount / this.N) + 1, triggers, reasons: this.deadlock.reasons.slice(), stallScore: this.deadlock.stallScore, noFeasibleCompromise: false };
      this.deadlockEvents.push(event);
      const compromise = proposeCompromise({
        scenario: this.scenario,
        agents: this.agents,
        profiles: this.profiles,
        standingOffers: Object.fromEntries(this.agents.map((a) => [a.id, this.memory[a.id].standingOffer])),
      });
      if (!compromise.feasible) {
        event.noFeasibleCompromise = true;
        this.resolution.attempts.push({ stage: 1, name: "Mediator compromise", reason: reasons, result: "no feasible compromise" });
        this.systemTurn("system", "Mediator", `Deadlock detected (${reasons}). I looked for a compromise that respects everybody's limits and could not find one.`);
        return this.escalate();
      }
      const utilities = compromise.utilities;
      const summary = this.agents.map((a) => `${a.name} ${U.pct(utilities[a.id])}`).join(", ");
      const message =
        `Deadlock detected (${reasons}). I propose a balanced compromise: ${joinList(termsClauses(this.scenario, compromise.offer, null))}. ` +
        `It respects every stated limit and gives each side a fair share of its ideal outcome (${summary}).`;
      this.systemTurn("mediator_proposal", "Mediator", message, compromise.offer);
      this.pending = { offer: compromise.offer, proposerId: "mediator", kind: "mediator", acceptedBy: [] };
      this.resolution.active = true;
      this.resolution.deadlineTurn = this.agentTurnCount + this.N * res.compromiseWindowRounds;
      this.resolution.attempts.push({ stage: 1, name: "Mediator compromise", reason: reasons, offer: compromise.offer, result: "pending" });
      return;
    }
    if (stage === 2) {
      for (const a of this.agents) {
        const m = this.memory[a.id];
        const shift = this.profiles[a.id].stanceFlex * 0.15;
        m.stanceShift += shift;
        if (m.aspiration != null) m.aspiration = Math.max(this.profiles[a.id].uReserve, m.aspiration - shift);
        m.stanceNote = true;
      }
      this.systemTurn(
        "stance_request",
        "Mediator",
        `The compromise did not settle it. I ask both parties to revise their stance and make a meaningful move within the next ${res.stanceWindowRounds} round(s).`
      );
      this.pending = null;
      this.resolution.active = true;
      this.resolution.deadlineTurn = this.agentTurnCount + this.N * res.stanceWindowRounds;
      this.resolution.attempts.push({ stage: 2, name: "Request stance revision", reason: reasons, result: "pending" });
      return;
    }
    if (stage === 3) {
      this.phase = "final";
      this.pending = null;
      this.systemTurn("final_round", "Mediator", "We are entering the final round. Each party may make one best-and-final offer; the other side can only accept or reject it.");
      this.resolution.active = true;
      this.resolution.deadlineTurn = Infinity;
      this.resolution.attempts.push({ stage: 3, name: "Final negotiation round", reason: reasons, result: "pending" });
      return;
    }
    this.finish("breakdown", { reason: "All resolution attempts failed." });
  }

  systemTurn(type, name, message, offer = null) {
    const turn = {
      turn: this.turns.length + 1,
      round: Math.floor(this.agentTurnCount / this.N) + 1,
      agentTurnIndex: null,
      speaker: { ...MEDIATOR, name },
      type,
      decision: type,
      message,
      offer,
      respondingTo: null,
      reasoning: null,
      offerScores: offer ? Object.fromEntries(this.agents.map((a) => [a.id, U.utility(a, offer)])) : null,
      phase: this.phase,
      timestamp: this.now().toISOString(),
    };
    this.turns.push(turn);
    return turn;
  }

  finish(status, info) {
    if (this.finished) return;
    this.status = status;
    if (this.resolution.attempts.length) {
      const last = this.resolution.attempts[this.resolution.attempts.length - 1];
      if (last.result === "pending") last.result = status === "agreed" ? "agreement reached" : "no agreement";
    }
    if (status === "agreed") {
      const terms = info.terms;
      const utilities = Object.fromEntries(this.agents.map((a) => [a.id, U.utility(a, terms)]));
      const values = Object.values(utilities);
      this.outcome = {
        status,
        terms,
        utilities,
        jointUtility: values.reduce((a, b) => a + b, 0),
        balance: Math.max(...values) - Math.min(...values),
        rounds: Math.ceil(this.agentTurnCount / this.N),
        turns: this.agentTurnCount,
        resolutionStage: this.resolution.stage,
        violations: Object.fromEntries(
          this.agents.map((a) => [a.id, U.hardViolations(a, this.scenario, terms, 0).map((v) => v.label)])
        ),
        summary: `Agreement reached after ${Math.ceil(this.agentTurnCount / this.N)} round(s): ${joinList(termsClauses(this.scenario, terms, null))}.`,
      };
      this.systemTurn("outcome", "Mediator", this.outcome.summary, terms);
    } else {
      this.outcome = {
        status,
        terms: null,
        utilities: null,
        rounds: Math.ceil(this.agentTurnCount / this.N),
        turns: this.agentTurnCount,
        resolutionStage: this.resolution.stage,
        reason: info.reason,
        summary: `Negotiation broke down after ${Math.ceil(this.agentTurnCount / this.N)} round(s). ${info.reason}`,
      };
      this.systemTurn("outcome", "Mediator", this.outcome.summary);
    }
    this.deadlock = { ...this.deadlock };
    this.sentiment.recordOutcome({
      status,
      utilities: this.outcome.utilities,
      round: Math.max(1, Math.ceil(this.agentTurnCount / this.N)),
      turn: this.turns.length,
    });
  }

  /** Generate the post-interaction summary once, as soon as the negotiation is over. */
  async finalizeIfDone() {
    if (!this.finished || this.summary) return this.summary;
    try {
      this.summary = await this.summaryAgent.generate(this);
    } catch (error) {
      this.summaryError = error.message;
      return null;
    }
    if (this.onFinish) {
      try {
        this.onFinish(this);
      } catch {
        /* analytics are optional */
      }
    }
    return this.summary;
  }

  // -------------------------------------------------------------- reporting
  stances() {
    return this.agents.map((a) => {
      const m = this.memory[a.id];
      const profile = this.profiles[a.id];
      const own = this.turns.filter((t) => t.speaker.id === a.id);
      const last = own[own.length - 1];
      const standing = m.standingOffer ? U.utility(a, m.standingOffer) : null;
      const lastConcession = m.concessions.length ? m.concessions[m.concessions.length - 1] : 0;
      let label = "Preparing";
      let tone = "neutral";
      if (this.status === "agreed") {
        label = "Agreed";
        tone = "agreed";
      } else if (this.status === "breakdown") {
        label = "Walked away";
        tone = "reject";
      } else if (last) {
        const incomingU = m.lastIncomingUtility[Object.keys(m.lastIncomingUtility).slice(-1)[0]];
        if (last.decision === "accept") (label = "Ready to agree"), (tone = "agreed");
        else if (last.decision === "reject") (label = "Holding firm"), (tone = "reject");
        else if (last.decision === "final_offer") (label = "Final offer"), (tone = "final");
        else if (lastConcession >= 0.03) (label = "Conceding"), (tone = "concede");
        else if (incomingU !== undefined && standing !== null && incomingU >= standing - 0.15) (label = "Open to a deal"), (tone = "open");
        else if (own.length === 1) (label = "Opening position"), (tone = "neutral");
        else (label = "Holding firm"), (tone = "reject");
      }
      return {
        agentId: a.id,
        name: a.name,
        role: a.role,
        personality: this.config.personalities[a.id],
        isHuman: this.isHuman(a.id),
        label,
        tone,
        standingUtility: standing,
        target: m.aspiration,
        flexibility: standing === null ? 0 : U.clamp(1 - standing, 0, 1),
        lastConcession,
        totalConcession: m.concessions.reduce((s, c) => s + c, 0),
        decisions: own.reduce((acc, t) => ((acc[t.decision] = (acc[t.decision] || 0) + 1), acc), {}),
      };
    });
  }

  metrics() {
    const standings = this.agents.map((a) => this.memory[a.id].standingOffer).filter(Boolean);
    let gap = null;
    if (standings.length >= 2) {
      let sum = 0;
      let n = 0;
      for (let i = 0; i < standings.length; i++)
        for (let j = i + 1; j < standings.length; j++) {
          sum += U.distance(this.scenario, standings[i], standings[j]);
          n += 1;
        }
      gap = sum / n;
    }
    const pendingScores = this.pending ? Object.fromEntries(this.agents.map((a) => [a.id, U.utility(a, this.pending.offer)])) : null;
    return {
      round: this.round,
      maxRounds: this.maxRounds,
      agentTurns: this.agentTurnCount,
      totalEvents: this.turns.length,
      gap,
      pendingScores,
      offersMade: this.positions.filter((p) => p.offer).length,
      rejections: this.positions.filter((p) => p.decision === "reject").length,
      counters: this.positions.filter((p) => p.decision === "counter").length,
    };
  }

  /**
   * Serialisable snapshot. In Practice Mode the AI opponent's private numeric
   * preferences and its offer scores are not sent to the browser.
   */
  getState() {
    const practice = this.mode === "practice";
    const hide = (agentId) => practice && !this.isHuman(agentId);
    const scenarioView = require("./scenarios").toPublicScenario(this.scenario, {
      revealPrivateFor: practice ? this.humanAgentId : "all",
    });
    scenarioView.agents.forEach((a) => (a.personality = this.config.personalities[a.id]));
    const turns = this.turns.map((t) => {
      if (!t.offerScores || !practice) return t;
      const scores = {};
      for (const [id, v] of Object.entries(t.offerScores)) if (!hide(id)) scores[id] = v;
      return { ...t, offerScores: scores };
    });
    return {
      sessionId: this.id,
      mode: this.mode,
      humanAgentId: this.humanAgentId,
      engine: this.reasoning.mode,
      status: this.status,
      phase: this.phase,
      round: this.round,
      maxRounds: this.maxRounds,
      awaiting: this.awaiting,
      currentAgentId: this.finished ? null : this.currentAgent.id,
      allowedActions: this.awaiting === "human" ? this.allowedActions() : [],
      pending: this.pending ? { ...this.pending, offerScores: practice ? undefined : Object.fromEntries(this.agents.map((a) => [a.id, U.utility(a, this.pending.offer)])) } : null,
      scenario: scenarioView,
      configuration: this.config,
      turns,
      stances: this.stances().map((s) => (hide(s.agentId) ? { ...s } : s)),
      metrics: this.metrics(),
      series: this.series.map((r) => {
        if (!practice) return r;
        const u = {};
        for (const [id, v] of Object.entries(r.utilities)) u[id] = v;
        return { ...r, utilities: u, aspiration: undefined };
      }),
      deadlock: this.deadlock,
      resolution: {
        stage: this.resolution.stage,
        active: this.resolution.active,
        attempts: this.resolution.attempts,
        stages: ["Mediator compromise", "Stance revision", "Final round", "Breakdown"],
      },
      settings: this.settings,
      outcome: this.outcome,
      sentiment: this.sentiment.journey({ hideFor: practice && !this.finished ? this.agents.filter((a) => !this.isHuman(a.id)).map((a) => a.id) : [] }),
      summary: this.summary,
    };
  }
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

module.exports = { Orchestrator, HttpError, MEDIATOR };
