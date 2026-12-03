# Integration & Team Coordination Plan

This file is the single place that shows how the modules fit together, who owns what, and what has to be true before the
demonstration. Names are left blank on purpose — fill in your team's names.

## 1. Architecture review — what existed and what was integrated

| Module | State at the start | State now | Where |
|---|---|---|---|
| Scenario & agent configuration | done | unchanged | `engine/scenarios.js`, `config.js`, `personalities.js` |
| Orchestrator (turns, rounds, state) | done | now calls sentiment tracking per turn, deadlock-event capture, summary generation and the analytics hook on finish | `engine/orchestrator.js` |
| Agent Reasoning (LLM + rule-based) | done | unchanged (the summary agent reuses the same LLM client) | `engine/reasoning.js`, `llm/gemini.js` |
| Counteroffer Evaluation / concessions | done | unchanged; its metrics feed sentiment and the summary | `engine/evaluator.js`, `utility.js` |
| Deadlock Detection + resolution ladder | done | unchanged; its triggers are now recorded per session and aggregated in analytics | `engine/deadlock.js` |
| **Sentiment Tracking** | missing | **new** | `engine/sentiment.js`, `SentimentTimeline.jsx` |
| **Post-Interaction Summary Agent** | missing (reports only stored the chat) | **new** | `engine/summary.js`, `Summary.jsx` |
| **Performance Analytics backend** | missing | **new** | `engine/analytics.js`, `engine/history.js`, `app.js` |
| **Performance Analytics dashboard** | missing | **new** | `Analytics.jsx` |
| Settings / Reports pages | placeholders ("coming soon") | **rebuilt** | `Settings.jsx`, `Reports.jsx`, `preferences.js` |

## 2. Data flow

```
Frontend (React)                          Backend (Express)
────────────────                          ─────────────────
Review & Start ──POST /api/sessions────►  Orchestrator ◄── ReasoningEngine (Gemini / rules) ── Evaluator
Arena ─────────POST /step | /run | /human-action ►  commitTurn ─► SentimentTracker ─► DeadlockMonitor
   ▲                                          │ finish
   │  state { turns, sentiment, summary }     ▼
   └──────────────────────────────────  SummaryAgent ─► HistoryStore ─► computeAnalytics
Reports  (localStorage: transcript + summary)            ▲
Analytics ─────GET /api/analytics─────────────────────────┘
```

Contract rules the frontend relies on:
1. Every response that contains `state` also contains `state.sentiment`; `state.summary` is `null` until the negotiation ends and is
   present in the response of the final turn.
2. In Practice Mode the AI's private numbers (`standingUtility`, `target`, `delta`) are `null` until the session is over.
3. `GET /api/sessions/:id/summary` returns 409 while running, 403 for another user's session, 404 for unknown ids.
4. All analytics endpoints are per user (Firebase uid) and never expose another user's sessions.

## 3. Work breakdown and ownership

| # | Work package | Owner | Depends on | Status | Acceptance check |
|---|---|---|---|---|---|
| 1 | Sentiment tracking + timeline | _name_ | Orchestrator | Done | `test/sentiment.test.js`; screenshots 23, 25 |
| 2 | Post-Interaction Summary Agent + scoring | _name_ | 1, Evaluator | Done | `test/summary.test.js`; screenshot 24, 27 |
| 3 | Analytics backend + history store | _name_ | 2 | Done | `test/analytics.test.js`; IC-12…IC-14 |
| 4 | Analytics dashboard | _name_ | 3 | Done | screenshots 21, 22 |
| 5 | Settings page + preferences | _name_ | – | Done | screenshot 20; defaults reach the Review page |
| 6 | Reports page with summaries | _name_ | 2 | Done | screenshots 26 |
| 7 | End-to-end testing and evidence | _name_ | 1-6 | Done | `docs/test-results/e2e-test-report.md` |
| 8 | Demonstration rehearsal | _all_ | 1-7 | **To do** | follow `DEMO_SCRIPT.md` once on the deployed build |

Suggested rhythm for the last days: one integration owner merges, everyone else works on their package behind the API contract above;
run `npm test` and `npm run report:e2e` before every merge (both finish in under a minute).

## 4. Pre-demo checklist
- [ ] `cd backend && npm test` → 115 passing
- [ ] `cd backend && npm run report:e2e` → "integration checks 14/14"
- [ ] `cd frontend && npm run build` succeeds (not runnable in the review sandbox — run it on your machine)
- [ ] Backend deployed with `GEMINI_API_KEY` set; `/api/health` shows `"engine":"llm"` (or accept the rule-based engine)
- [ ] `HISTORY_FILE` points at persistent storage if the dashboard must survive a redeploy
- [ ] Firebase login works on the deployed URL (not testable in the sandbox)
- [ ] Open the Analytics page and press **Run demo batch** so the dashboard has data
- [ ] **Security:** the zip that was shared contains `backend/.env` and `backend/firebase-service-account.json`. They are git-ignored, but if the zip
      left your team, rotate the Gemini key and the Firebase service-account key.
