# End-to-End Test Report

Generated 2026-11-26T19:32:17.799Z on Node v22.23.5 by `npm run report:e2e`. Every figure below was produced by running the engine and the HTTP API when the report was generated.

## 1. Result at a glance

| Area | Result |
|---|---|
| Automated test files | 11 files, **115 / 115 tests passing** (0 failing) |
| Simulation Mode (AI vs AI) | 27 runs (3 scenarios × 9 personality pairings): 27 agreements, 0 without agreement |
| Practice Mode (Human vs AI) | 15 runs (3 scenarios × 5 scripted human strategies): 6 agreements, 9 breakdowns, 0 unfinished |
| Integration checks | **14 / 14** passed over 42 completed sessions |
| HTTP contract checks | 12 / 12 |
| Edge cases | 11 / 11 |

### Automated test files

| File | Tests | Pass | Fail |
|---|---|---|---|
| analytics.test.js | 10 | 10 | 0 |
| api.test.js | 5 | 5 | 0 |
| deadlock.test.js | 11 | 11 | 0 |
| e2e.test.js | 9 | 9 | 0 |
| evaluator.test.js | 11 | 11 | 0 |
| orchestrator.test.js | 12 | 12 | 0 |
| practice.test.js | 22 | 22 | 0 |
| reasoning.test.js | 7 | 7 | 0 |
| scenarios.test.js | 9 | 9 | 0 |
| sentiment.test.js | 8 | 8 | 0 |
| summary.test.js | 11 | 11 | 0 |

Raw output: `e2e-test-output.txt`.

## 2. Integration checks

| ID | Modules | Check | Result | Evidence |
|---|---|---|---|---|
| IC-01 | Orchestrator → Summary Agent | every finished session has an automatically generated summary | ✅ 42/42 | 42 sessions (27 simulation + 15 practice) |
| IC-02 | Orchestrator → Summary Agent | summary outcome equals the orchestrator outcome (status, rounds, utilities) | ✅ 42/42 | compared field by field |
| IC-03 | Agent Reasoning → Sentiment Tracking | every reasoned agent turn produced exactly one sentiment point | ✅ 588/588 | 588 agent turns, 588 sentiment points |
| IC-04 | Counteroffer Evaluation → Sentiment | sentiment points carry the same decision as the evaluated turn | ✅ 588/588 | turn number and decision compared |
| IC-05 | Deadlock Detection → Summary | sessions with a mediator step list the deadlock trigger in the summary (and vice versa) | ✅ 42/42 | 28 sessions had a deadlock event |
| IC-06 | Resolution Scoring | score is within 0-100, components add up (±1) and the grade matches | ✅ 42/42 | weights goal 35 / agreement 25 / concessions 20 / effectiveness 20 |
| IC-07 | Resolution Scoring | agreed sessions never score below the no-agreement sessions of the same scenario | ✅ 3/3 | compared per scenario (failures score < 30) |
| IC-08 | Sentiment Tracking | every participant starts with a sentiment, ends with a final state and only uses the 5 allowed labels | ✅ 42/42 | labels: Neutral, Interested, Confident, Frustrated, Disappointed |
| IC-09 | Sentiment Tracking | round-to-round transitions recorded (n rounds → n-1 transitions) for every participant | ✅ 42/42 |  |
| IC-10 | Summary content | every agent has ≥1 strength, ≥1 weakness and ≥2 recommendations | ✅ 42/42 |  |
| IC-11 | Practice Mode privacy | AI opponent's numbers are hidden in the sentiment output while the session runs and revealed at the end | ✅ 3/3 | one practice session per scenario |
| IC-12 | Performance Analytics | totals, agreement rate and unsuccessful count equal an independent recount of the raw sessions | ✅ 4/4 | 42 sessions, 33 agreements, 9 without agreement |
| IC-13 | Performance Analytics | average rounds and the rounds histogram equal an independent recount | ✅ 2/2 | average 7.24 rounds |
| IC-14 | Performance Analytics | deadlock trigger counts equal an independent recount | ✅ 3/3 | {"repeatedReject":25,"samePositions":2,"noChange":1} |

## 3. Simulation Mode — AI vs AI

