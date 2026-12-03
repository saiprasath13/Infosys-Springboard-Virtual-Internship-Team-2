"use strict";
/**
 * Rule-based message composer. Used when no LLM is configured or when the LLM
 * output fails validation. The text is built from the plan (decision, terms,
 * concession), the agent's personality and role, the incoming offer, and the
 * negotiation history, so it reacts to what actually happened instead of
 * replaying generic lines.
 */
const U = require("./utility");

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h >>> 0);
}

function pick(list, seed, avoid = new Set()) {
  const start = seed % list.length;
  for (let i = 0; i < list.length; i++) {
    const candidate = list[(start + i) % list.length];
    if (!avoid.has(candidate)) return candidate;
  }
  return list[start];
}

const OPENERS = {
  opening: {
    Aggressive: [
      "Let me be clear about where we stand. Here is our opening position.",
      "We come to this table with a strong position, so I will start there.",
      "I will open with our proposal, and I expect it to be taken seriously.",
    ],
    Collaborative: [
      "Thanks for meeting with me. I would like us to find something that works well for both sides, so let me open with a first proposal.",
      "I am glad we are starting this conversation. Here is a proposal to get us going.",
      "Let's build a good deal together. I will start with this proposal.",
    ],
    "Risk-Averse": [
      "Before anything else, I would like to put a clear and well-defined proposal on the table.",
      "I prefer to start with a safe, clearly defined structure, so here is my opening proposal.",
      "To keep things predictable for both of us, I will open with the following terms.",
    ],
  },
  revised: {
    Aggressive: ["We are still waiting for real movement, but I will put a revised proposal forward.", "Since nothing has been agreed yet, here is an updated position from us."],
    Collaborative: ["Since we have not found common ground yet, let me try a revised proposal.", "I would like to keep the conversation moving, so here is an updated offer."],
    "Risk-Averse": ["As we have not settled yet, I would like to offer a revised, carefully considered proposal.", "To get us closer to a secure agreement, here is an adjusted proposal."],
  },
  counter: {
    Aggressive: [
      "That is not enough, but I will give you a response.",
      "You are getting closer, though not close enough. Here is where I can go.",
      "I can make a small move, but only a small one.",
    ],
    Collaborative: [
      "Thank you, that helps. I think we can meet in the middle, so here is my counterproposal.",
      "I appreciate the movement. Let me respond with a proposal that keeps us heading in the same direction.",
      "We are not far apart. Here is a counterproposal that tries to work for both of us.",
    ],
    "Risk-Averse": [
      "Thank you. I cannot accept this exactly as it is, but I would like to move closer with a carefully weighed counterproposal.",
      "I see the potential here. To keep the risk manageable for both sides, I would adjust it as follows.",
      "This is workable in principle, though I need to adjust a few terms.",
    ],
  },
  reject: {
    Aggressive: ["I will not accept this.", "No, that does not work for us.", "This proposal is not acceptable."],
    Collaborative: ["I am sorry, but I cannot accept this proposal.", "I wish I could say yes, but this does not work for us.", "Thank you for the proposal, but it is not something I can accept."],
    "Risk-Averse": ["I have to decline this proposal, as it exposes us to too much risk.", "Unfortunately I cannot accept this; it is outside what I can safely agree to.", "I must decline, because this does not give us the certainty we need."],
  },
  accept: {
    Aggressive: ["Alright, this meets our requirements. We have a deal.", "That works for us. Consider it agreed."],
    Collaborative: ["That works well for me. I am happy to accept.", "I think this is a fair outcome for both of us. I accept."],
    "Risk-Averse": ["After reviewing the terms carefully, I am comfortable accepting this.", "This gives us the certainty we need. I accept."],
  },
  final_offer: {
    Aggressive: ["This is our best and final offer. Take it or we walk away.", "I will make one last offer. There is no more room after this."],
    Collaborative: ["I would still like us to reach a deal, so this is my best and final offer.", "Let me make one last, sincere attempt with my best and final offer."],
    "Risk-Averse": ["To avoid ending without an agreement, here is my best and final offer.", "As this is the last round, I offer my final terms, which are as far as I can safely go."],
  },
  final_accept: {
    Aggressive: ["Your final offer clears our minimum. We accept."],
    Collaborative: ["Thank you for the final offer. I am happy to accept it."],
    "Risk-Averse": ["The final offer is within our safe limits. I accept."],
  },
  final_reject: {
    Aggressive: ["That final offer falls below our minimum, so we will not accept it."],
    Collaborative: ["I appreciate the effort, but I cannot accept that final offer."],
    "Risk-Averse": ["I am sorry, but that final offer is outside our safe limits."],
  },
};

