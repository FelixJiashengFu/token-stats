---
name: token-stats
description: Open the interactive Token Stats dashboard or retrieve real local token usage, cache hit rate, model cost estimates, and monthly budget summaries across Antigravity, DeepSeek Harness, Muse Harness, WorkBuddy China and WorkBuddy International. Use when the user asks about token consumption, spending, budget, model breakdown, or session usage rankings.
---

# Token Stats · Token 统计

When the user wants to inspect token usage, cost estimates, cache hit rate, monthly budget projections, or system resource metrics:

1. For the interactive dashboard call `open_token_stats` on `token-stats_server` (optional `source`, `sessionId`, `range`, `query`, `model`). Omit `sessionId` for the current conversation. If the host does not identify a conversation, distinguish a recently active session from a confirmed current one. Never guess an ID. The Antigravity App supports the side pane and full page. CLI and IDE clients get text.
2. When the user only asks for a quick textual/numeric summary in chat without opening a panel, call `get_token_stats_summary` (optionally passing `source`, `sessionId`, `days`, or `limit`).
3. Use `source: "antigravity"` for desktop transcripts and `source: "antigravity-cli"` for CLI transcripts. To compare just these two, query each separately. The top sessions in the response are ranked over all recorded history. Report today's and this month's totals from their respective time windows.
4. Use only tool results. Explain partial price coverage. The costs and savings are API price estimates or user-supplied rates. Do not present them as subscription charges or credits. Only change saved settings at the user's request.

Use `source: "workbuddy"` for WorkBuddy 国内版 and `source: "workbuddy-ai"` for WorkBuddy 国际版. To compare just these two editions, request each separately. In Antigravity, `all` includes every supported product. WorkBuddy costs use model rates and do not measure credit deductions.
