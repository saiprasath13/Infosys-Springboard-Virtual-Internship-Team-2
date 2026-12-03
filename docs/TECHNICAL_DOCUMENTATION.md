# Technical Documentation — Multi-Agent Negotiation Simulator

This document describes the implemented flow for all four tasks:

| Task | Module | Location |
|---|---|---|
| 1 | Scenario & agent configuration | `backend/engine/scenarios.js`, `config.js`, `personalities.js`; UI in `frontend/src/App.jsx` |
| 2 | Orchestrator Agent + LLM reasoning engine + AI-vs-AI loop | `backend/engine/orchestrator.js`, `reasoning.js`, `templates.js`, `sessions.js`, `backend/app.js` |
| 3 | Counteroffer evaluation & concession module | `backend/engine/evaluator.js`, `utility.js` |
| 4 | Negotiation Arena, Practice Mode, deadlock detection & resolution | `frontend/src/Arena.jsx`, `backend/engine/deadlock.js`, `orchestrator.js` |

## 1. Architecture

```
React (Vite) ── Setup pages ─────────────► POST /api/config/validate
     │                                     POST /api/sessions
     └─ Negotiation Arena ───────────────► POST /api/sessions/:id/step | run | human-action
                                                   │
                                      Express API (auth: Firebase ID token)
                                                   │
                       ┌───────────────────────────┴─────────────────────────┐
                       │                  Orchestrator Agent                 │
                       │  turn order · rounds · state · history · outcome    │
                       └───┬───────────────┬──────────────────┬──────────────┘
                           │               │                  │
                 Evaluator (Task 3)  Reasoning engine   Deadlock module (Task 4)
                 decide + concede    (LLM or rules)     detect + mediator ladder
```

Design rule: **decisions are computed, wording is generated.** The evaluator decides
accept / counter / reject and the concession band deterministically; the LLM (Gemini) writes the
message and may re-balance trade-offs *inside* that band. If no LLM is configured, or its output
fails validation, a rule-based composer produces the turn. Consequences: behaviour is auditable,
reproducible, testable offline, and a human's chat message cannot talk an agent into accepting.

## 2. Task 1 — Scenario and agent configuration

**Three templates** (`scenarios.js`): Vendor Pricing, Job Offer, Project Budget Allocation. Each defines
description/context, scenario rules, the negotiable *issues* (id, unit, range, step, format), the
participating agents and, per agent: role, description, goal, objectives, written constraints, default
personality, justifications used in messages, and private numeric preferences per issue:

```
preferences[issue] = { ideal, reservation (walk-away), weight, hard }
```

Weights per agent sum to 1; `hard` marks a walk-away limit that can never be violated in an accepted deal.
Scenario numbers are illustrative simulation values.

**Scenario-to-agent logic** (`config.js`)
- `loadScenarioConfiguration(id)` returns the agents, roles, goals, constraints and default personalities.
- `validateConfiguration(request)` checks scenario, personality per agent, mode, human role (Practice),
  deadlock/round settings, weights and warns about all-Aggressive/all-Risk-Averse setups.
  It returns `{ valid, errors[], warnings[], configuration }`. The `configuration` object is exactly what
  the Orchestrator and agents receive.

**UI flow**: Select Scenario → view participating agents → Configure Personalities (role, goal,
objectives, constraints, walk-away limits shown; reset-to-default) → Review goals & constraints
(+ mode, human role, advanced deadlock settings) → **Start Negotiation** (server-side validation, errors
shown inline) → Arena.

## 3. Task 3 — Counteroffer evaluation and concession module

### Utility model
Per issue the satisfaction is linear from the walk-away value (0) to the ideal (1), clipped to [-1, 1];
agent utility = Σ weight × satisfaction. `0%` = every term at the walk-away limit, `100%` = every term ideal.

