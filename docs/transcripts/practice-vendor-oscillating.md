# Vendor Pricing Negotiation — Practice Mode (Human vs AI)

- Engine: rule-based
- Agents: Buyer (Procurement Manager, Collaborative); Vendor (Supplier, Aggressive, human)
- Maximum rounds: 10
- Result: **breakdown**

### Round 1 · Buyer (Collaborative) — OFFER

I am glad we are starting this conversation. Here is a proposal to get us going. My proposal: a unit price of $33.00, delivery within 16 days, payment terms of 55 days and a contract of 9 months.

Terms: Unit price $33.00 · Delivery time 16 days · Payment terms 55 days · Contract duration 9 months

Satisfaction of this offer: vendor 0%

*Reasoning (rule-based): Opening position: I ask for 85% of my ideal outcome, leaving room to trade concessions later.*

### Round 1 · Vendor (Aggressive) — COUNTER

Back and forth.

Terms: Unit price $48.00 · Delivery time 43 days · Payment terms 20 days · Contract duration 22 months

Satisfaction of this offer: vendor 89%

*Reasoning (human): Human participant — decision made by the user.*

### Round 2 · Buyer (Collaborative) — REJECT

Thank you for the proposal, but it is not something I can accept. Delivery within 43 days falls outside what our production planning allows. My revised position: a unit price of $33.50 (previously $33.00), delivery within 17 days (previously 16 days), payment terms of 50 days (previously 55 days) and a contract of 10 months (previously 9 months). Can we agree on this?

Terms: Unit price $33.50 · Delivery time 17 days · Payment terms 50 days · Contract duration 10 months

Satisfaction of this offer: vendor 7%

*Reasoning (rule-based): The offer breaks my walk-away limit on delivery time. That is unacceptable, so I reject it. I only ease my position by 5%, the drift that comes with time.*

### Round 2 · Vendor (Aggressive) — COUNTER

Back and forth.

Terms: Unit price $46.00 · Delivery time 40 days · Payment terms 20 days · Contract duration 20 months

Satisfaction of this offer: vendor 80%

*Reasoning (human): Human participant — decision made by the user.*

### Round 3 · Buyer (Collaborative) — REJECT

I am sorry, but I cannot accept this proposal. I appreciate that you moved on contract length and delivery time, and delivery within 40 days falls outside what our production planning allows. My revised position: a unit price of $34.00 (previously $33.50), delivery within 18 days (previously 17 days), payment terms of 45 days (previously 50 days) and a contract of 11 months (previously 10 months). Does this feel fair to you?

Terms: Unit price $34.00 · Delivery time 18 days · Payment terms 45 days · Contract duration 11 months

Satisfaction of this offer: vendor 13%

*Reasoning (rule-based): The offer breaks my walk-away limit on delivery time. That is unacceptable, so I reject it. I only ease my position by 5%, the drift that comes with time.*

### Round 3 · Vendor (Aggressive) — COUNTER

Back and forth.

Terms: Unit price $48.00 · Delivery time 43 days · Payment terms 20 days · Contract duration 22 months

Satisfaction of this offer: vendor 89%

*Reasoning (human): Human participant — decision made by the user.*

### Round 4 · Buyer (Collaborative) — REJECT

I wish I could say yes, but this does not work for us. I see some movement from you on contract length and delivery time, though it is modest, and delivery within 43 days falls outside what our production planning allows. We have now seen several proposals that are well outside any realistic range, so I need to see a serious offer. My revised position: a unit price of $35.00 (previously $34.00), delivery within 20 days (previously 18 days), payment terms of 40 days (previously 45 days) and a contract of 13 months (previously 11 months).

Terms: Unit price $35.00 · Delivery time 20 days · Payment terms 40 days · Contract duration 13 months

Satisfaction of this offer: vendor 22%

*Reasoning (rule-based): The offer breaks my walk-away limit on delivery time. That is unacceptable, so I reject it. I only ease my position by 9%, the drift that comes with time.*

### Round 4 · Vendor (Aggressive) — COUNTER

Back and forth.

Terms: Unit price $46.00 · Delivery time 40 days · Payment terms 20 days · Contract duration 20 months

Satisfaction of this offer: vendor 80%

*Reasoning (human): Human participant — decision made by the user.*

> **Mediator** [MEDIATOR PROPOSAL] — Deadlock detected (Agents returning to earlier positions 2 times). I propose a balanced compromise: a unit price of $34.50, delivery within 21 days, payment terms of 15 days and a contract of 24 months. It respects every stated limit and gives each side a fair share of its ideal outcome (Buyer 44%, Vendor 54%).

### Round 5 · Buyer (Collaborative) — ACCEPT

I have reviewed the mediator's compromise and it works for me. Agreed terms: a unit price of $34.50, delivery within 21 days, payment terms of 15 days and a contract of 24 months.

*Reasoning (rule-based): The offer gives me 44% of my ideal outcome, which meets my acceptance threshold of 15%. None of my walk-away limits are breached, so I accept.*

### Round 5 · Vendor (Aggressive) — COUNTER

Back and forth.

Terms: Unit price $48.00 · Delivery time 43 days · Payment terms 20 days · Contract duration 22 months

Satisfaction of this offer: vendor 89%

*Reasoning (human): Human participant — decision made by the user.*

> **Mediator** [STANCE REQUEST] — The compromise did not settle it. I ask both parties to revise their stance and make a meaningful move within the next 2 round(s).