const CLOSERS = {
  Aggressive: ["Your move.", "I expect you to match this effort.", "That is as far as I will go for now."],
  Collaborative: ["Can we agree on this?", "Does this feel fair to you?", "Let me know what you think, and we can fine-tune it."],
  "Risk-Averse": ["Would this arrangement give you the certainty you need as well?", "Please let me know if this is something we can both rely on.", "If this is acceptable, we can lock it in."],
};

function termsClauses(scenario, offer, before) {
  return scenario.issues.map((issue) => {
    let text = U.clauseFor(issue, offer[issue.id]);
    if (before && Math.abs(before[issue.id] - offer[issue.id]) > 1e-9) {
      text += ` (previously ${U.formatValue(issue, before[issue.id])})`;
    }
    return text;
  });
}

function joinList(items) {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

function assessIncoming(ctx, plan) {
  const { scenario, incoming, memory, counterpart } = ctx;
  if (!incoming || incoming.kind === "mediator") return "";
  const prev = ctx.proposerPrevious;
  const f = plan.facts;
  const parts = [];
  const mine = U.pct(f.incomingUtility ?? 0);
  if (prev) {
    const moved = scenario.issues
      .map((i) => ({ i, d: Math.abs(incoming.offer[i.id] - prev[i.id]) / (i.max - i.min) }))
      .filter((m) => m.d > 0.02)
      .sort((a, b) => b.d - a.d);
    if (moved.length === 0) {
      parts.push(`I notice that your position has not really moved since your last proposal`);
    } else if (f.oppConcession > 0.04) {
      parts.push(`I appreciate that you moved on ${joinList(moved.slice(0, 2).map((m) => m.i.short))}`);
    } else {
      parts.push(`I see some movement from you on ${joinList(moved.slice(0, 2).map((m) => m.i.short))}, though it is modest`);
    }
  }
  const headline = scenario.issues
    .map((i) => ({ i, s: U.valueScore(ctx.agent.preferences[i.id], incoming.offer[i.id]) * ctx.agent.preferences[i.id].weight }))
    .sort((a, b) => a.s - b.s)[0];
  if (plan.decision === "reject" && f.violations.length) {
    const v = f.violations[0];
    const issue = scenario.issues.find((x) => x.id === v.issueId);
    const why = ctx.agent.justifications?.[v.issueId] || "our requirements";
    parts.push(`${U.clauseFor(issue, v.value)} falls outside what ${why} allows`);
  } else if (headline && headline.s < 0.02) {
    parts.push(`${U.clauseFor(headline.i, incoming.offer[headline.i.id])} is the main sticking point for me`);
  }
  if (plan.decision === "reject" && !f.violations.length) {
    parts.push(`overall it meets only about ${mine} of what we need`);
  }
  if (!parts.length) return "";
  const text = parts.join(", and ");
  return text.charAt(0).toUpperCase() + text.slice(1) + ".";
}

function flavour(ctx, plan) {
  const { profile, agent } = ctx;
  const topIssue = Object.entries(agent.preferences).sort((a, b) => b[1].weight - a[1].weight)[0][0];
  const issue = ctx.scenario.issues.find((i) => i.id === topIssue);
  const why = agent.justifications?.[topIssue];
  switch (profile.name) {
    case "Aggressive":
      return `${issue.short.charAt(0).toUpperCase() + issue.short.slice(1)} is my top priority${why ? ` because of ${why}` : ""}, and I will not give it away cheaply.`;
    case "Collaborative":
      return `My priority is ${issue.short}${why ? `, given ${why}` : ""}, but I am happy to be flexible elsewhere if you are.`;
    default:
      return `I need to protect ${issue.short}${why ? ` because of ${why}` : ""}, so I would rather settle for something certain than gamble on more.`;
  }
}

function composeMessage(ctx, plan, variant = 0) {
  const { scenario, agent, profile, memory, turnIndex } = ctx;
  const length = ctx.preferences?.responseLength || "Medium";
  const p = profile.name;
  const seed = hash(`${agent.id}:${turnIndex}:${plan.decision}:${variant}`);
  const avoid = memory.usedPhrases || new Set();
  const incoming = ctx.incoming;
  const isFinal = ctx.phase === "final";

  let key = plan.decision === "offer" ? (plan.reasons.includes("opening") ? "opening" : "revised") : plan.decision;
  if (isFinal && plan.decision === "accept") key = "final_accept";
  if (isFinal && plan.decision === "reject") key = "final_reject";

  const pieces = [];
  let opener = pick(OPENERS[key][p], seed, avoid);
  if (incoming && incoming.kind === "mediator" && !isFinal) {
    const lead = {
      accept: "I have reviewed the mediator's compromise and it works for me.",
      counter: "I have considered the mediator's compromise. It is a useful starting point, but I need some changes.",
      reject: "I have considered the mediator's compromise, but it does not work for me as it stands.",
    }[plan.decision];
    if (lead) opener = lead;
  }
  if (ctx.stanceRevision && plan.decision !== "accept") {
    opener = `Following the mediator's request, I have revised my stance. ${opener}`;
  }
  avoid.add(opener);
  pieces.push(opener);

  if (length !== "Short") {
    const assessment = assessIncoming(ctx, plan);
    if (assessment) pieces.push(assessment);
  }

  if (ctx.humanSignals?.unreasonableStreak >= (ctx.humanSignals?.threshold || 3) && plan.decision !== "accept") {
    pieces.push("We have now seen several proposals that are well outside any realistic range, so I need to see a serious offer.");
  } else if (ctx.humanSignals?.cooperative && plan.decision === "counter") {
    pieces.push("Your constructive approach is noted and I am responding in kind.");
  }

  if (plan.decision === "accept") {
    const terms = incoming ? termsClauses(scenario, incoming.offer, null) : [];
    pieces.push(`Agreed terms: ${joinList(terms)}.`);
  } else if (plan.offer) {
    const before = memory.standingOffer;
    const unchanged = before && U.distance(scenario, before, plan.offer) < 1e-9;
    const lead =
      plan.decision === "reject"
        ? unchanged
          ? "My position remains"
          : "My revised position"
        : plan.decision === "final_offer"
          ? "Final terms"
          : "My proposal";
    pieces.push(`${lead}: ${joinList(termsClauses(scenario, plan.offer, before))}.`);
  }

  if (length === "Detailed" && plan.decision !== "accept") {
    pieces.push(flavour(ctx, plan));
    if (plan.concession && plan.concession.amount > 0) {
      pieces.push(`This is a real concession from my side, worth ${U.pct(plan.concession.amount)} of my ideal outcome.`);
    }
  }

  if (length !== "Short" && plan.decision !== "accept" && key !== "final_reject") {
    const closer = pick(CLOSERS[p], seed >> 3, avoid);
    avoid.add(closer);
    pieces.push(closer);
  }
  return pieces.filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
}

module.exports = { composeMessage, termsClauses, joinList, hash };