| Scenario | Personalities | Outcome | Rounds | Closed | Score | Goal / Agreement / Concessions / Effectiveness | Deadlock trigger | Sentiment journey |
|---|---|---|---|---|---|---|---|---|
| vendor | Aggressive vs Aggressive | agreed | 10 | after both sides revised their stance | 64 (Fair) | 25.1 / 13 / 19.1 / 6.8 | repeatedReject | Confident→Interested (5 shifts) | Disappointed→Interested (2 shifts) |
| vendor | Aggressive vs Collaborative | agreed | 8 | after the mediator's compromise | 64 (Fair) | 20.3 / 18 / 16.3 / 9.4 | repeatedReject | Confident→Confident (5 shifts) | Disappointed→Disappointed (3 shifts) |
| vendor | Aggressive vs Risk-Averse | agreed | 8 | after the mediator's compromise | 63 (Fair) | 19.3 / 18 / 16.6 / 9.3 | repeatedReject | Confident→Confident (5 shifts) | Disappointed→Disappointed (3 shifts) |
| vendor | Collaborative vs Aggressive | agreed | 8 | after the mediator's compromise | 65 (Fair) | 22.6 / 18 / 14.8 / 9.5 | repeatedReject | Confident→Interested (3 shifts) | Disappointed→Confident (5 shifts) |
| vendor | Collaborative vs Collaborative | agreed | 6 | directly between the parties | 81 (Good) | 24.8 / 25 / 19.1 / 12 | – | Confident→Interested (2 shifts) | Disappointed→Interested (1 shifts) |
| vendor | Collaborative vs Risk-Averse | agreed | 5 | directly between the parties | 80 (Good) | 23.1 / 25 / 18.8 / 12.8 | – | Confident→Interested (2 shifts) | Disappointed→Interested (1 shifts) |
| vendor | Risk-Averse vs Aggressive | agreed | 7 | after the mediator's compromise | 63 (Fair) | 20 / 18 / 14.3 / 10.3 | repeatedReject | Confident→Disappointed (4 shifts) | Disappointed→Confident (5 shifts) |
| vendor | Risk-Averse vs Collaborative | agreed | 5 | directly between the parties | 82 (Good) | 24.1 / 25 / 19.6 / 12.9 | – | Confident→Interested (2 shifts) | Disappointed→Confident (2 shifts) |
| vendor | Risk-Averse vs Risk-Averse | agreed | 4 | directly between the parties | 80 (Good) | 25.6 / 25 / 15.8 / 13.7 | – | Confident→Interested (2 shifts) | Disappointed→Interested (1 shifts) |
| job | Aggressive vs Aggressive | agreed | 10 | after both sides revised their stance | 56 (Fair) | 18.4 / 13 / 18.3 / 6.2 | repeatedReject | Confident→Interested (6 shifts) | Disappointed→Interested (2 shifts) |
| job | Aggressive vs Collaborative | agreed | 9 | after both sides revised their stance | 52 (Fair) | 15 / 13 / 16.8 / 6.9 | repeatedReject | Confident→Interested (3 shifts) | Disappointed→Disappointed (3 shifts) |
| job | Aggressive vs Risk-Averse | agreed | 8 | after both sides revised their stance | 52 (Fair) | 13.4 / 13 / 17.7 / 7.6 | repeatedReject | Confident→Confident (6 shifts) | Disappointed→Disappointed (3 shifts) |
| job | Collaborative vs Aggressive | agreed | 8 | after both sides revised their stance | 56 (Fair) | 19.1 / 13 / 15.6 / 8.1 | repeatedReject | Confident→Disappointed (4 shifts) | Disappointed→Confident (6 shifts) |
| job | Collaborative vs Collaborative | agreed | 7 | directly between the parties | 74 (Good) | 19.6 / 25 / 18.5 / 10.6 | – | Confident→Interested (2 shifts) | Disappointed→Interested (2 shifts) |
| job | Collaborative vs Risk-Averse | agreed | 7 | directly between the parties | 71 (Good) | 18 / 25 / 17.6 / 10.6 | – | Confident→Interested (3 shifts) | Disappointed→Interested (2 shifts) |
| job | Risk-Averse vs Aggressive | agreed | 8 | after the mediator's compromise | 60 (Fair) | 18.3 / 18 / 14.3 / 9.2 | repeatedReject | Confident→Disappointed (4 shifts) | Disappointed→Confident (5 shifts) |
| job | Risk-Averse vs Collaborative | agreed | 6 | directly between the parties | 74 (Good) | 19.4 / 25 / 18.5 / 11.5 | – | Confident→Interested (2 shifts) | Disappointed→Interested (1 shifts) |
| job | Risk-Averse vs Risk-Averse | agreed | 5 | directly between the parties | 72 (Good) | 19.5 / 25 / 15.6 / 12.3 | – | Confident→Interested (3 shifts) | Disappointed→Interested (1 shifts) |
| budget | Aggressive vs Aggressive | agreed | 12 | in the final round | 46 (Poor) | 15.6 / 9 / 17.2 / 3.9 | repeatedReject | Confident→Interested (8 shifts) | Disappointed→Interested (4 shifts) |
| budget | Aggressive vs Collaborative | agreed | 10 | after both sides revised their stance | 47 (Poor) | 13.1 / 13 / 15.3 / 5.8 | repeatedReject | Confident→Interested (5 shifts) | Disappointed→Disappointed (4 shifts) |
| budget | Aggressive vs Risk-Averse | agreed | 8 | after both sides revised their stance | 48 (Poor) | 12.7 / 13 / 15 / 7.5 | repeatedReject | Confident→Confident (6 shifts) | Disappointed→Disappointed (3 shifts) |
| budget | Collaborative vs Aggressive | agreed | 10 | after both sides revised their stance | 47 (Poor) | 12 / 13 / 16.5 / 5.6 | repeatedReject | Confident→Disappointed (6 shifts) | Disappointed→Interested (2 shifts) |
| budget | Collaborative vs Collaborative | agreed | 4 | after the mediator's compromise | 63 (Fair) | 16.4 / 18 / 17.2 / 11.6 | repeatedReject | Confident→Interested (2 shifts) | Disappointed→Interested (2 shifts) |
| budget | Collaborative vs Risk-Averse | agreed | 4 | after the mediator's compromise | 65 (Fair) | 16 / 18 / 19.2 / 11.6 | repeatedReject | Confident→Interested (2 shifts) | Disappointed→Disappointed (2 shifts) |
| budget | Risk-Averse vs Aggressive | agreed | 9 | after both sides revised their stance | 43 (Poor) | 10.9 / 13 / 12.6 / 6.4 | repeatedReject | Confident→Disappointed (4 shifts) | Disappointed→Interested (4 shifts) |
| budget | Risk-Averse vs Collaborative | agreed | 5 | after the mediator's compromise | 58 (Fair) | 17.3 / 18 / 11.5 / 10.9 | repeatedReject | Confident→Interested (3 shifts) | Disappointed→Interested (2 shifts) |
| budget | Risk-Averse vs Risk-Averse | agreed | 7 | directly between the parties | 68 (Fair) | 15.7 / 25 / 17.5 / 10.1 | – | Confident→Interested (4 shifts) | Disappointed→Interested (4 shifts) |