### Personality parameters (`personalities.js`)
| Parameter | Aggressive | Collaborative | Risk-Averse |
|---|---|---|---|
| beta (concession curve) | 0.45 | 1 | 1.6 |
| uStart (opening aspiration) | 0.95 | 0.85 | 0.8 |
| uReserve (lowest acceptable) | 0.25 | 0.12 | 0.08 |
| acceptMargin | 0 | 0.04 | 0.07 |
| rejectGap | 0.45 | 0.7 | 0.55 |
| reciprocity | 0.25 | 0.75 | 0.5 |
| minTimeFollow | 0.45 | 0.6 | 0.6 |
| maxStep (largest drop per move) | 0.1 | 0.14 | 0.12 |
| hardSafety (buffer from hard limits) | 0 | 0.03 | 0.1 |
| mediationRelief | 0.2 | 0.35 | 0.45 |
| stanceFlex | 0.6 | 1 | 1.2 |
| finalMargin | 0.1 | 0.05 | 0.03 |

### Decision procedure (`planTurn`)
1. **Time target** `A(t) = uStart − (uStart − uReserve)·t^(1/beta) − stanceShift`, `t = turn / (maxTurns−1)`
   (beta < 1 holds firm and concedes late; beta > 1 concedes early).
2. **Behaviour-dependent concession**: `drop = (1−r)·timeDrop + r·opponentConcession`, bounded to
   `[minTimeFollow·timeDrop, maxStep]`; `nextTarget = max(uReserve, previousTarget − drop)`.
   `opponentConcession` is how much better the other side's latest offer is for me than their previous one.
3. **Evaluate the incoming offer** (utility + hard-limit check), then:
   - **REJECT** if it breaks a hard limit, or its value is more than `rejectGap` below `nextTarget`.
     A rejection concedes nothing in response; only slow time-drift moves the standing position, and the
     rejected side is told which limit was violated (the proposer fixes that issue first).
   - **ACCEPT** if value ≥ `max(uReserve, nextTarget − acceptMargin)` and the safety buffer is respected.
     On the last allowed turn any deal ≥ `uReserve` that respects hard limits is accepted.
   - **COUNTER** otherwise.
4. **Building a counteroffer**: move from the agent's standing offer towards the other side's offer until
   the agent's utility equals `nextTarget`. Issues the agent values least are conceded first (logrolling);
   hard limits are never crossed; rounding is repaired so the agent never drops below its own walk-away level.
5. **Opening/revised offers** use the same machinery (anchor at `uStart`, then concede towards its own limits).

Every turn records: incoming value, target, accept threshold, reject floor, concession (time-based +
reciprocal), violated limits and a plain-English explanation — shown in the Arena under “Why this move?”.

## 4. Task 2 — Orchestrator, reasoning engine, AI-vs-AI loop

### Orchestrator (`orchestrator.js`)
- Turn order = scenario agent order, round-robin; round = every agent has acted once; `maxTurns = maxRounds × agents`.
- State: pending offer (+ who accepted it), each agent's standing offer, aspiration, concessions and
  memory, history, per-turn series, phase, deadlock status, resolution ladder state, outcome.
- A deal exists when every party except the proposer has accepted the pending offer (works for N ≥ 2 agents;
  verified with a three-party test).
- Per-session work is serialised (`exclusive`), so concurrent requests never interleave turns.
- Final outcomes: `agreed` (terms, satisfaction per party, balance gap, rounds, how it was reached) or
  `breakdown` (reason).

### Agent turn pipeline
`Turn management → context & history → evaluation (Task 3) → LLM reasoning / rule-based composer →
offer generation → validation → commit → deadlock check → next turn → final outcome`

### LLM reasoning engine (`reasoning.js`)
Each turn the prompt contains: persona/personality and tone, primary goal and objectives, role,
written constraints and private walk-away limits, the negotiable issues, the **complete conversation
history**, the current state (round, phase, deadlock status, pending and standing offers), the evaluator's
binding decision and concession band. Output is JSON `{message, offer, rationale}`.