### Round 6 · Buyer (Collaborative) — OFFER

Following the mediator's request, I have revised my stance. Since we have not found common ground yet, let me try a revised proposal. My proposal: a unit price of $38.50 (previously $35.00), delivery within 26 days (previously 20 days), payment terms of 25 days (previously 40 days) and a contract of 18 months (previously 13 months). Let me know what you think, and we can fine-tune it.

Terms: Unit price $38.50 · Delivery time 26 days · Payment terms 25 days · Contract duration 18 months

Satisfaction of this offer: vendor 50%

*Reasoning (rule-based): The other side has not proposed terms, so I put forward a revised offer worth 40% of my ideal outcome (conceding 27%).*

### Round 6 · Vendor (Aggressive) — COUNTER

Back and forth.

Terms: Unit price $46.00 · Delivery time 40 days · Payment terms 20 days · Contract duration 20 months

Satisfaction of this offer: vendor 80%

*Reasoning (human): Human participant — decision made by the user.*

### Round 7 · Buyer (Collaborative) — REJECT

Thank you for the proposal, but it is not something I can accept. I appreciate that you moved on contract length and delivery time, and delivery within 40 days falls outside what our production planning allows. My revised position: a unit price of $40.50 (previously $38.50), delivery within 28 days (previously 26 days), payment terms of 20 days (previously 25 days) and a contract of 19 months (previously 18 months). Can we agree on this?

Terms: Unit price $40.50 · Delivery time 28 days · Payment terms 20 days · Contract duration 19 months

Satisfaction of this offer: vendor 60%

*Reasoning (rule-based): The offer breaks my walk-away limit on delivery time. That is unacceptable, so I reject it. I only ease my position by 10%, the drift that comes with time.*

### Round 7 · Vendor (Aggressive) — COUNTER

Back and forth.

Terms: Unit price $48.00 · Delivery time 43 days · Payment terms 20 days · Contract duration 22 months

Satisfaction of this offer: vendor 89%

*Reasoning (human): Human participant — decision made by the user.*

> **Mediator** [SYSTEM] — Both sides are moving again, so the mediation step is closed. The negotiation continues.

### Round 8 · Buyer (Collaborative) — REJECT

Thank you for the proposal, but it is not something I can accept. I see some movement from you on contract length and delivery time, though it is modest, and delivery within 43 days falls outside what our production planning allows. My revised position: a unit price of $42.50 (previously $40.50), delivery within 29 days (previously 28 days), payment terms of 20 days and a contract of 21 months (previously 19 months). Does this feel fair to you?

Terms: Unit price $42.50 · Delivery time 29 days · Payment terms 20 days · Contract duration 21 months

Satisfaction of this offer: vendor 68%

*Reasoning (rule-based): The offer breaks my walk-away limit on delivery time. That is unacceptable, so I reject it. I only ease my position by 8%, the drift that comes with time.*

### Round 8 · Vendor (Aggressive) — COUNTER

Back and forth.

Terms: Unit price $46.00 · Delivery time 40 days · Payment terms 20 days · Contract duration 20 months

Satisfaction of this offer: vendor 80%

*Reasoning (human): Human participant — decision made by the user.*

### Round 9 · Buyer (Collaborative) — REJECT

I wish I could say yes, but this does not work for us. I appreciate that you moved on contract length and delivery time, and delivery within 40 days falls outside what our production planning allows. We have now seen several proposals that are well outside any realistic range, so I need to see a serious offer. My revised position: a unit price of $45.00 (previously $42.50), delivery within 29 days, payment terms of 20 days and a contract of 20 months (previously 21 months). Can we agree on this?

Terms: Unit price $45.00 · Delivery time 29 days · Payment terms 20 days · Contract duration 20 months

Satisfaction of this offer: vendor 71%

*Reasoning (rule-based): The offer breaks my walk-away limit on delivery time. That is unacceptable, so I reject it. I only ease my position by 5%, the drift that comes with time.*

### Round 9 · Vendor (Aggressive) — COUNTER

Back and forth.

Terms: Unit price $48.00 · Delivery time 43 days · Payment terms 20 days · Contract duration 22 months

Satisfaction of this offer: vendor 89%

*Reasoning (human): Human participant — decision made by the user.*

> **Mediator** [FINAL ROUND] — We are entering the final round. Each party may make one best-and-final offer; the other side can only accept or reject it.

### Round 10 · Buyer (Collaborative) — FINAL OFFER

I would still like us to reach a deal, so this is my best and final offer. We have now seen several proposals that are well outside any realistic range, so I need to see a serious offer. Final terms: a unit price of $45.00, delivery within 29 days, payment terms of 20 days and a contract of 20 months. Can we agree on this?

Terms: Unit price $45.00 · Delivery time 29 days · Payment terms 20 days · Contract duration 20 months

Satisfaction of this offer: vendor 71%

*Reasoning (rule-based): This is my best-and-final offer: it keeps 17% of my ideal outcome, just above my walk-away level of 12%.*

### Round 10 · Vendor (Aggressive) — REJECT

I reject this proposal.

*Reasoning (human): Human participant — decision made by the user.*

> **Mediator** [OUTCOME] — Negotiation broke down after 10 round(s). The final round ended without an agreement.

## Outcome

Negotiation broke down after 10 round(s). The final round ended without an agreement.

Resolution attempts: Mediator compromise → no agreement; Request stance revision → progress resumed; Final negotiation round → no agreement