# 0124. Plan calendar work and recheck it before dispatch

Status: Accepted in AgentNoi

An owner may plan several actions for one afternoon. When an event is due, a team
may already have delivered, the computer may have slept, or quiet hours may have begun.
The supervisor needs a fresh decision at dispatch.

## Decision

Mailbox timers (ADR 0100) own the schedule. A calendar entry is the same timer with
an optional policy. Old timers keep the work mode. The desktop also projects deadlines
from the existing reminder rules (ADR 0121) without registering any additional alarms.
Both paths share the local pause and quiet settings.

The owner chooses the window. A selected model may propose step titles and notes
using the redacted goal. It has no scheduling tool in that call. A local alternative
accepts one line per step. Search five-minute offsets from the start, leaving at least
ten minutes between triggers. Prefer evenly distributed stages and reserve space
for earlier steps. Keep existing timer names, team data and quiet hours on the host.
Recheck the slots before committing an owner-reviewed batch. Reject stale timer
edits using a revision derived from the source and its next occurrence.

Every scheduled tick starts at the root. A terminal decision consumes the occurrence.
A running decision leaves it pending for the next tick.

```text
Selector
  Not due                                      -> wait
  Linked team gone or no longer needs a check   -> skip
  Latest start passed                          -> skip
  Paused or in quiet hours                      -> wait
  Waiting for a required delivery               -> wait
  Selector
    Reminder                                    -> enqueue notice
    Supervisor unavailable                      -> wait
    Otherwise                                   -> hand off scheduled turn
```

The UI displays the conditions evaluated up to the first matching branch. A manual
run can bypass the clock only. Each step is independent. A batch ID relates pending
steps and past occurrences for display. The optional delivery condition reads a real
team task. A time slot by itself says nothing about completion of another step.

## Consequences

The calendar uses local wall time. A running desktop host is required. Missed repeats
coalesce. A reminder, the schedule update and its bounded history entry commit in the
same transaction. Work uses the existing scheduled-turn queue and approval policy.
A dispatch can still fail after commit, for example on process exit. The history records
dispatch, never a claim of finished work. A scheduled turn cannot reschedule itself.
Owner-delegated goals use a separate [bounded review](0126-delegated-plans.md).
The last 80 decisions remain local and can include redacted titles of expired events.

See [E2E-NOI-CALENDAR](../spec/07-delivery.md#e2e-noi-calendar--review-future-work-and-recheck-it-at-dispatch).
