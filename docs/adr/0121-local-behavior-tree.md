# 0121. Recheck team state before sending an owner reminder

Status: Accepted

An owner wants to hear about a blocked task early. By the time quiet hours end, a teammate may have resolved it. A queued request to the model could use an outdated plan. The host can make this decision from the current team record and the local clock.

## Decision

The owner selects a rule in chat. Each active rule enters the same reactive behavior tree. A sequence stops when a child fails or is running. A selector tries the next child only on failure. The tree starts at its root each time. This lets a higher priority condition, such as completion, replace an earlier decision to wait.

```text
Selector
  Sequence   missing team                         -> retire
  Sequence   watch and delivered                  -> retire
  Sequence   owner paused                        -> running
  Sequence   local quiet hours                   -> running
  Sequence   watch -> Selector
                        blocked                  -> point to the blocked step
                        deadline reached         -> point to the team
                        otherwise                -> running
  Sequence   after -> Selector
                        delivered                -> send owner note and team reference
                        otherwise                -> running
  Sequence   reminder due                        -> send owner note
  Otherwise                                      -> running
```

Conditions read facts. The chosen action describes an intent. `/team tree why` evaluates the same tree without committing that intent. Each rule progresses independently, so a team awaiting delivery cannot hold up an unrelated reminder.

Only the active owner host schedules a timer. The host checks watched teams every five seconds when active. Quiet hours use the computer's clock. A recurrence advances from its original due time to the first future occurrence. Empty and paused sets have no timer. The host restores the rules from `state` on startup. A one-off CLI worker never starts this scheduler.

## Delivery boundary

One SQLite transaction compares the old rule set, saves its successor and stores a combined conversation line and outbox entry when needed. A stale compare discards the decision. An enqueue failure rolls back the change. The regular outbox handles retries after commit. A channel can still duplicate a message if it accepts it immediately before a crash. QQ delivery depends on the paired bot's connectivity and quota.

Rules hold short owner notes and task references. The only effect is an owner notice. Rules cannot grant approval, retry an action, execute a script or turn a message into a new model prompt. A timer that asks the supervisor to do work still goes through the mailbox. The team scheduler still owns task execution.