Validation before anything is used: JSON shape; no claim of acceptance unless the decision is ACCEPT; terms
numeric for every issue, snapped to the issue step, no hard-limit violation, own utility within
`[target − 0.04, target + 0.02]`; the message must quote at least half of the final numbers. Any failure,
timeout or API error falls back to the rule-based composer and the reason is stored (`fallbackReason`).
Text coming from the other party is labelled untrusted in the prompt.

`GeminiClient` (`backend/llm/gemini.js`) uses `@google/genai` with `responseMimeType: application/json`;
model name via `GEMINI_MODEL`.

### Rule-based composer (`templates.js`)
Builds messages from decision, personality, role justifications, the other side's movement
("you moved on delivery"), violated limits, concession size, response length/style preferences, and
avoids reusing phrases the agent already used.

## 5. Task 4 — Arena, Practice Mode, deadlock handling

### Negotiation Arena (`Arena.jsx`)
Chat-style transcript with: agent identity and personality; badge per move (Offer, Counteroffer,
Accepted, Rejected, Final offer, Mediator notes); offer tables with ▲/▼ changes versus that agent's previous
offer and per-party satisfaction; collapsible reasoning; “Now speaking” + typing indicator; round bar;
**stance indicators** per stakeholder (label, own-offer satisfaction, flexibility, concession totals);
convergence chart; key metrics (gap, offers, counters, rejections, offer on the table); deadlock monitor
with stall score, each condition's progress, reason text and the four-step resolution ladder; outcome card
with download of the transcript. Every update comes from the server state after each turn. AI-vs-AI controls:
play/pause, next turn, finish now, speed.

### Practice Mode
The user chooses a role; the AI plays the rest. The input panel has number + slider per term (own ideal and
walk-away limit shown, live “worth to you” score, warnings if you break your own limit), optional message,
and Send offer / counteroffer, Accept, Reject. Inputs are validated server-side (all terms, numeric, range,
snapped to step). The AI's response is produced by the same pipeline: it evaluates the human's actual terms,
reciprocates the human's concessions, remembers previous rounds and uses its role, goals, constraints and
personality. The AI opponent's private numeric preferences are never sent to the browser in this mode.

### Deadlock detection (`deadlock.js`), configurable in the Review page
| Condition (default) | Meaning |
|---|---|
| noChange (3 rounds) | no agent changed its offer by more than `changeEpsilon` for N complete rounds |
| repeatedReject (3) | the same proposer's similar proposals (within `similarityThreshold`) were rejected K times in a row |
| samePositions (2) | agents keep returning to positions they already held |
| maxRounds | the negotiation exceeded the maximum rounds |

Output: `status` = none / warning (≥ 66 % of a threshold) / deadlock, `stallScore` 0–1, `reasons`, per-condition progress.

### Resolution ladder (orchestrator)
1. **Mediator compromise** — Nash-bargaining proposal inside everybody's hard limits; each agent judges it
   with a personality-dependent relief. (If no feasible compromise exists this step is skipped and recorded.)
2. **Stance revision** — each agent lowers its aspiration (`stanceFlex`) and must make a meaningful move
   within the window; if both sides move again the mediation is closed (“progress resumed”).
3. **Final round** — best-and-final offers; the other side may only accept or reject; a second rejection ends it.
4. **Breakdown** — declared with a reason; the transcript is saved to Reports.

The mediator in the simulator is an impartial facilitator that can see the configured preference models.

## 6. API (all `/api` routes except `health` and `scenarios` require a Firebase ID token)

| Method & path | Purpose |
|---|---|
| `GET /api/health` | engine in use (`llm` / `rule-based`) |
| `GET /api/scenarios` | the three templates, personalities, default settings |
| `POST /api/config/validate` | validate a configuration |
| `POST /api/sessions` | create a session (Practice: AI opening is played first) |
| `GET /api/sessions/:id` | full state |
| `POST /api/sessions/:id/step` | play one AI turn |
| `POST /api/sessions/:id/run` | play until the outcome |
| `POST /api/sessions/:id/human-action` | `{action: offer|accept|reject, offer?, message?}` then AI replies |
| `GET /api/sessions/:id/transcript?format=md|json` | transcript |