## 4. Practice Mode — Human vs AI

The human side is played by scripted strategies (see `engine/practice-bots.js`); the AI opponent is Collaborative.

| Scenario | Human strategy | Outcome | Rounds | Score | Human goal | Human weaknesses reported | Sentiment journey |
|---|---|---|---|---|---|---|---|
| vendor | cooperative | agreed | 3 | 70 (Good) | 24% | Accepted a deal beyond its own walk-away limit; Conceded too much too early | Human: Confident→Disappointed | AI: Disappointed→Confident |
| vendor | aggressive | breakdown | 8 | 5 (Failed) | 0% | No deal reached; Proposals outside the other side's limits; Repeated the same offer; Rarely reciprocated | Human: Confident→Disappointed | AI: Disappointed→Frustrated |
| vendor | unreasonable | breakdown | 8 | 3 (Failed) | 0% | No deal reached; Proposals outside the other side's limits; Repeated the same offer; Rarely reciprocated | Human: Confident→Disappointed | AI: Disappointed→Frustrated |
| vendor | changing | agreed | 5 | 73 (Good) | 31% | Accepted a deal beyond its own walk-away limit; Proposals outside the other side's limits; Repeated the same offer | Human: Confident→Interested | AI: Disappointed→Interested |
| vendor | oscillating | breakdown | 10 | 8 (Failed) | 0% | No deal reached; Proposals outside the other side's limits | Human: Confident→Disappointed | AI: Disappointed→Frustrated |
| job | cooperative | agreed | 5 | 71 (Good) | 23% | Low goal achievement; Conceded too much too early; Repeated the same offer | Human: Confident→Disappointed | AI: Disappointed→Confident |
| job | aggressive | breakdown | 8 | 5 (Failed) | 0% | No deal reached; Proposals outside the other side's limits; Repeated the same offer; Rarely reciprocated | Human: Confident→Disappointed | AI: Disappointed→Frustrated |
| job | unreasonable | breakdown | 8 | 3 (Failed) | 0% | No deal reached; Proposals outside the other side's limits; Repeated the same offer; Rarely reciprocated | Human: Confident→Disappointed | AI: Disappointed→Frustrated |
| job | changing | agreed | 9 | 63 (Fair) | 37% | Conceded too much too early; Proposals outside the other side's limits; Repeated the same offer; Needed outside help to close | Human: Confident→Interested | AI: Disappointed→Interested |
| job | oscillating | breakdown | 10 | 10 (Failed) | 0% | No deal reached; Proposals outside the other side's limits | Human: Confident→Disappointed | AI: Disappointed→Frustrated |
| budget | cooperative | agreed | 3 | 57 (Fair) | 0% | Accepted a deal beyond its own walk-away limit; Conceded too much too early | Human: Confident→Disappointed | AI: Disappointed→Confident |
| budget | aggressive | breakdown | 8 | 3 (Failed) | 0% | No deal reached; Proposals outside the other side's limits; Repeated the same offer; Rarely reciprocated | Human: Confident→Disappointed | AI: Disappointed→Frustrated |
| budget | unreasonable | breakdown | 8 | 3 (Failed) | 0% | No deal reached; Proposals outside the other side's limits; Repeated the same offer; Rarely reciprocated | Human: Confident→Disappointed | AI: Disappointed→Frustrated |
| budget | changing | agreed | 5 | 58 (Fair) | 3% | Accepted a deal beyond its own walk-away limit; Proposals outside the other side's limits; Repeated the same offer | Human: Confident→Disappointed | AI: Disappointed→Interested |
| budget | oscillating | breakdown | 8 | 6 (Failed) | 0% | No deal reached; Proposals outside the other side's limits; Repeated the same offer | Human: Confident→Disappointed | AI: Disappointed→Frustrated |

