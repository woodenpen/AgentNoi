# 0128. Wait locally for an explicit delivery

Status: Accepted in AgentNoi

## Decision

A delegated plan can follow ongoing progress or wait for an explicit delivery. For the latter, bind one team ID and optionally a single step key. A local save notification prompts a fresh read. The mailbox clock catches missed notifications and restarts. Only persisted state can satisfy a gate.

No model is needed while the required step or team remains unfinished. A user-selected time is a lower bound. The global pause, quiet hours, plan deadline, running lease and limits still apply. An immediate review cannot skip a missing prerequisite.

When the condition is met, supply the chosen step summary or the final team summaries to a tool-free reviewer. A step check compares that step's delivery reference. Finishing or changing a sibling cannot cancel its review. Re-read the source and the plan version after inference. A change to the relevant delivery discards obsolete output. On an open plan, retire any unanswered code, working draft and answers specific to the old delivery. Keep the owner's general corrections. Closed plans stay closed and may show a stale label.

A plan question gets its own one-use code. The owner may answer it from a paired conversation or in the desktop. A plan can then continue within its existing authority. A team worker question still requires a separate launch. Neither accepts external actions.

## Prior art

[Prefect triggers](https://www.prefect.io/docs/v3/concepts/automations) illustrate reacting to a state transition. [Ghost Bot](https://harness.lmms-lab.com/docs/zh-cn/concepts/resident-agent/) connects intentions, a calendar and local decisions. AgentNoi needs no remote event service.

## Consequences

A local write queues only plans watching that team. Coalesce repeated hints for one plan while a review is in flight. Keep all distinct waiting plans. Owner edits wake their exact plan version. The independent mailbox clock can check every due goal. This approach draws on [Temporal message passing](https://docs.temporal.io/develop/typescript/workflows/message-passing).

The notification is a wake hint. After closing the app or suspending the computer the next local check reads the latest delivery. It does not replay intermediate deliveries. Delivery gates do not run teams, send outside messages or renew expired goals.
