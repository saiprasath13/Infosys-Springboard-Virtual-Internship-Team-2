"use strict";
/**
 * The three pre-built negotiation scenario templates (Task 1).
 *
 * A template defines: the scenario description, the negotiable issues, the
 * participating agents, each agent's role, goals/objectives, written
 * constraints, private numeric preferences (ideal / walk-away / weight / hard)
 * and its default personality.
 *
 * Numbers are illustrative simulation values, not real-world data.
 */

const SCENARIOS = {
  vendor: {
    id: "vendor",
    number: "01",
    icon: "🤝",
    color: "blue",
    image: "/images/vendor-negotiation.png",
    title: "Vendor Pricing Negotiation",
    description: "Negotiate product pricing, delivery terms and contract duration.",
    context:
      "A manufacturer wants to buy 1,000 units of an industrial component from a supplier. " +
      "The order quantity is fixed; price, delivery time, payment terms and contract length are open.",
    constraints: [
      "Order quantity is fixed at 1,000 units",
      "All four terms must be agreed together for a deal to be valid",
      "Negotiation must conclude within 10 rounds",
    ],
    maxRounds: 10,
    issues: [
      { id: "unitPrice", label: "Unit price", short: "unit price", unit: "$ / unit", min: 20, max: 60, step: 0.5, format: "money2", clause: "a unit price of {v}" },
      { id: "deliveryDays", label: "Delivery time", short: "delivery time", unit: "days", min: 7, max: 60, step: 1, format: "number", suffix: " days", clause: "delivery within {v}" },
      { id: "paymentDays", label: "Payment terms", short: "payment terms", unit: "net days", min: 0, max: 90, step: 5, format: "number", suffix: " days", clause: "payment terms of {v}" },
      { id: "contractMonths", label: "Contract duration", short: "contract length", unit: "months", min: 3, max: 36, step: 1, format: "number", suffix: " months", clause: "a contract of {v}" },
    ],
    agents: [
      {
        id: "buyer",
        name: "Buyer",
        role: "Procurement Manager",
        description: "Purchases products and negotiates favorable terms.",
        goal: "Get the best price while maintaining product quality.",
        objectives: [
          "Minimise the unit price",
          "Receive the goods as early as possible",
          "Keep cash free with long payment terms",
          "Stay flexible with a shorter commitment",
        ],
        constraints: [
          "Budget limit: $50,000 for the order (at most $50.00 per unit)",
          "Minimum quality standards must be met",
          "Delivery within 30 days",
        ],
        defaultPersonality: "Collaborative",
        justifications: {
          unitPrice: "our approved procurement budget",
          deliveryDays: "our production planning",
          paymentDays: "our cash-flow cycle",
          contractMonths: "our need for flexibility",
        },
        preferences: {
          unitPrice: { ideal: 30, reservation: 50, weight: 0.45, hard: true },
          deliveryDays: { ideal: 14, reservation: 30, weight: 0.2, hard: true },
          paymentDays: { ideal: 60, reservation: 20, weight: 0.15, hard: false },
          contractMonths: { ideal: 6, reservation: 24, weight: 0.2, hard: false },
        },
      },
      {
        id: "vendor",
        name: "Vendor",
        role: "Supplier",
        description: "Supplies products while maintaining profitable contracts.",
        goal: "Maximize profit and maintain a long-term relationship.",
        objectives: [
          "Maximise the unit price and margin",
          "Secure a long-term contract",
          "Get paid quickly",
          "Keep a realistic production schedule",
        ],
        constraints: [
          "Minimum acceptable price: $30,000 for the order (at least $30.00 per unit)",
          "Production capacity: delivery cannot be faster than 21 days",
          "Delivery timeline must stay realistic",
        ],
        defaultPersonality: "Aggressive",
        justifications: {
          unitPrice: "our production costs and margins",
          deliveryDays: "our production capacity",
          paymentDays: "our working-capital needs",
          contractMonths: "our capacity planning",
        },
        preferences: {
          unitPrice: { ideal: 50, reservation: 30, weight: 0.4, hard: true },
          deliveryDays: { ideal: 45, reservation: 21, weight: 0.15, hard: true },
          paymentDays: { ideal: 15, reservation: 45, weight: 0.2, hard: false },
          contractMonths: { ideal: 24, reservation: 6, weight: 0.25, hard: false },
        },
      },
    ],
  },

  job: {
    id: "job",
    number: "02",
    icon: "💼",
    color: "purple",
    image: "/images/job-offer.png",
    title: "Job Offer Negotiation",
    description: "Discuss salary, benefits, work arrangements and joining terms.",
    context:
      "A software company has selected a candidate for a mid-level engineering role. " +
      "Salary, signing bonus, remote-work days, joining date and annual leave are open for negotiation.",
    constraints: [
      "The role and job level are fixed",
      "All five terms must be agreed together for the offer to be valid",
      "Negotiation must conclude within 10 rounds",
    ],
    maxRounds: 10,
    issues: [
      { id: "baseSalary", label: "Base salary", short: "base salary", unit: "$ / year", min: 50000, max: 120000, step: 1000, format: "money0", clause: "a base salary of {v}" },
      { id: "signingBonus", label: "Signing bonus", short: "signing bonus", unit: "$", min: 0, max: 20000, step: 500, format: "money0", clause: "a signing bonus of {v}" },
      { id: "remoteDays", label: "Remote work", short: "remote work", unit: "days / week", min: 0, max: 5, step: 1, format: "number", suffix: " days/week", clause: "{v} of remote work" },
      { id: "startDays", label: "Joining date", short: "joining date", unit: "days from offer", min: 7, max: 90, step: 1, format: "number", suffix: " days", clause: "a start date {v} after the offer" },
      { id: "leaveDays", label: "Annual leave", short: "annual leave", unit: "days / year", min: 12, max: 30, step: 1, format: "number", suffix: " days", clause: "{v} of annual leave" },
    ],
    agents: [
      {
        id: "candidate",
        name: "Candidate",
        role: "Job Seeker",
        description: "Negotiates an employment package that supports career goals.",
        goal: "Maximize salary, benefits and work flexibility.",
        objectives: [
          "Maximise base salary",
          "Secure a signing bonus",
          "Work remotely most days",
          "Join after serving the notice period",
          "Get generous annual leave",
        ],
        constraints: [
          "Minimum acceptable salary: $75,000 per year",
          "Preferred work model: hybrid or remote",
          "Joining date: cannot start before 30 days (notice period)",
        ],
        defaultPersonality: "Collaborative",
        justifications: {
          baseSalary: "my experience and market rates",
          signingBonus: "the costs of changing jobs",
          remoteDays: "my preferred way of working",
          startDays: "my notice period",
          leaveDays: "work-life balance",
        },
        preferences: {
          baseSalary: { ideal: 100000, reservation: 75000, weight: 0.4, hard: true },
          signingBonus: { ideal: 15000, reservation: 0, weight: 0.1, hard: false },
          remoteDays: { ideal: 4, reservation: 1, weight: 0.2, hard: false },
          startDays: { ideal: 60, reservation: 30, weight: 0.15, hard: true },
          leaveDays: { ideal: 28, reservation: 18, weight: 0.15, hard: false },
        },
      },
      {
        id: "recruiter",
        name: "Recruiter",
        role: "Hiring Manager",
        description: "Hires suitable candidates within company requirements.",
        goal: "Hire the right candidate within the approved budget.",
        objectives: [
          "Stay within the approved salary budget",
          "Keep the signing bonus small",
          "Follow the company's on-site policy",
          "Fill the position quickly",
          "Keep leave in line with other employees",
        ],
        constraints: [
          "Salary budget: at most $92,000 per year",
          "Company policy: signing bonus capped at $10,000; remote work at most 3 days/week",
          "Hiring timeline: the role should be filled within 45 days",
        ],
        defaultPersonality: "Risk-Averse",
        justifications: {
          baseSalary: "our approved salary band",
          signingBonus: "company policy",
          remoteDays: "our hybrid-work policy",
          startDays: "our hiring timeline",
          leaveDays: "fairness to existing staff",
        },
        preferences: {
          baseSalary: { ideal: 70000, reservation: 92000, weight: 0.4, hard: true },
          signingBonus: { ideal: 0, reservation: 10000, weight: 0.1, hard: true },
          remoteDays: { ideal: 1, reservation: 3, weight: 0.15, hard: true },
          startDays: { ideal: 20, reservation: 45, weight: 0.2, hard: false },
          leaveDays: { ideal: 18, reservation: 24, weight: 0.15, hard: false },
        },
      },
    ],
  },

  budget: {
    id: "budget",
    number: "03",
    icon: "👥",
    color: "green",
    image: "/images/budget-allocation.png",
    title: "Project Budget Allocation",
    description: "Allocate limited project funds across competing department needs.",
    context:
      "A $150,000 project budget must be shared between the project office and a department. " +
      "The department's funding, extra staff, delivery deadline, upfront release and review frequency are open.",
    constraints: [
      "Total project budget is fixed at $150,000",
      "All five terms must be agreed together for the allocation to be valid",
      "Negotiation must conclude within 10 rounds",
    ],
    maxRounds: 10,
    issues: [
      { id: "deptBudget", label: "Department allocation", short: "department allocation", unit: "$", min: 40000, max: 120000, step: 1000, format: "money0", clause: "a department allocation of {v}" },
      { id: "teamSize", label: "Additional staff", short: "additional staffing", unit: "FTEs", min: 0, max: 6, step: 1, format: "number", suffix: " FTE", clause: "additional staff of {v}" },
      { id: "deadlineWeeks", label: "Delivery deadline", short: "delivery deadline", unit: "weeks", min: 8, max: 26, step: 1, format: "number", suffix: " weeks", clause: "a deadline of {v}" },
      { id: "upfrontPercent", label: "Funds released upfront", short: "upfront release", unit: "%", min: 20, max: 100, step: 5, format: "percent", clause: "{v} of funds released upfront" },
      { id: "reviewsPerMonth", label: "Progress reviews", short: "review frequency", unit: "per month", min: 1, max: 6, step: 1, format: "number", suffix: " per month", clause: "progress reviews at {v}" },
    ],
    agents: [
      {
        id: "manager",
        name: "Project Manager",
        role: "Budget Coordinator",
        description: "Coordinates teams and keeps spending within budget.",
        goal: "Deliver project objectives within the total budget.",
        objectives: [
          "Keep the department allocation as low as possible",
          "Limit additional headcount",
          "Hold the overall project deadline",
          "Release funds against milestones, not upfront",
          "Maintain frequent progress oversight",
        ],
        constraints: [
          "Total budget limit: the department may receive at most $95,000 of $150,000",
          "Project deadline: department deliverables within 16 weeks",
          "Priority requirements of other teams must stay funded",
        ],
        defaultPersonality: "Collaborative",
        justifications: {
          deptBudget: "the other priorities we must fund",
          teamSize: "our headcount plan",
          deadlineWeeks: "the overall project deadline",
          upfrontPercent: "our need for milestone-based control",
          reviewsPerMonth: "our reporting obligations",
        },
        preferences: {
          deptBudget: { ideal: 65000, reservation: 95000, weight: 0.35, hard: true },
          teamSize: { ideal: 1, reservation: 3, weight: 0.1, hard: false },
          deadlineWeeks: { ideal: 10, reservation: 16, weight: 0.2, hard: true },
          upfrontPercent: { ideal: 30, reservation: 60, weight: 0.15, hard: false },
          reviewsPerMonth: { ideal: 4, reservation: 2, weight: 0.2, hard: false },
        },
      },
      {
        id: "department",
        name: "Department Representative",
        role: "Department Head",
        description: "Represents department needs during budget allocation.",
        goal: "Secure sufficient resources for key department priorities.",
        objectives: [
          "Secure a larger allocation",
          "Add staff to deliver the workload",
          "Have enough time to deliver quality work",
          "Receive funds early to start work",
          "Keep operational autonomy with few reviews",
        ],
        constraints: [
          "Minimum operational resources: at least $75,000",
          "Department deadlines: at least 12 weeks are required",
          "Fair allocation compared with other departments",
        ],
        defaultPersonality: "Risk-Averse",
        justifications: {
          deptBudget: "our minimum operating needs",
          teamSize: "our workload",
          deadlineWeeks: "the effort the work requires",
          upfrontPercent: "our up-front procurement costs",
          reviewsPerMonth: "the time reviews take away from delivery",
        },
        preferences: {
          deptBudget: { ideal: 110000, reservation: 75000, weight: 0.35, hard: true },
          teamSize: { ideal: 5, reservation: 2, weight: 0.15, hard: false },
          deadlineWeeks: { ideal: 22, reservation: 12, weight: 0.2, hard: true },
          upfrontPercent: { ideal: 80, reservation: 40, weight: 0.15, hard: false },
          reviewsPerMonth: { ideal: 1, reservation: 3, weight: 0.15, hard: false },
        },
      },
    ],
  },
};

