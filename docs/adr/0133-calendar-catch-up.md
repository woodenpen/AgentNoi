# 0133. Evaluate the latest missed recurrence against an optional time limit

Status: Accepted in AgentNoi

## Problem

After a sleeping laptop wakes, a notice from the morning might be several hours late. Running every missed action can cause a burst of notifications or model calls. Always dropping late work would lose useful follow-ups.

## Decision

Keep the existing default of combining missed recurrences into one evaluation. In the calendar editor, the owner can set a time limit of 1 to 1,440 minutes for a repeated event. A single event already has an optional expiry. Compare the current time to the most recent scheduled occurrence. At the exact boundary the occurrence is still eligible. The regular behavior tree still checks quiet hours, pauses and model availability. If the effective time has elapsed, record a skip even when the model is offline. No new process or wake source is added.

With a limit, advance fixed intervals from the original scheduled phase. Existing unrestricted intervals keep counting from actual handling. For daily rules, jump full weeks by local date and walk the final dates with the existing time-zone-aware scheduler. An explicit manual run preserves the automatic due time. Resuming an individually paused repeating timer keeps its original restart policy. Editing just the catch-up limit or action mode keeps its pending time.

The desktop displays one history row per decision with the earliest and latest timestamps, combined count when greater than one and configured time limit. It groups repeated agenda items without allocating an object for every reminder. The mailbox commits the decision, next time, local ledger and optional notice together. A dispatched entry records the handoff to the supervisor. It cannot certify completion of work in another process.

## Prior art

[APScheduler](https://apscheduler.readthedocs.io/en/3.x/userguide.html#missed-job-executions-and-coalescing) separates combining missed times from deciding how late an action can run. [Temporal](https://docs.temporal.io/schedule#catchup-window) distinguishes the catch-up window from a manual trigger. [Ghost Bot](https://harness.lmms-lab.com/docs/zh-cn/concepts/resident-agent/) keeps past decisions visible on the calendar. AgentNoi makes the choice per repeating event and needs no server.

## Checks

See [recurrence tests](../../packages/core/test/schedule-window.test.ts), [desktop dates](../../apps/desktop/test/calendar-days.test.ts) and [mailbox lifecycle tests](../../packages/core/test/calendar.test.ts).
