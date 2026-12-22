---
name: token-stats
description: Open the interactive Token Stats dashboard or retrieve real local token usage, cache hit rate, model cost estimates, and monthly budget summaries across Antigravity, DeepSeek Harness, Muse Harness, WorkBuddy China and WorkBuddy International. Use when the user asks about token consumption, spending, budget, model breakdown, or session usage rankings.
---

# Token Stats · Token 统计

When the user wants to inspect token usage, cost estimates, cache hit rate, monthly budget projections, or system resource metrics:

1. To open the interactive side-pane or full-page dashboard UI, call `open_token_stats` on `token-stats_server` (optionally passing `source`, `sessionId`, `range`, `query`, or `model`). When a session is active or `sessionId` is supplied, the hero card shows that session's stats first and flips to total tokens on click.
2. When the user only asks for a quick textual/numeric summary in chat without opening a panel, call `get_token_stats_summary` (optionally passing `source`, `sessionId`, `days`, or `limit`).
3. Keep all reported numbers grounded strictly in the real tool response; models without official public list prices are reported as unpriced unless the user configures custom per-1M rates in the dashboard settings.

Use `source: "workbuddy"` for WorkBuddy 国内版 and `source: "workbuddy-ai"` for WorkBuddy 国际版. To compare just these two editions, request each separately. In Antigravity, `all` includes every supported product. WorkBuddy costs use model rates and do not measure credit deductions.