const SCENARIO_ORDER = ["vendor", "job", "budget"];

function listScenarioIds() {
  return SCENARIO_ORDER.slice();
}

function getScenario(id) {
  return SCENARIOS[id] || null;
}

/** Human-readable walk-away limits derived from the numeric hard constraints. */
function walkAwayLimits(scenario, agent) {
  const { formatValue } = require("./utility");
  const out = [];
  for (const issue of scenario.issues) {
    const pref = agent.preferences[issue.id];
    if (!pref || !pref.hard) continue;
    const higherIsBetter = pref.ideal > pref.reservation;
    out.push(
      `${issue.label} must be ${higherIsBetter ? "at least" : "at most"} ${formatValue(issue, pref.reservation)}`
    );
  }
  return out;
}

/**
 * Client-facing view of a scenario. `revealPrivate` decides whether the numeric
 * private preferences of each agent are included (they are never revealed for
 * the AI opponent in Practice Mode).
 */
function toPublicScenario(scenario, { revealPrivateFor = "all" } = {}) {
  return {
    id: scenario.id,
    number: scenario.number,
    icon: scenario.icon,
    color: scenario.color,
    image: scenario.image,
    title: scenario.title,
    description: scenario.description,
    context: scenario.context,
    constraints: scenario.constraints,
    maxRounds: scenario.maxRounds,
    issues: scenario.issues,
    agents: scenario.agents.map((agent) => {
      const reveal = revealPrivateFor === "all" || revealPrivateFor === agent.id;
      const base = {
        id: agent.id,
        name: agent.name,
        role: agent.role,
        description: agent.description,
        goal: agent.goal,
        objectives: agent.objectives,
        constraints: agent.constraints,
        defaultPersonality: agent.defaultPersonality,
        personality: agent.defaultPersonality,
      };
      if (reveal) {
        base.walkAwayLimits = walkAwayLimits(scenario, agent);
        base.preferences = agent.preferences;
      }
      return base;
    }),
  };
}

module.exports = {
  SCENARIOS,
  listScenarioIds,
  getScenario,
  toPublicScenario,
  walkAwayLimits,
};