## 5. HTTP contract (what the React frontend calls)

| Request | Expected | Got | |
|---|---|---|---|
| POST /api/sessions | 200 | 200 | ✅ |
| GET /api/sessions/:id/summary (still running) | 409 | 409 | ✅ |
| POST /api/sessions/:id/run | 200 | 200 | ✅ |
| GET /api/sessions/:id/summary (finished) | 200 | 200 | ✅ |
| GET /api/sessions/:id/sentiment | 200 | 200 | ✅ |
| GET /api/analytics | 200 | 200 | ✅ |
| GET /api/analytics/sessions/:id | 200 | 200 | ✅ |
| GET /api/analytics (no login) | 401 | 401 | ✅ |
| GET /api/sessions/:id/summary (other user) | 403 | 403 | ✅ |
| GET /api/analytics/sessions/:id (other user) | 404 | 404 | ✅ |
| POST /api/analytics/batch | 200 | 200 | ✅ |
| DELETE /api/analytics?origin=batch | 200 | 200 | ✅ |

## 6. Edge cases

| Case | Observed | |
|---|---|---|
| Round limit of 2 (Aggressive vs Aggressive) | agreed after 3 round(s), score 52 | ✅ |
| Deadlock detection and resolution switched off | breakdown; deadlock events in summary: 0 | ✅ |
| No zone of agreement (buyer max $28 < vendor min $30) | breakdown; score 12 (Failed); final sentiments Frustrated, Frustrated; triggers repeatedReject | ✅ |
| Practice: human accepts the AI's very first offer | agreed in 1 round(s); agreement points 25/25; human final sentiment Disappointed | ✅ |
| Practice: aggressive human rejects mediator and final offers | breakdown; No deal reached; Proposals outside the other side's limits; Repeated the same offer; Rarely reciprocated | ✅ |
| Three-party negotiation | agreed; summary agents 3; sentiment participants 3 | ✅ |
| LLM returns a malformed or failing summary | narrative source: rule-based / rule-based (falls back to rule-based) | ✅ |
| Practice: the human's opening offer is so favourable to the AI that it accepts at once | agreed in 1 round(s); summary present: true; human goal 0% | ✅ |
| Analytics with no sessions | empty=true | ✅ |
| Analytics with a single session | agreement rate 1 | ✅ |
| Corrupt analytics history file | server starts with 0 records | ✅ |

## 7. Analytics computed from these 42 sessions

| Metric | Value |
|---|---|
| Agreement rate | 79% (33 agreements, 9 unsuccessful) |
| Average rounds | 7.2 (6.9 to reach agreement) |
| Average resolution score | 50.8 |
| Closed without a mediator | 33% |

| Personality | Sessions | Agreement | Avg goal achievement | Avg total concession |
|---|---|---|---|---|
| Aggressive | 18 | 100% | 48% | 45% |
| Collaborative | 33 | 73% | 27% | 45% |
| Risk-Averse | 18 | 100% | 27% | 41% |

Deadlock triggers: Similar proposals rejected repeatedly ×25; Agents returning to earlier positions ×2; No meaningful change in offers ×1.

Most frequent patterns: Repeated rejections (25); Offers outside the other side's limits (23); Mediator needed to close (19); One-sided concessions (11); Concessions only late in the session (5).

Challenges reported: 9 of 42 negotiations ended without agreement; Hardest pairing: Human vs Collaborative; Most common deadlock trigger: Similar proposals rejected repeatedly; Most frequent pattern: Repeated rejections; Collaborative agents achieve the least; Many deals need the mediator.

Sentiment labels over all 672 recorded points: Confident 97, Disappointed 218, Interested 227, Frustrated 115, Neutral 15.
