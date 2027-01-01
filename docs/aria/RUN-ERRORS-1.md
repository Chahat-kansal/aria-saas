# RUN: ERRORS-1 (1 Jan 2027)

Five faults read from five days of the live error log.

| Live error | Cause | Fix |
|---|---|---|
| `aria_signal_cache` duplicate key | What Aria learns about an owner and their customers was stored under a name shared by every shop, so only one shop's could be kept | Stored per shop |
| `aria_insights_cache` refused | A scheduled job has no login, so its remark was never kept and was paid for again | Service client |
| `agent_council_sessions` refused | Two subscriptions belong to businesses that no longer exist | The council meets only for businesses that exist |
| `aria_advice_weights.updated_at` missing | The column is `last_updated_at` | Right name |
| `pos_purchase_orders.created_at` missing | Sorted by a column the read did not ask for, so Aria never found who last supplied an item | Asked for |

Not touched: Gemini 402 (the founder's credit), the two orphan subscriptions (no deletes), and reads stopping at 1,000 sales, which need a look at each caller.

No schema change. No LLM call added: one hourly repeat is now remembered. +$0.0000/business/day
