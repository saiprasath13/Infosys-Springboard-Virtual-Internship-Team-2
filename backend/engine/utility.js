"use strict";
/**
 * Utility helpers shared by the evaluator, orchestrator and deadlock module.
 *
 * Every negotiable issue has a numeric value. Each agent holds a private
 * preference for every issue: an `ideal` value, a `reservation` (walk-away)
 * value, an importance `weight` and a `hard` flag. The satisfaction an agent
 * gets from one issue is linear between the reservation (0) and the ideal (1),
 * and the overall utility is the weighted sum (0 = every issue at its walk-away
 * limit, 1 = every issue at the ideal value).
 */

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

function decimalsOf(step) {
  const s = String(step);
  return s.includes(".") ? s.split(".")[1].length : 0;
}

function snapValue(issue, x) {
  const step = issue.step || 1;
  const snapped = Math.round((x - issue.min) / step) * step + issue.min;
  const bounded = clamp(snapped, issue.min, issue.max);
  return Number(bounded.toFixed(Math.max(decimalsOf(step), 0)));
}

function snapOffer(scenario, offer) {
  const out = {};
  for (const issue of scenario.issues) out[issue.id] = snapValue(issue, Number(offer[issue.id]));
  return out;
}

/** Per-issue satisfaction in [-1, 1]. 0 = at the walk-away limit, 1 = ideal. */
function valueScore(pref, x) {
  const span = pref.ideal - pref.reservation;
  if (span === 0) return 0;
  return clamp((x - pref.reservation) / span, -1, 1);
}

function utility(agent, offer) {
  let total = 0;
  for (const [issueId, pref] of Object.entries(agent.preferences)) {
    total += pref.weight * valueScore(pref, offer[issueId]);
  }
  return total;
}

function issueScores(agent, scenario, offer) {
  return scenario.issues.map((issue) => {
    const pref = agent.preferences[issue.id];
    return {
      issueId: issue.id,
      label: issue.label,
      value: offer[issue.id],
      score: valueScore(pref, offer[issue.id]),
      weight: pref.weight,
      hard: !!pref.hard,
    };
  });
}

/**
 * Hard-constraint violations. `margin` (0..1) is a safety buffer: the value must
 * be at least `margin` of the way from the walk-away limit towards the ideal.
 */
function hardViolations(agent, scenario, offer, margin = 0) {
  const out = [];
  for (const issue of scenario.issues) {
    const pref = agent.preferences[issue.id];
    if (!pref.hard) continue;
    const score = valueScore(pref, offer[issue.id]);
    if (score < margin - 1e-9) {
      out.push({
        issueId: issue.id,
        label: issue.label,
        value: offer[issue.id],
        limit: pref.reservation,
        buffered: margin > 0 && score >= -1e-9,
      });
    }
  }
  return out;
}

/** Closest allowed value of an issue that satisfies the (buffered) hard limit. */
function safeBoundary(agent, issueId, margin = 0) {
  const pref = agent.preferences[issueId];
  return pref.reservation + margin * (pref.ideal - pref.reservation);
}

/** Mean absolute difference between two offers, normalised by issue range (0..1). */
function distance(scenario, a, b) {
  if (!a || !b) return 1;
  let sum = 0;
  for (const issue of scenario.issues) {
    sum += Math.abs(a[issue.id] - b[issue.id]) / (issue.max - issue.min);
  }
  return sum / scenario.issues.length;
}

/** Push hard-limit issues to the safe side of their (buffered) limit after rounding. */
function enforceSafety(agent, scenario, offer, margin = 0) {
  const out = { ...offer };
  for (const issue of scenario.issues) {
    const pref = agent.preferences[issue.id];
    if (!pref.hard) continue;
    if (valueScore(pref, out[issue.id]) >= margin - 1e-9) continue;
    const boundary = safeBoundary(agent, issue.id, margin);
    const step = issue.step || 1;
    const higherBetter = pref.ideal > pref.reservation;
    const k = (boundary - issue.min) / step;
    const snapped = (higherBetter ? Math.ceil(k - 1e-9) : Math.floor(k + 1e-9)) * step + issue.min;
    out[issue.id] = snapValue(issue, snapped);
  }
  return out;
}

function offerAtConcession(agent, scenario, fraction) {
  const out = {};
  for (const issue of scenario.issues) {
    const pref = agent.preferences[issue.id];
    out[issue.id] = pref.ideal + fraction * (pref.reservation - pref.ideal);
  }
  return snapOffer(scenario, out);
}

function formatNumber(n, decimals) {
  return Number(n).toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function formatValue(issue, x) {
  switch (issue.format) {
    case "money2":
      return `$${formatNumber(x, 2)}`;
    case "money0":
      return `$${formatNumber(x, 0)}`;
    case "percent":
      return `${formatNumber(x, 0)}%`;
    default:
      return `${formatNumber(x, decimalsOf(issue.step || 1))}${issue.suffix || ""}`;
  }
}

function clauseFor(issue, x) {
  return (issue.clause || "{v}").replace("{v}", formatValue(issue, x));
}

function describeOffer(scenario, offer) {
  return scenario.issues.map((i) => `${i.label}: ${formatValue(i, offer[i.id])}`).join("; ");
}

function pct(x) {
  return `${Math.round(x * 100)}%`;
}

module.exports = {
  clamp,
  snapValue,
  snapOffer,
  valueScore,
  utility,
  issueScores,
  hardViolations,
  safeBoundary,
  enforceSafety,
  distance,
  offerAtConcession,
  formatValue,
  clauseFor,
  describeOffer,
  pct,
};
