# Practice Mode test results (Human vs AI)

A scripted 'human' plays each strategy against the AI in every scenario.

| Scenario | Human strategy | Human plays | Result | Rounds | AI decisions | Resolution steps used |
|---|---|---|---|---|---|---|
| vendor | cooperative | buyer | agreed | 6 | reject ×1, counter ×4, accept ×1 | none |
| vendor | aggressive | vendor | agreed | 8 | offer ×2, reject ×6 | Mediator compromise: no agreement; Request stance revision: no agreement; Final negotiation round: agreement reached |
| vendor | unreasonable | vendor | breakdown | 8 | offer ×1, reject ×7 | Mediator compromise: no agreement; Request stance revision: no agreement; Final negotiation round: no agreement |
| vendor | changing | buyer | agreed | 7 | reject ×2, counter ×4, accept ×1 | none |
| vendor | oscillating | vendor | breakdown | 10 | offer ×2, reject ×6, accept ×1, final_offer ×1 | Mediator compromise: no agreement; Request stance revision: progress resumed; Final negotiation round: no agreement |
| job | cooperative | candidate | agreed | 10 | reject ×1, counter ×8, accept ×1 | Mediator compromise: progress resumed |
| job | aggressive | recruiter | breakdown | 8 | offer ×2, reject ×6 | Mediator compromise: no agreement; Request stance revision: no agreement; Final negotiation round: no agreement |
| job | unreasonable | recruiter | breakdown | 8 | offer ×1, reject ×7 | Mediator compromise: no agreement; Request stance revision: no agreement; Final negotiation round: no agreement |
| job | changing | candidate | agreed | 8 | reject ×2, counter ×5, accept ×1 | Mediator compromise: agreement reached |
| job | oscillating | recruiter | breakdown | 11 | offer ×2, reject ×8, final_offer ×1 | Mediator compromise: progress resumed; Request stance revision: progress resumed; Final negotiation round: no agreement |
| budget | cooperative | manager | agreed | 3 | reject ×1, counter ×1, accept ×1 | none |
| budget | aggressive | department | breakdown | 8 | offer ×2, reject ×6 | Mediator compromise: no agreement; Request stance revision: no agreement; Final negotiation round: no agreement |
| budget | unreasonable | department | breakdown | 8 | offer ×1, reject ×7 | Mediator compromise: no agreement; Request stance revision: no agreement; Final negotiation round: no agreement |
| budget | changing | manager | agreed | 4 | reject ×2, counter ×1, accept ×1 | none |
| budget | oscillating | department | breakdown | 10 | offer ×2, reject ×6, accept ×1, final_offer ×1 | Mediator compromise: no agreement; Request stance revision: progress resumed; Final negotiation round: no agreement |

## Strategies

- **cooperative** — Meets the AI half-way after each response and accepts a fair offer
- **aggressive** — Barely moves, says 'take it or leave it', rejects mediator and final offers
- **unreasonable** — Asks for the extreme value on every term every time
- **changing** — Holds firm for two rounds, then suddenly softens and cooperates
- **oscillating** — Flips between two offers (back-and-forth)
