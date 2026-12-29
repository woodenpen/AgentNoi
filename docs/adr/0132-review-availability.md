# 0132. Give the owner a checkable alternative for a pinned review

Status: Accepted in AgentNoi

## Problem

A time selected by the owner can become inconvenient after an appointment moves. Silent changes undermine explicit instructions. A first review can also leave a useful draft without an available follow-up time. Asking the owner a content question for this situation hides what actually blocked progress.

## Decision

The host checks a proposed local time against the review budget for today, quiet hours, other review times, timers and reminders. The check reuses the ten-minute spacing in the calendar planner. A clock recurrence stays a phase and interval throughout the search. A recommendation is the first later local minute that meets the constraints before the deadline. It must survive a local time round trip. A ten-minute gap is a spacing rule between triggers. The host cannot infer event duration.

The desktop can preview a time without sending a task or changing state. Show conflicts with saved pins on the calendar and in the plan. Keep manual times unless the owner acts. A repair must match both the current plan version and a freshly computed suggestion. A selected time in the editor must still be free on save. Exclude repairs from the timing preference history. The owner can still enter a time explicitly. Quiet hours, daily and per-plan limits, pauses and delivery gates are always checked again at execution.

When even the first flexible follow-up has no space, retain its draft and earliest requested time. Reflow it when the calendar changes. An explicit desktop extension can move an active deadline later within the existing 31-day horizon. It keeps the same budget and cannot revive expired or completed work. No calendar content is sent to a model for this decision.

## Prior art and checks

[Reclaim's troubleshooting guide](https://help.reclaim.ai/en/articles/5903945-why-isn-t-reclaim-scheduling-something) describes explaining why a task does not fit. AgentNoi uses its own local sources only. [Calendar checks](../../packages/core/test/future-rhythm.test.ts) compare periodic arithmetic with a separately enumerated calendar. [Lifecycle tests](../../packages/core/test/future-plans.test.ts) cover stale candidates, quiet time, delivery gates, deadlines, budgets and recovery.
