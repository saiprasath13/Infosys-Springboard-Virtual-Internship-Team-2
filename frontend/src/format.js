/** Formatting and scoring helpers shared by the setup pages and the Arena. */

export function formatValue(issue, x) {
  if (x === null || x === undefined || Number.isNaN(Number(x))) return "–";
  const n = Number(x);
  const decimals = String(issue.step || 1).includes(".") ? String(issue.step).split(".")[1].length : 0;
  const fmt = (v, d) => v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  switch (issue.format) {
    case "money2":
      return `$${fmt(n, 2)}`;
    case "money0":
      return `$${fmt(n, 0)}`;
    case "percent":
      return `${fmt(n, 0)}%`;
    default:
      return `${fmt(n, decimals)}${issue.suffix || ""}`;
  }
}

export const pct = (x) => (x === null || x === undefined ? "–" : `${Math.round(x * 100)}%`);

/** Satisfaction (0 = walk-away limits, 1 = ideal) for one agent's private preferences. */
export function scoreOffer(preferences, issues, offer) {
  if (!preferences || !offer) return null;
  let total = 0;
  for (const issue of issues) {
    const p = preferences[issue.id];
    const v = Math.max(-1, Math.min(1, (offer[issue.id] - p.reservation) / (p.ideal - p.reservation)));
    total += p.weight * v;
  }
  return total;
}

export function limitWarnings(preferences, issues, offer) {
  if (!preferences || !offer) return [];
  return issues
    .filter((issue) => {
      const p = preferences[issue.id];
      if (!p.hard) return false;
      const v = (offer[issue.id] - p.reservation) / (p.ideal - p.reservation);
      return v < -1e-9;
    })
    .map((issue) => issue.label);
}

export const DECISION_LABELS = {
  offer: "Offer",
  counter: "Counteroffer",
  accept: "Accepted",
  reject: "Rejected",
  final_offer: "Final offer",
  mediator_proposal: "Mediator compromise",
  stance_request: "Stance revision",
  final_round: "Final round",
  outcome: "Outcome",
  system: "Notice",
};

export const DECISION_TONES = {
  offer: "blue",
  counter: "violet",
  accept: "green",
  reject: "red",
  final_offer: "amber",
  mediator_proposal: "amber",
  stance_request: "amber",
  final_round: "amber",
  outcome: "green",
  system: "gray",
};
