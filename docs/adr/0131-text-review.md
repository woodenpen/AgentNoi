# 0131. Review one delivery before it can be used

Status: Accepted in AgentNoi

## Decision

A text-only team can ask the owner to check selected drafts. The owner selects this option when building a team, or before the first attempt of a pending step. A copy can retain this setting and an input question. It carries no drafts, approvals, answers or delivered text. The planner cannot introduce these checks by itself.

A fact requested before generation and a review after generation use different paths. A reviewed step produces a redacted draft with a random ID. Its status is blocked. It has no public delivery and no handoff until the owner confirms it. An ordinary answer, a retry and a manual record cannot release it. An independent branch can continue.

The local desktop can accept the exact draft, accept an edited version or return it with changed instructions. The operation requires the team version and the current draft ID under the coordinator lease. A changed draft gets a fresh summary. An accepted draft stores the owner's verification, clears the waiting entry and can satisfy a previously authorized delivery gate. An explicit launch is still necessary to run the team.

The owner can also replace a delivered text step. That changes the delivery reference without starting the original worker again. Invalidate direct consumers and actual readers, including their descendants and pending drafts. Keep untouched branches. A repeated identical correction does nothing. Retain the event kind, step, attempt, version and time. Discard superseded text instead of keeping a second history of user content.

## Finding outstanding work

Browse by goal or ID, with Unicode normalization and literal matching. Use insertion order and a cursor to page through twelve teams at a time. Only the selected step can project its draft. The question view includes live plan questions on the first page and links back to the matching step or plan. Each answer is still revalidated.

The desktop task poll carries one optional count. A connection-local map contains only waiting team IDs and counts. Store writes maintain the map locally. Changes from another connection invalidate it using [SQLite data_version](https://www.sqlite.org/pragma.html#pragma_data_version). No new daemon, database table or model request is needed.

## Prior art

- [Dify Human Input](https://docs.dify.ai/en/use-dify/nodes/human-input) illustrates asking a person to review a particular step.
- [LangGraph time travel](https://docs.langchain.com/oss/python/langgraph/use-time-travel) illustrates updating intermediate state and continuing from that point. AgentNoi replaces the active delivery in place.
- [Temporal Web UI](https://docs.temporal.io/web-ui) illustrates filtering workflow executions and returning to one of them.

## Consequences

The inbox lists open items. A manual refresh or reopening it shows new work. Search excludes evidence, private answers, transcripts and draft text. The chat question list accepts factual answers only. Draft confirmation is a desktop action. The user can stop a pending desktop plan by its launch ID, and an obsolete provider reply cannot create a task. There is no claim that stopping an already sent request cancels provider billing.
