# Multi-Agent Negotiation Simulator

AI agents negotiate on your behalf — or against you. Pick a scenario, give each agent a personality, then
watch an AI-vs-AI negotiation in the **Negotiation Arena** or step in yourself in **Practice Mode**.

**Scenarios:** Vendor Pricing · Job Offer · Project Budget Allocation
**Personalities:** Aggressive · Collaborative · Risk-Averse

## What is implemented (all tasks)

| Task | What you get |
|---|---|
| 1 · Scenario & agent configuration | 3 fully configured templates (roles, goals, objectives, constraints, numeric preferences), personality selection, server-side validation, review page, *Start Negotiation* |
| 2 · Orchestrator + LLM reasoning | Turn/round management, full state & history, Gemini-powered reasoning with strict validation and a rule-based fallback, AI-vs-AI loop to a final outcome |
| 3 · Counteroffer evaluation | Utility model, accept / counter / reject decisions, time- and behaviour-dependent concessions per personality, explanations for every move |
| 4 · Arena, Practice Mode, deadlock | Live chat-style arena with stance indicators, metrics, convergence chart; human offer/counter/accept/reject interface; configurable deadlock detection with a 4-step resolution ladder |
| 5 · Sentiment Tracking | Emotional state (Neutral · Interested · Confident · Frustrated · Disappointed) and negotiating stance of every participant per turn and per round, a live panel in the arena and a **Sentiment Journey Timeline** in the summary |
| 6 · Post-Interaction Summary Agent | Generated automatically when a negotiation ends: outcome (Agreement / No Agreement), key events, **Resolution Quality Score** (0-100), strengths, weaknesses and personalised recommendations for every agent |
| 7 · Performance Analytics (backend + dashboard) | Completed sessions are stored per user; `/api/analytics` returns agreement rates, goal achievement, concession patterns by round, efficiency, deadlock triggers, repeated failure patterns and session comparisons; the **Analytics** page charts all of it |
| 8 · Settings & Reports | Clean auto-saving settings page (agent tone, negotiation defaults, deadlock thresholds, arena options, data) and a Reports page that stores every summary |
| 9 · End-to-end testing | 115 automated tests plus a generated evidence report: [`docs/test-results/e2e-test-report.md`](docs/test-results/e2e-test-report.md) |

Documentation: [`docs/TECHNICAL_DOCUMENTATION.md`](docs/TECHNICAL_DOCUMENTATION.md) ·
Integration & team plan: [`docs/INTEGRATION_AND_TEAM_PLAN.md`](docs/INTEGRATION_AND_TEAM_PLAN.md) ·
Demo script: [`docs/DEMO_SCRIPT.md`](docs/DEMO_SCRIPT.md) ·
Test results: [`docs/TEST_REPORT.md`](docs/TEST_REPORT.md) ·
Transcripts: [`docs/transcripts`](docs/transcripts) · Screenshots: [`docs/screenshots`](docs/screenshots)

## Project structure
```
backend/
  app.js, server.js         Express API, Firebase auth, optional Gemini
  engine/                   scenarios, config, personalities, evaluator, orchestrator,
                            reasoning (LLM), templates (fallback), deadlock, sessions,
                            sentiment (tracking), summary (Post-Interaction Summary Agent),
                            analytics + history (Performance Analytics), practice-bots (scripted humans)
  llm/gemini.js             Gemini adapter
  test/                     115 automated tests (incl. e2e.test.js through the HTTP API)
  scripts/generate-reports.js   regenerates docs/test-results and docs/transcripts
  scripts/generate-e2e-report.js  runs every test + 42 sessions and writes docs/test-results/e2e-test-report.md
frontend/
  src/App.jsx               shell, scenario/agent/review pages
  src/Settings.jsx, Reports.jsx, Analytics.jsx   settings, saved reports, performance dashboard
  src/Summary.jsx, SentimentTimeline.jsx         post-interaction summary + sentiment journey chart
  src/preferences.js        saved user preferences
  src/Arena.jsx + Arena.css negotiation arena + practice interface
  src/api.js, format.js     API client, formatting helpers
docs/                       documentation, test results, transcripts, screenshots
```

## Run it locally

### 1. Backend
```bash
cd backend
npm install
cp .env.example .env        # then edit .env
npm start                   # http://localhost:5000
```
`.env` values: `FIREBASE_PROJECT_ID`, `GOOGLE_APPLICATION_CREDENTIALS` (path to your service-account JSON),
`FRONTEND_URL`, and optionally `GEMINI_API_KEY` / `GEMINI_MODEL`.
**Without a Gemini key the app still works** — agents use the built-in rule-based reasoning engine
(`GET /api/health` shows which engine is active).

### 2. Frontend
```bash
cd frontend
npm install
npm run dev                 # http://localhost:5173
```
The API URL comes from `VITE_API_URL` (`frontend/.env.development` points to `http://localhost:5000`; production
builds default to your deployed backend — set `VITE_API_URL` when building for another URL).

### Trying it without Firebase login (development only)
```bash
cd backend  && npm run dev:local                       # AUTH_DISABLED=true
cd frontend && VITE_DEV_BYPASS_AUTH=true npm run dev   # skips the login screen
```
These flags are ignored in production builds / `NODE_ENV=production`.

## Tests
```bash
cd backend
npm test            # 115 tests
npm run report      # re-runs every simulation and rewrites docs/test-results + docs/transcripts
npm run report:e2e  # runs all tests + 42 sessions and writes the end-to-end evidence report
```

## New API endpoints
| Endpoint | Purpose |
|---|---|
| `GET /api/sessions/:id/summary` | Post-interaction summary (409 while the negotiation is still running) |
| `GET /api/sessions/:id/sentiment` | Sentiment journey (AI opponent's numbers hidden in Practice Mode until the end) |
| `GET /api/analytics?scenarioId=&mode=&origin=&limit=` | Aggregated performance metrics for the signed-in user |
| `GET /api/analytics/sessions[/:id]` | Stored records of completed negotiations |
| `POST /api/analytics/batch {count}` | Runs simulated sessions (AI vs AI and scripted-human Practice runs) to fill the dashboard for a demo |
| `DELETE /api/analytics[?origin=batch]` | Clears the stored history |

Completed negotiations are stored in `backend/data/history.json` (override with `HISTORY_FILE`; git-ignored).

## Deployment notes
- Render's free tier has an ephemeral disk: `history.json` is lost on redeploy. Mount a persistent disk and point `HISTORY_FILE` at it if the analytics history must survive deployments.
- Redeploy the backend (Render) with the new code; sessions are held in memory, so a restart ends running negotiations.
- Never commit `.env` or the Firebase service-account JSON (they are git-ignored).
