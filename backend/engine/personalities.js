"use strict";
/**
 * Negotiation personalities. Each profile parameterises the evaluator:
 *
 *  beta            time-dependent concession curve (Faratin et al.):
 *                  < 1 holds firm and concedes late (Boulware),
 *                  = 1 concedes linearly, > 1 concedes early (Conceder).
 *  uStart          share of the ideal outcome the agent asks for when opening.
 *  uReserve        lowest share of the ideal outcome the agent will ever accept.
 *  acceptMargin    how far below its next planned target it will still accept.
 *  rejectGap       an offer further than this below the agent's target is rejected
 *                  outright instead of being countered.
 *  reciprocity     0..1, how strongly it mirrors the other side's last concession.
 *  minTimeFollow   fraction of the time-based concession that is conceded even
 *                  when the other side is not moving.
 *  maxStep         largest drop of the target in a single move.
 *  hardSafety      safety buffer kept from hard walk-away limits.
 *  mediationRelief extra flexibility granted to a mediator's compromise proposal.
 *  stanceFlex      how far the target moves when asked to revise its stance.
 *  finalMargin     surplus above uReserve asked for in a best-and-final offer.
 */
const PROFILES = {
  Aggressive: {
    name: "Aggressive",
    summary: "Assertive and firm; opens high, concedes late and in small steps.",
    tone: "firm, direct and pressure-oriented",
    beta: 0.45,
    uStart: 0.95,
    uReserve: 0.25,
    acceptMargin: 0.0,
    rejectGap: 0.45,
    reciprocity: 0.25,
    minTimeFollow: 0.45,
    maxStep: 0.1,
    hardSafety: 0.0,
    mediationRelief: 0.2,
    stanceFlex: 0.6,
    finalMargin: 0.1,
  },
  Collaborative: {
    name: "Collaborative",
    summary: "Seeks win-win solutions; mirrors the other side's concessions.",
    tone: "warm, constructive and solution-focused",
    beta: 1.0,
    uStart: 0.85,
    uReserve: 0.12,
    acceptMargin: 0.04,
    rejectGap: 0.7,
    reciprocity: 0.75,
    minTimeFollow: 0.6,
    maxStep: 0.14,
    hardSafety: 0.03,
    mediationRelief: 0.35,
    stanceFlex: 1.0,
    finalMargin: 0.05,
  },
  "Risk-Averse": {
    name: "Risk-Averse",
    summary: "Prefers certain, safe deals; concedes early but guards its limits.",
    tone: "careful, cautious and predictability-seeking",
    beta: 1.6,
    uStart: 0.8,
    uReserve: 0.08,
    acceptMargin: 0.07,
    rejectGap: 0.55,
    reciprocity: 0.5,
    minTimeFollow: 0.6,
    maxStep: 0.12,
    hardSafety: 0.1,
    mediationRelief: 0.45,
    stanceFlex: 1.2,
    finalMargin: 0.03,
  },
};

const PERSONALITY_NAMES = Object.keys(PROFILES);

function getProfile(name) {
  const profile = PROFILES[name];
  if (!profile) throw new Error(`Unknown personality: ${name}`);
  return profile;
}

module.exports = { PROFILES, PERSONALITY_NAMES, getProfile };
