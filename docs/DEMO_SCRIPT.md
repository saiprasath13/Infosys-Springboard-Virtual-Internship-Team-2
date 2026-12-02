# Final Demonstration Script (≈ 10 minutes)

**Before you start:** backend running (`npm start` in `backend/`), frontend open, signed in. Press **Analytics → Run demo batch** once
so the dashboard is filled. Keep the Settings page defaults.

| Min | Show | Say / point out |
|---|---|---|
| 0:00 | **Home → Select Scenario** | Three scenarios, two modes: AI vs AI simulation and Human vs AI practice. |
| 0:45 | **Configure Agents** | Pick *Aggressive* for both agents — this is the hard case. Show the personality cards. |
| 1:30 | **Review & Start → Start Negotiation** | Defaults come from **Settings** (rounds, deadlock thresholds). Open *Advanced settings* to show them. |
| 2:00 | **Arena (live)** | Chat-style turns, stance indicators, convergence chart, deadlock monitor and the new **Sentiment** panel (emotion per agent, trail of colours). Click *Show reasoning* on one turn. |
| 3:30 | **Deadlock → Mediator** | When the monitor turns red, the mediator proposes a compromise (resolution ladder). Then press **Finish now**. |
| 4:30 | **Post-Interaction Summary** (appears automatically) | Outcome badge, **Resolution Quality Score** with its four parts, key events, strengths / weaknesses / recommendations per agent. |
| 6:00 | **Sentiment Journey Timeline** | Emotions per round for both agents, stance row (▼ softened, ■ holding), list of round-to-round changes. |
| 7:00 | **Practice Mode** | Start a Human-vs-AI session, send an offer, accept the AI's counter. Show that the AI's numbers stay hidden until the end, then the summary for *you* (no AI-personality advice, limit warnings). |
| 8:15 | **Analytics** | KPIs (agreement rate, unsuccessful), outcomes donut, agent performance, concession lines by round, efficiency (rounds histogram), deadlock triggers, challenges. Tick 3 sessions in **Compare sessions**. |
| 9:15 | **Reports & Settings** | Reports keep every summary; Settings auto-save (show one toggle and reload). |
| 9:45 | **Evidence** | Open `docs/test-results/e2e-test-report.md`: 115 tests, 14 integration checks, 42 sessions, issues found and fixed. |

**If something goes wrong:** the *Run demo batch* button recreates the dashboard data in a second; *Finish now* ends any simulation instantly;
`/api/health` tells you whether the LLM or the rule-based engine is active.
