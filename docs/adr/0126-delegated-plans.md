# 0126. Let Noi maintain the next step of a delegated goal

Status: Accepted in AgentNoi. Extended by [0128](0128-delivery-gates.md) and [0129](0129-review-timing.md).

A fixed sequence can ask the owner to check work that is still blocked, or miss an
early delivery. Give the owner a choice between fixed calendar entries and delegating
a goal until a deadline. A useful precedent is [Ghost Bot's resident calendar](https://harness.lmms-lab.com/docs/zh-cn/concepts/resident-agent/).

## Decision

A direct owner turn or a desktop action can start a plan. Save one next check, its
purpose, a working draft, recent feedback and the decision history under
`noi.future-plans.v1`. Reuse the mailbox clock, attention settings and calendar.
Fixed timers stay under [ADR 0124](0124-calendar-tree.md). No additional service runs.

A behavior tree checks the deadline, linked team, pause, quiet hours, questions,
an in-flight lease and usage limits. A changed team can wake a plan early unless
the owner chose the time. Compare revisions, attempts and step states locally.
While waiting for progress, consume an unchanged checkpoint once and wait for
a team change without paying for another review.

One tool-free model call may update the draft and propose a delay, wait for the
linked team, ask the owner, or deliver a text result. Only the goal, corrections,
recent decisions, draft, local timing and the redacted linked team summary go into
the request. The host validates the reply and chooses a free slot. No review can
create another plan, change owner timers, run tools or approve actions.

Charge before calling the model. Keep a two-minute lease across crashes, abort
after 45 seconds, and check the revision, team, supervisor and attention settings
again before committing. Save questions and deliveries with the outbox in one
transaction. A malformed reply pauses the plan unless its budget is exhausted.

## Consequences

The owner can override the next check, pause, answer or stop. Up to eight goals
are open for up to 31 days each. Each allows one to eight calls, four by default.
All plans share twelve calls per local day. Restarting preserves the counters.
Retain the last six corrections and twenty decisions per plan. On creation,
retain all open plans and up to 24 closed ones. An offline host performs no work.
Past deadlines expire without a model call. Results can be read in the desktop
and on connected owner channels, so examples and tests use synthetic data.