Sessions belong to the user that created them and are kept in memory for 2 hours.

## 6b. Sentiment tracking, post-interaction summary and analytics

```
Orchestrator.commitTurn ──► SentimentTracker.recordTurn   (emotion + stance of the agent that just acted)
Orchestrator.finish     ──► SentimentTracker.recordOutcome (final emotional state of every participant)
Orchestrator.finalizeIfDone ──► SummaryAgent.generate     (rule-based facts, optional LLM narrative)
                           └──► onFinish ──► HistoryStore.add(toHistoryRecord(...)) ──► computeAnalytics()
```

**Sentiment (`engine/sentiment.js`).** Labels: Neutral, Interested, Confident, Frustrated, Disappointed. The classifier is
deterministic and every label carries its reasons. Inputs: decision, incoming-offer utility vs the agent's target, whether the
other side is moving, concession size, rejection streak, deadlock status, phase, and (for human / LLM messages) a keyword lexicon.
Stance per turn: opening · softened · hardened · steady · agreed · final. `journey()` gives per-participant points, per-round
values, round-to-round transitions and a summary; in Practice Mode the AI's numbers are removed until the session ends.

**Summary (`engine/summary.js`).** Outcome, key events, Resolution Quality Score, per-agent strengths / weaknesses /
recommendations, sentiment journey. Score (0-100) = goal achievement 35 (mean and weakest side's share of the ideal outcome) +
agreement status 25 (direct 100 %, mediator 72 %, stance revision 52 %, final round 36 %) + concession quality 20 (balance 60 % and
reciprocity 40 %; halved without a deal) + effectiveness 20 (speed 40 %, joint value 35 %, deadlock handling 25 %). Grades: Excellent ≥ 85,
Good ≥ 70, Fair ≥ 50, Poor ≥ 30, Failed. An LLM, if configured, only writes the narrative paragraph; invalid output or errors fall back to the rule-based text.

**Analytics (`engine/analytics.js`, `engine/history.js`).** Every finished session becomes a compact record (≈3 KB). `computeAnalytics`
returns overview (agreement rate, unsuccessful count, rounds, scores), breakdowns by scenario / mode / pairing / resolution path, agent
performance by personality and by role, human-vs-AI comparison, concession series by round, efficiency (histogram + trend), deadlock
triggers and repeated failure patterns with advice, ranked challenges and a session comparison list.

| Added endpoint | Notes |
|---|---|
| `GET /api/sessions/:id/summary` · `/sentiment` | owner only; summary returns 409 until the negotiation has ended |
| `GET /api/analytics` | filters `scenarioId`, `mode`, `origin`, `limit`; unknown values are ignored |
| `GET /api/analytics/sessions`, `/sessions/:id` | stored records, owner only |
| `POST /api/analytics/batch` | ≤ 60 simulated sessions (AI vs AI + scripted-human Practice) with the rule-based engine |
| `DELETE /api/analytics[?origin=batch]` | clears history |

Frontend: `Summary.jsx` + `SentimentTimeline.jsx` (summary and timeline, used in the Arena and in Reports), `Analytics.jsx` (dashboard,
dependency-free SVG charts), `Settings.jsx` + `preferences.js` (auto-saving settings that pre-fill the Review page and the Arena).

## 7. Known limitations (stated honestly)
- The live Gemini call could not be exercised in the development sandbox (no API key / outbound access).
  The LLM path is verified with a mock model (prompt contents, validation, every fallback path). Please run
  one session with your key and check `engine: llm` in `/api/health`.
- Sessions live in server memory: a server restart (e.g. Render free tier sleeping) ends running sessions.
- Scenario numbers are illustrative; adjust the preference tables in `scenarios.js` to taste.
- No video recording is included; screenshots are in `docs/screenshots`.
