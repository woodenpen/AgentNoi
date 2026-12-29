# 07. Delivery

## 1. Milestones

| ID | Name | Result | Exit criteria |
| --- | --- | --- | --- |
| M0 | Spec freeze | Specs 00–07 and ADRs 0001–0019 accepted | Done 2026-11-04: baseline 0.2.0 Frozen |
| M1 | Headless loop | `core`, `rules` (guard list + matcher), `acp-client`, `mock-agent`, `channel-feishu`, run from a CLI | E2E-APPROVE and E2E-OWNER-ONLY pass with `mock-agent` and a fake channel; one manual run with real Feishu. Done 2026-11-04: plans 001–004, manual run recorded in plan 004 |
| M2 | DSH + Herder + desktop shell | DSH profile (`dsh acp`), the Herder (light model: start tasks from Feishu, relay, verbatim rule), board and completion reports, `herd_report`, watchdog, desktop app with onboarding (QR, two models), sessions list, read-only inbox, mode switch, keep-awake switch | A DSH task started from a Feishu message asks for approval, is approved from Feishu, and ends with a report; the board shows each stage |
| M3 | Reviewer + rule export | "Always do this", Reviewer (strongest model, project snapshot), observe metrics, decision memory, Herder compaction and restore; exporters for Claude Code and Codex, with export status per rule | Observe mode reports agreement on a replayed item set; exported Claude Code config passes `plan()` tests for every rule shape |
| M4 | More agents | Built-in profiles for Claude Code (`claude-agent-acp`), Codex (`codex-acp`), Gemini CLI, OpenCode; exporters for Gemini CLI and OpenCode | Verified on a machine where these agents can run |
| M5 | Release | Signed and notarized macOS build (an unsigned `.dmg` with Pi and Codex inside is built by `apps/desktop/scripts/package-mac.ts` since ADR 0067), auto-update, README with GIF | Fresh-machine install to first card in < 5 minutes |

Each milestone is split into plans under [`plans/`](../../plans/README.md).

## 2. Definition of done for a plan

- The code passes `pnpm check` (lint, typecheck) and the tests listed in the plan.
- Specs and ADRs changed in the same commit when behavior changed (see AGENTS.md).
- New user-visible or protocol-visible behavior has an E2E scenario below.
- The plan state in `plans/README.md` is updated.

## 3. Testing

- **E2E first.** Scenarios run the real core with `mock-agent` (a real ACP server) and `channel-fake` (an
  in-memory channel that records what it sent and lets the test click buttons).
- **Channel contract tests** run against every channel. Feishu runs them against recorded
  payloads; a manual checklist covers the real service.
- **Unit tests** only where E2E cannot reach: rule matching, guard list, redaction, command
  normalization, schema parsing.
- **Real agents.** On some development machines, endpoint-security software blocks Claude
  Code and Codex from starting (seen on 2026-11-04: the process is killed by SIGKILL at
  exec). Work for those agents is therefore developed against recorded ACP transcripts and
  config files stored under `fixtures/`, and verified on a machine where the agent can run.

## 4. E2E scenarios

| ID | Scenario | Milestone | Test |
| --- | --- | --- | --- |
| E2E-APPROVE | Mock agent requests approval; card is sent; owner taps Allow; the agent receives allow; card shows final state | M1 | `packages/core/test/e2e/approval.e2e.test.ts` |
| E2E-MASS-DELETE-WINDOWS | Windows shell `execute` calls carrying `rawInput.command` (including wrapped `cmd` / `powershell` / `pwsh`, PowerShell pipelines/comma lists, and glued `rd`/`del` switches) escalate mass deletes to the owner in every mode while routine scoped operations follow normal rules | M1 | `packages/core/test/e2e/approval.e2e.test.ts`, `packages/core/test/pipeline.test.ts`, `packages/rules/test/mass-delete.test.ts` |
| E2E-REMIND | An open item gets one reminder after `remindMinutes` and closes as not done (deny) after `timeoutMinutes`; 「先不管」 closes it at once (ADR 0056) | M1 | `packages/core/test/e2e/approval.e2e.test.ts` |
| E2E-BATCH | Approvals of two tasks share one card; 「allow 2」 in the chat and 「全部批准」 answer them | M2 | `packages/core/test/e2e/approval.e2e.test.ts` |
| E2E-LEAVES-MAC | git push and sending mail ask the owner; a step the owner allowed for the task runs without a card | M2 | `packages/core/test/e2e/approval.e2e.test.ts`, `packages/core/test/e2e/mcp.e2e.test.ts` |
| E2E-TASK-PUBLISH | Task-copy pushes ask even with permission to push; owner deny rules still block publication when a guard asks. The card shows the explicit destination resolved from the task copy. An implicit destination, a change to the task copy's remote before push, a push outside the copy, an overlap, or cancellation before the push stops publication. A clean publish excludes owner edits and ignored files, also for projects opened through a directory link. A repeat publish can revert the last task change. Every outcome denies the original push. | M2 | `packages/core/test/e2e/approval.e2e.test.ts`, `packages/core/test/workspace.test.ts`, `packages/core/test/pipeline.test.ts`, `packages/rules/test/outbound.test.ts` |
| E2E-ASK-LIFECYCLE | A Herder question closes when the owner writes instead (the Herder hears why) or after an hour; a pick cancels the timeout | M2 | `packages/core/test/e2e/ask-lifecycle.e2e.test.ts` |
| E2E-APPROVAL-TOLD | The Herder hears how an approval card was answered (allowed, refused, 「先不管」, timed out) ([ADR 0057](../adr/0057-decisions-the-owner-made.md)) | M2 | `packages/core/test/e2e/approval.e2e.test.ts` |
| E2E-CHANNEL-DOWN | Channel disconnected; a new item waits in the inbox and is sent after reconnect | M2 | |
| E2E-CONFIGURED-MODEL | New and continued tasks select a configured model when none was specified; an empty list or unlisted choice cannot start an agent; automatic switches stay in the list | M2 | `packages/core/test/e2e/model.e2e.test.ts`, `packages/herder/test/tools.test.ts` |
| E2E-OWNER-ONLY | A non-owner taps a button; nothing changes; event is logged | M1 | `packages/core/test/e2e/approval.e2e.test.ts` |
| E2E-DUPLICATE-ACTION | Owner taps Allow twice; the decision is applied once | M1 | `packages/core/test/e2e/approval.e2e.test.ts` |
| E2E-APP-SEARCH | In app connections, typing filters names/slugs immediately; unrelated Composio matches, late replies and connection events do not bring back nonmatching apps; clearing restores the default list before the remote refresh answers | M2 | `apps/desktop/test/apps-search.test.ts`, `packages/host/test/apps.test.ts` |
| E2E-APP-BATCHES | App lists show five rows, connected first; show-more reveals five without fetching, disappears at the end; changing or clearing search resets to five | M2 | `apps/desktop/test/apps-search.test.ts` |
| E2E-EXPORT-NARROW | A rule the target cannot express exactly is exported narrower or skipped, never wider, and shows its export status | M3 | |
| E2E-EXPORT-REMOVE | `remove` restores the agent config byte-for-byte except for content the user added | M3 | |
| E2E-ALWAYS-RULE | Owner taps "Always do this"; the next equal request is allowed by rule in `assist` mode | M3 | |
| E2E-GUARD | A guarded command is never auto-allowed in any mode | M3 | |
| E2E-OBSERVE-AGREEMENT | Observe mode stores suggestions and computes agreement | M3 | |
| E2E-LOOP | Three identical stops raise a watchdog alarm; the board shows `stuck` | M2 | |
| E2E-WATCHDOG | The same tool call three times in one turn tells the owner; an agent crash ends the task as `failed` with a report | M2 | `packages/core/test/e2e/follow.e2e.test.ts` |
| E2E-STATUS | The owner sends `status`; the board is sent again and pinned; a non-owner gets nothing | M2 | `packages/core/test/e2e/follow.e2e.test.ts` |
| E2E-RUN-FROM-CHAT | A direct message starts a session; the agent receives the owner's text verbatim plus a labeled context block; a completion report is sent | M2 | `packages/herder/test/e2e/herder.e2e.test.ts` |
| E2E-RELAY | Owner starts a relay; messages reach the session without the Herder; `/end` and `relayIdleMinutes` end it | M2 | `packages/core/test/e2e/relay.e2e.test.ts` |
| E2E-BOARD | A stage change updates the pinned board in place; no new message is sent | M2 | `packages/core/test/e2e/follow.e2e.test.ts` |
| E2E-REPORT-RELAY | Feishu done reports have no relay button; blocked, failed and stopped reports keep it. Replying to a report still reaches the task. | M2 | `packages/channel-feishu/test/card-report.test.ts`, `packages/core/test/e2e/notify.e2e.test.ts` |
| E2E-REPORT-SHORT | A task ends with a reply ≤ `reportMaxWords`; the report body is the reply verbatim | M2 | `packages/core/test/e2e/follow.e2e.test.ts` |
| E2E-REPORT-LONG | A task ends with a longer reply; one summary prompt is sent to the same session; its answer is the body and the full reply is attached; no second summary prompt | M2 | `packages/core/test/e2e/follow.e2e.test.ts` |
| E2E-FOLD | A relayed agent message over `foldChars` is sent folded and complete | M2 | |
| E2E-HERDER-NO-APPROVE | The Herder has no way to allow an item; a Herder tool call that matches the guard list goes to the owner | M2 | `packages/herder/test/e2e/herder.e2e.test.ts`, `packages/herder/test/herder.test.ts` |
| E2E-HERDER-CONTEXT | The Herder folds earlier messages with `compress`; after a restart on the same `herd.db` the next request shows the summary instead of them, and the log still has them | M2 | `packages/herder/test/e2e/herder.e2e.test.ts` |
| E2E-HERDER-VOICE | A task's report is the Herder's words with the agent's reply as the full reply; `[quiet]` sends nothing; a failing or slow Herder (3 minutes) still lets the report out; a `waiting` herd_report is told in the Herder's words | M2 | `packages/core/test/e2e/voice.e2e.test.ts` |
| E2E-SCHEDULES | A schedule the owner asked for holds at once and its words reach the Herder at the time; a time missed while AgentHerd was off runs once; a paused one waits; a once one is removed after it ran; past times and more than 20 are refused | M2 | `packages/core/test/e2e/schedules.e2e.test.ts`, `packages/herder/test/tools.test.ts` |
| E2E-SOCIAL | A platform watch learns what is there on its first look, then tells new comments and @ once (likes and follows never); lists open only when something is unread; looks come every 20 ± 5 minutes and stop while the platform is off; a known Windows block on the browser helper points to Protection History, and other failures retain the server error and details | M2 | `packages/core/test/e2e/social.e2e.test.ts`, `packages/host/test/socials.test.ts` |
| E2E-FEEDS-LARK | News sources become items, a digest's items are marked told and agents' reads are not, turned-off sources are not offered; lark-cli is set up with AgentHerd's app, signed in by QR and described to new tasks; lark-cli reads and new docs pass, other writes ask | M2 | `packages/host/test/feeds.test.ts`, `packages/rules/test/outbound.test.ts`, `packages/herder/test/tools.test.ts` |
| E2E-PI-MCP | Pi sessions through `pi-acp` register `agentherd` and stdio MCP tools, run `herd_ack` / read-only app tools / `herd_report` without duplicate gate cards, ask once for outbound app calls, keep third-party MCP tools gated, and use the refreshed token across `session/load` | M2 | `packages/pi-acp/test/bridge.test.ts`, `packages/host/test/pi-mcp.e2e.test.ts` |
| E2E-NOTICE-TIERS | A pull request's comments wake its task, and what the task handled itself, bare approvals, merges and closes only update the board (one push for the result the owner asked for); a Herder-started task's `herd_ack` goes on the board; `notice_level` moves a kind to push or off; the Herder sees what was not pushed | M2 | `packages/core/test/e2e/github.e2e.test.ts`, `packages/core/test/e2e/tiers.e2e.test.ts`, `packages/core/test/notices.test.ts`, `packages/herder/test/tools.test.ts` |
| E2E-UNREAD | A message queued for a task that ends before reading it comes back: the owner's to the Herder as the owner's message, the Herder's (or any without a Herder, or when AgentHerd stops) to the owner, whose reply opens the task again | M2 | `packages/core/test/e2e/tiers.e2e.test.ts` |
| E2E-CUT-OFF | After a crash, the first prompt to a task that was working tells it to look at the files, git and pull requests before going on; its next prompt and a task that had finished do not get it; the Herder takes up the owner's messages a restart cut off, says nothing for what it already did and drops what waited a day | M2 | `packages/core/test/e2e/restart.e2e.test.ts`, `packages/herder/test/herder.test.ts` |
| E2E-PR-WAKE-CAP | A pull request wakes its task three times in a row; the fourth time the owner is asked once, more news only updates the board, and the owner's reply gives the task everything held and starts the count over | M2 | `packages/core/test/e2e/github.e2e.test.ts` |
| E2E-STEER | The owner's reply to a working task goes into the running turn (「已插话」), which reads it at its next step and answers both with one report; a Herder-started turn becomes the owner's; a message the turn ended before reading is the next prompt; an agent without the extension queues it (「已排队」); a message still waiting when the task ends goes back to the Herder; pi-acp maps it to Pi's `steer` and clears the queue at the end and before `abort` | M2 | `packages/core/test/e2e/steer.e2e.test.ts`, `packages/pi-acp/test/bridge.test.ts`, `packages/acp-client/test/connection.test.ts` |
| E2E-PR-TURN | A task allowed to push, open pull requests and comment is woken by a comment on its pull request: the push to the pull request's branch runs, the comment asks the owner with the pull request turn reason; a turn the owner asked for comments without asking; pushes to other branches, `--all`, `--tags` and deletions ask; `session_start` drops allowed steps the owner's words or decisions do not name | M2 | `packages/core/test/e2e/github.e2e.test.ts`, `packages/core/test/pipeline.test.ts`, `packages/herder/test/tools.test.ts` |
| E2E-INTAKE-TRIAL | An automatic intake watch starts on a trial run: each new item is offered with a trial line and gives the Herder a trial turn whose `session_start` starts nothing and audits what it would have started; after the owner releases the trial new items start by themselves; turning `auto` off and on starts a new trial | M2 | `packages/core/test/e2e/intake.e2e.test.ts`, `packages/herder/test/herder.test.ts`, `packages/herder/test/tools.test.ts` |
| E2E-HERDER-ACTIVITY | The host's `herderActivity` reads the Herder's saved conversation into turns (what started each, every tool call with its arguments, result and failure, the reply or 「决定不说话」), newest first, with its `herder.*` error, retry and model-switch rows since the oldest turn shown; the 主管 page shows only this trail (ADR 0065) | M2 | `packages/host/test/host.test.ts`, `packages/herder/test/activity.test.ts` |
| E2E-MODEL-SUBSCRIPTION | A service signed in with a plan counts as ready only with its saved sign-in; Pi gets a socket token that fetches only that service's short token (never the refresh token); the sign-in dialog shows the link, device code or question and saves the service when done; removing the service removes the sign-in (ADR 0068) | M2 | `packages/host/test/model-logins.test.ts`, `packages/herder/test/logins.test.ts`, `packages/pi-acp/test/login.test.ts` |
| E2E-PET-APPROVE | The desktop pet sees what goes to Feishu (Feishu still gets it): the latest line and the cards that wait for the owner; pressing 同意 in the pet answers the approval as the owner, the agent's step runs and the Feishu card closes; a press on a closed card, an empty message or a stopped channel is refused; what the owner types in the pet is not a Feishu message of its own (no ring): it is quoted (a Markdown quote and a rule, apart from the Herder's words) on top of the Herder's next answer, or posted alone after 2 minutes, when the channel stops or when the owner presses or writes something else first (ADR 0070) | M2 | `packages/host/test/pet.test.ts`, `packages/host/test/host.test.ts`, `apps/desktop/test/pet-state.test.ts` |
| E2E-PET-CARDS | A task's report card is kept in herd.db with its task and shown by the pet as Feishu shows it; the owner stops a working task from the pet and its report says it was stopped, not failed; an unknown task is refused (ADR 0072); the pet's 任务 page lists running tasks (waiting ones first) and those ended in the last day, its 卡片 page the cards that wait and then recent ones (ADR 0078) | M2 | `packages/host/test/pet.test.ts`, `packages/core/test/store.test.ts`, `apps/desktop/test/pet-state.test.ts` |
| E2E-PET-CHAT | The pet draws the Herder's replies as Markdown, folds long ones, offers 打开 only for files the Herder puts in a herd-ui `file` item, not for paths in its words (documents open, anything else is only shown in Finder), shows task events as quiet rows; a reply never shows a context ref tag (ADR 0073) | M2 | `apps/desktop/test/pet-state.test.ts`, `apps/desktop/test/open-file.test.ts`, `packages/herder/test/context.test.ts`, `packages/host/test/pet.test.ts` |
| E2E-PET-NOTIFY | What is new in the pet (a card that waits, a task's report) becomes one system notification, once, with sound only for approvals, questions and failed or stalled tasks; quiet hours (also across midnight) and snoozes keep it silent and keep the panel closed; the menu bar says how many tasks run, what waits and until when it is quiet, and opens the pet on a page (ADR 0079) | M2 | `apps/desktop/test/pet-notify.test.ts`, `packages/host/test/host.test.ts` |
| E2E-PET-DRAG | On macOS and Windows the whole pet (figure, dot or open panel) stays within the work area of the display under the pointer while dragged and on release: it slides along an edge, moves inward at once on reversal and can cross to another display; pushing on past the left or right edge by a third of the figure and dropping tucks it there (ADR 0080). Every unfolded figure slides into an edge grip in 300 ms (Claude with its own art, the others with their idle frame tilted). Leaving and entering reveals the full figure. Leaving for 600 ms returns to the grip, and entering sooner cancels the timer. The panel shows the full figure. Restart restores the grip directly. Transparent margins pass clicks through in both poses; on macOS only while gripping an edge. Task dots and the pending badge stay visible and accept clicks while docked. Crossing displays keeps the pet on the display under the pointer. A folded pet shows its usual strip | M2 | `apps/desktop/test/pet-edge.test.ts`, `apps/desktop/test/pet-grip.test.ts`, `apps/desktop/test/pet-dock-controls.test.ts` |
| E2E-NOI-ICON | Open AgentNoi with a fresh profile. The first-run screen, sidebar, application window, and tray share the full-color artwork from `apps/desktop/resources/icon.png`. Check the packaged Windows icon at multiple sizes, including 16 and 256 px. | M2 | `apps/desktop/test/windows-icon.test.ts` and desktop smoke test |
| E2E-WINDOWS-ICON | The Windows installer stamps `AgentHerd.exe` with an ICO made from the app icon (16–256 px) and the name AgentHerd, so the taskbar, Task Manager and Start menu show AgentHerd rather than Electron; the Start menu shortcut carries the app's AppUserModelID and the setup program uses the same icon | M2 | `apps/desktop/test/windows-icon.test.ts`, `scripts/windows-candidate-smoke.ps1` |
| E2E-PET-TALK | The talk shortcut opens the conversation from another pet page and focuses the input; pressing again closes only the panel without taking focus, and reopening restores the draft and focus; opening the conversation from the menu or a notification does not close it | M2 | `apps/desktop/test/pet-talk.test.ts` |
| E2E-PET-KEYS | The approve shortcut marks the oldest open approval (not a question, one line of a combined card) and allows it only on a second press within 5 seconds of the same one; shortcuts are recorded only as combinations that do not type and checked by the host; a pet dropped past a screen edge tucks there and peeks out; on-top and full-screen settings are kept (ADR 0080) | M2 | `apps/desktop/test/pet-shortcuts.test.ts`, `apps/desktop/test/pet-edge.test.ts`, `packages/host/test/host.test.ts` |
| E2E-TASK-WAIT-ASK | A task whose report says it waits on the owner is asked about once after 30 minutes (还要做 / 不做了, with what it waits for); 还要做 sends it back to work, 不做了 or a day without an answer stops it and it stops waiting; after a restart a task that waited before is asked at once; 停止 on an ended waiting task stops it waiting; a one-off run beside a host asks nothing (ADR 0081) | M2 | `packages/core/test/e2e/waiting.e2e.test.ts`, `packages/core/test/e2e/restart.e2e.test.ts` |
| E2E-PET-DROP | Running tasks show as dots over the pet in the 任务 page's order with their colours and 「+N」; files dropped on the pet are kept once each up to 6 and sent with the next message: a picture as an image of the owner's message, other files and folders as lines with their full paths, missing or relative paths refused (ADR 0082) | M2 | `apps/desktop/test/pet-state.test.ts`, `packages/host/test/pet.test.ts` |
| E2E-HERDER-INPUT-LIMIT | An owner message over 8,000 characters keeps its start and the whole is saved under attachments with a line saying where; a long task reply, report, event, new-work item or answer reaches the Herder cut, saying how much was left out (ADR 0083) | M2 | `packages/core/test/e2e/relay.e2e.test.ts`, `packages/herder/test/input-limit.test.ts` |
| E2E-PET-SUGGEST | After the Herder's second reply one hidden request — the turn's last request, the reply and the suggestion instruction, no tools, 32 tokens, 8 s timeout — gives a line the pet shows in its empty input; nothing of it is kept; none after the first reply, a reply with answers, when turned off, or once the owner spoke first; a newer waiting card hides it (ADR 0084) | M2 | `packages/herder/test/suggest.test.ts`, `packages/host/test/host.test.ts`, `apps/desktop/test/pet-state.test.ts` |
| E2E-PET-MOVES | While the owner's message has no reply the pet reads with a 「…」 bubble (3 minutes at most); the reply makes it jump once; dragged sideways it walks that way; calm, it waves, jumps or reads every 8 to 18 s, never the same twice, and dozes after 10 minutes of quiet; waiting, done and failed still win over thinking; a single click opens the conversation, a double click, quick pokes and rubbing its head give a short reaction without opening it, and five quick clicks make it pout; when calm and 「自由走动」 is on it sometimes strolls 96 to 220 px and stays 16 px inside the work area, never while open, dragged, tucked or under the pointer (ADR 0087, ADR 0109) | M2 | `apps/desktop/test/pet-state.test.ts`, `apps/desktop/test/pet-edge.test.ts`, `packages/host/test/host.test.ts` |
| E2E-HERDER-CARE | From midnight to 5 a.m. the time line before the owner's message says "late at night" and asks for one line about sleep unless a reply since midnight gave it; the voice holds the care and plain-Chinese rules; no reply line ends with 「。」 (ADR 0088) | M2 | `packages/herder/test/memory.test.ts`, `packages/herder/test/herder.test.ts`, `packages/herder/test/style.test.ts` |
| E2E-HERDER-ACCOUNTS | The Herder's system prompt lists the connected 小红书 / 知乎 accounts and apps from the first turn, and is rebuilt on the next turn after one is signed in or removed; the prompt holds the rule for 小红书 / 知乎 links (ADR 0089) | M2 | `packages/herder/test/accounts.test.ts` |
| E2E-MEMORY-CATCH-UP | A memory job falls through to the next model when one fails and passes the failed one over for 10 minutes; a review reads from where the last finished one stopped, a chunk at a time (80 lines or 24,000 characters since ADR 0101), and queues the next chunk; at start a review is queued when the owner said things no review read (ADR 0090) | M2 | `packages/herder/test/memory-jobs.test.ts`, `packages/herder/test/models.test.ts` |
| E2E-OWNER-PROFILE | The Herder and reviews keep the owner's profile card one line per field without a lasting marker, a new line replaces the old, the card comes first with every turn (ADR 0101); a name typed in the first run before the herd runs is written to the card when it starts; clearing a field removes it (ADR 0091) | M2 | `packages/core/test/memory-store.test.ts`, `packages/herder/test/memory.test.ts`, `packages/herder/test/memory-jobs.test.ts`, `packages/host/test/host.test.ts`, `apps/desktop/test/profile.test.ts` |
| E2E-PLUGINS | A plugin from a GitHub link is shown before install (commands, keys, skills, unused parts), installed with its key, its tools reach tasks through the gateway (only read-only ones without asking) and its skills are read through `tool_show`; the Herder reaches its read-only tools and skills through the catalog only after 「主管也能用」; off and remove clean up (ADR 0094, 0110) | M2 | `packages/host/test/plugins.test.ts`, `packages/herder/test/catalog-tools.test.ts`, `apps/desktop/test/plugins.test.ts` |
| E2E-MCP-WECOM | Scan once to connect office tools across WeCom services without changing the channel; Herder sees the connected app while its tools are available. Cancel or disconnect without exposing credentials or permitting stale tasks to call. A write waits for the owner and a deny never reaches WeCom. | M2 | `packages/host/test/host.test.ts`, `packages/host/test/wecom-account.test.ts`, `packages/host/test/pi-mcp.e2e.test.ts`, `packages/core/test/e2e/mcp.e2e.test.ts` |
| E2E-MCP-DINGTALK | A disconnected DingTalk account shows a 「连接」 button. A simulated browser authorization connects one user and organization without copying credentials to the UI. Task reads stay within the curated tools; every write needs a fresh Feishu owner decision. Deny, account change, or disconnect blocks a waiting write. A late status read cannot undo a cancel. | M2 | `packages/host/test/dingtalk-account.test.ts`, `packages/host/test/dingtalk-tools.test.ts`, `packages/host/test/dingtalk-approval.e2e.test.ts`, `apps/desktop/test/dingtalk-connection.test.ts` |
| E2E-HERDER-CONTEXT-PANEL | Each Herder request's provider usage is kept with the parts of what was sent (system prompt, memory, tools, folds, owner, Herder, tool results); the 上下文 tab adds them up per day with the cache hit rate and lists the items (ADR 0093) | M2 | `packages/core/test/store.test.ts`, `packages/herder/test/context-panel.test.ts`, `packages/host/test/host.test.ts`, `apps/desktop/test/herder-context.test.ts` |
| E2E-HERDER-CONTEXT-DB | Upgrading a version-16 `herd.db` copies it first, moves the Herder's conversation into `herder_messages` and `herder_rounds` with kinds and rounds and fills `herder_requests` from the stored replies; folds are saved as rows with the bookkeeping and come back from them after a restart; a compress range that cuts into a fold is refused, and an old cut is straightened only when the request stays the same (ADR 0095) | M2 | `packages/core/test/store.test.ts`, `packages/herder/test/context.test.ts` |
| E2E-HERDER-CONTEXT-TAB | The 上下文 tab is built from `herd.db` alone: the next request rebuilt as the Herder would send it, the folds placed where the model reads their summaries and nested as a tree, rounds, requests, use per day with cost and cache hits, messages a round at a time and a fold's originals; it answers `unchanged` until something is written (ADR 0096) | M2 | `packages/host/test/herder-context-view.test.ts`, `packages/host/test/host.test.ts`, `apps/desktop/test/herder-context.test.ts` |
| E2E-HERDER-WINDOW | The owner picks the Herder's working window (64K, 128K, 256K or the model's whole window); it never exceeds the model's, the 90 % fold follows it from the next request, other values are refused and the 上下文 tab shows 「工作窗口 128k（模型最多 1M）」 (ADR 0097) | M2 | `packages/herder/test/context.test.ts`, `packages/host/test/herder-context-view.test.ts`, `packages/host/test/host.test.ts`, `apps/desktop/test/herder-context.test.ts` |
| E2E-MAILBOX | A source's first look only remembers; later only new letters reach the Herder in one turn, quoted as other people's words; each is filed as now, digest or noted with a reason, only `now` is told, the turn starts no task, the digest comes once a day, three failed looks are told once; sources are added by the owner's word or on the 信箱 page (ADR 0099) | M2 | `packages/core/test/e2e/mailbox.e2e.test.ts`, `packages/herder/test/mailbox.test.ts`, `packages/host/test/mailbox-sources.test.ts`, `apps/desktop/test/mailbox.test.ts` |
| E2E-MAILBOX-ALL | Timers, mail, GitHub work and 小红书 are mailbox sources: a timer gives the Herder its words at the time (missed times once, `once` removed), a work source offers each letter with 「开任务 / 忽略」 or starts it after a trial run, a signed-out platform is skipped without failing, and old watches and schedules move in schema 19 (ADR 0100); on the 信箱 page a source opens in the same form to change, sending only what changed | M2 | `packages/core/test/e2e/mailbox.e2e.test.ts`, `packages/core/test/store.test.ts`, `packages/host/test/mailbox-sources.test.ts`, `packages/host/test/host.test.ts`, `packages/herder/test/tools.test.ts`, `apps/desktop/test/mailbox.test.ts` |
| E2E-MEMORY-PER-TURN | The system prompt never holds memory. Every turn (owner, answer, timer, letters, task result) brings the profile card, up to 1,000 characters of owner rules and decisions even on an unrelated turn, and up to six distinct search hits. The recall block reaches the model but never stays in saved conversation history. A review runs after about 20,000 tokens, keeps preferences without a lasting marker and the lesson of a correction, and replaces a changed entry. A task's lesson names the owner's project (ADR 0101). | M2 | `packages/herder/test/memory.test.ts`, `packages/herder/test/memory-jobs.test.ts`, `packages/herder/test/memory-vectors.test.ts`, `packages/herder/test/context-panel.test.ts`, `packages/core/test/e2e/follow.e2e.test.ts` |
| E2E-HERDER-FOLLOWS | A timer whose words say 「没有就不用说」 and whose reply only says nothing fits is held back by a separate SEND/QUIET check; a timer without such words is not checked; reading a GitHub issue brings its open, closed and merged pull requests (ADR 0102) | M2 | `packages/herder/test/herder.test.ts`, `packages/herder/test/lookup.test.ts` |
| E2E-HERDER-ALERT-CLOSES | A 「重试」 card is sent only for the owner's own waiting words and only once; when what it held runs it becomes 「刚才没连上模型，后来已经接着处理了。」 without a button; on start, and on a tap with nothing waiting, an old one becomes 「这条提醒已经过时，关掉了。」 and an unsent one is dropped (ADR 0037) | M2 | `packages/core/test/e2e/herder-alert.e2e.test.ts`, `packages/herder/test/herder.test.ts` |
| E2E-HERD-UI-CHOICES | The Herder's reply with a herd-ui block is drawn as components in the pet and in Feishu; a pressed choice reaches the Herder as the owner's answer and the card shows it; an unreadable block is rewritten once, then sent as words only (ADR 0074) | M2 | `packages/core/test/e2e/herd-ui-choices.e2e.test.ts`, `packages/host/test/pet.test.ts`, `packages/herder/test/herd-ui.test.ts`, `packages/channel-feishu/test/herd-ui-card.test.ts`, `packages/channel-feishu/test/herd-ui-fallback.test.ts` |
| E2E-HERD-UI-IMAGE | A picture the Herder shows as a Markdown image (or a herd-ui `image` item) is drawn in the text in the pet, copyable from a right-click menu (read only by main, only real pictures) and uploaded into the Feishu card, named by its path when it cannot be shown; a task result with a repaired block is said, not dropped (ADR 0075) | M2 | `packages/protocol/test/herd-ui.test.ts`, `packages/channel-feishu/test/herd-ui-image.test.ts`, `apps/desktop/test/open-file.test.ts`, `apps/desktop/test/markdown.test.ts`, `packages/herder/test/herd-ui.test.ts` |
| E2E-WESTOCK-QUOTE | Asking for market or ticker quotes is answered by `tool_call` on read-only `WESTOCK_QUOTE` when 腾讯自选股 is enabled (Smartbox lookup + GBK `qt.gtimg.cn` decode, no task started, for the Herder and a task alike), and pinned SHA-256 `westock` CLI install/removal + task `PATH` injection are verified (ADR 0076, 0110) | M2 | `packages/host/test/westock.test.ts`, `packages/herder/test/tools.test.ts` |
| E2E-DANJUAN-HOLDINGS | Connecting 雪球基金 requires risk confirmation before interactive login, detects expired `result_code: 300001` sessions as `signed-out`, reads multi-account fund holdings + `days`-day NAV returns through read-only `DANJUAN_HOLDINGS` (Herder and tasks alike, `tool_call`), and clears session on logout (ADR 0077, 0110) | M2 | `packages/host/test/danjuan.test.ts`, `packages/herder/test/tools.test.ts` |
| E2E-MODEL-PROXY | A model request goes through `HTTPS_PROXY` when the system has one and `NO_PROXY` does not name its host, and stays direct for `api.deepseek.com` by default and for loopback (including `[::1]`); invalid proxy settings produce a safe error without a direct retry ([ADR 0098](../adr/0098-model-requests-follow-the-system-proxy.md)) | M5 | `packages/herder/test/model-fetch.test.ts`, `packages/host/test/proxy.test.ts`, `packages/host/test/probe.test.ts`, `packages/herder/test/logins.test.ts` |
| E2E-MODEL-FOUND | Model services in Claude Code, CC Switch, Codex, DeepSeek Harness, Pi, OpenCode and environment variables are found without writing or running anything, merged by address and key, shown as small chips with only a key hint, and one is added with its key and listed models when the owner taps it; × puts one away across looks and restarts (a hash, never the key, in the config) and 恢复 brings them back (ADR 0107) | M5 | `packages/host/test/key-finder.test.ts`, `packages/host/test/host.test.ts`, `apps/desktop/test/found-services.test.ts` |
| E2E-TOOL-CATALOG | One catalog holds every source's tools and every task's `tools/list` is the same fixed set whatever the owner connects; `tool_search` matches names, toolkits and descriptions, names the service that is off when nothing matches, and lists the open connections for an empty query; `tool_show` gives a schema, and a skill whose file changed is refused; the Herder reaches read-only tools (`isReadOnly`) through `tool_call` and gets a tool error, not a card, for anything else; `connection_open` asks the owner on a card and does nothing until a second call without `why`, which starts the same work as 应用连接 and is refused when the owner was not asked first, answers `已经开着了` when open, does nothing on 不用, and cannot close one (ADR 0110) | M2 | `packages/core/test/tool-catalog.test.ts`, `packages/core/test/mcp-gateway.test.ts`, `packages/herder/test/catalog-tools.test.ts`, `packages/core/test/e2e/tool-catalog.e2e.test.ts` |
| E2E-DOCS | An article an agent writes in `~/.agentherd/docs` shows on the 文档 page with its title, conclusion and body; folders, pins, rename, move and delete change the files and each change is a Git commit, including nested Unicode names on Windows. Root and hidden item removals are refused; `DOCS_CHECK` names missing pictures and broken blocks with line numbers; main serves pictures and HTML only from inside the folder; the owner edits an article in place, it saves as the owner types and is committed once after the owner stops, and a save never overwrites what an agent wrote meanwhile; a block's handle menu turns the block into another kind (keeping its text), duplicates it, adds a line below it or deletes it; an article an agent finishes is told once in the Herder's conversation with an 打开 item (ADR 0108) | M5 | `packages/host/test/docs.test.ts`, `packages/core/test/e2e/tell.e2e.test.ts`, `apps/desktop/test/docs.test.ts`, `apps/desktop/test/doc-blocks.test.ts` |
| E2E-AGENT-OWN-MODELS | An agent with its own sign-in and models (Antigravity, DeepSeek Harness) starts with an empty model list and no model env; a model the owner names is set in its session (matched to the agent's model ids) and shown on the task; Antigravity is found in `~/.local/bin` and runs with settings that ask first (ADR 0104); DeepSeek Harness is found from the installed app before `PATH` and runs read-only (ADR 0106) | M2 | `packages/core/test/e2e/model.e2e.test.ts`, `packages/host/test/agents.test.ts`, `packages/acp-client/test/connection.test.ts`, `packages/acp-client/test/mapping.test.ts` |
| E2E-AGENT-ZCODE-PREPARE | New, loaded and replacement sessions confirm `build` within one timeout before any work, including queued follow-ups, replay and summaries. Mode or minimum stable bridge version cannot be overridden. Disagreement, timeout or exit prevents dispatch. Drift starts shutdown before approval cards are updated. Session lifecycle operations are serialized; MCP initialization and listing remain available during setup, but calls are refused until ready. A named model must be confirmed as effective, including on recovery; an unconfirmed model prevents dispatch. (ADR 0112) | M2 | `packages/core/test/e2e/prepare.e2e.test.ts`, `packages/acp-client/test/connection.test.ts`, `packages/host/test/agents.test.ts` |
| E2E-AGENT-ZCODE-ACCOUNT | A fresh explicit owner request authorizes only the owner's complete work text and model, once. Only the matching answer to AgentHerd's dedicated ZCode folder card carries that grant to the selected directory; a generic question cannot. Herder follow-ups carry the full fresh owner message naming one saved task by title, full ID or eight-character ID. Tool arguments and non-owner triggers cannot grant authority. Ordinary tasks never fall back to ZCode, and an unavailable saved ZCode task stops without substituting another agent. (ADR 0112) | M2 | `packages/herder/test/tools.test.ts`, `packages/core/test/e2e/prepare.e2e.test.ts` |
| E2E-AGENT-ZCODE-WEBFETCH | An identifiable ZCode WebFetch request with a safe, validated `rawInput.url` shows that destination and needs the owner's one-time decision in any mode unless already denied. A missing or unsafe destination cancels without a card; title text cannot supply it. (ADR 0112) | M2 | `packages/core/test/pipeline.test.ts`, `packages/core/test/e2e/prepare.e2e.test.ts` |

### E2E-PET-DRAG platform verification

A Windows Electron check with a temporary profile and stub host restored Claude
on both edges of a 1536 by 816 DIP work area. The resting image measured 56 by
100 CSS pixels. Its hand line was within one DIP of each edge. Restoring applied
no animation. A hover event showed the full figure at the same window x. After
leaving, the full figure was still visible at 400 ms and the returning grip used
a 300 ms animation. On each side, a native mouse click in a transparent corner reached
the window behind the pet. The `pet-dock-controls` fixture also checks Miku's
tilted frame: on each side between 75 and 85 percent of sampled points inside the
figure box hit the pet and the rest pass through. macOS visual verification
remains pending.

### E2E-NOI-BRIEF — Delegate a task with a subscription source

Given a saved topic and incoming subscription letters, the owner receives evidence IDs and
links in a requested brief. Their vote changes the next brief. The morning digest retains
other actionable letters. The owner can start a worker with one cited item and a question.
The report has the owner's question as its title and the transcript contains the source
link. An unknown ID or an inbound message from someone else starts no worker.

The fake channel, real core and mock worker exercise this path in
[mailbox](../../packages/core/test/e2e/mailbox.e2e.test.ts) and
[relay](../../packages/core/test/e2e/relay.e2e.test.ts). The
[tool test](../../packages/herder/test/mailbox.test.ts) checks the owner's conversational
retrieval and the boundary on a letter-triggered turn. A [CLI profile isolation test](../../packages/cli/test/brief-import.test.ts) populates a first profile, opens a fresh one, and checks that its subscriptions, preferences and task list start empty.

### E2E-NOI-TEAM — Compare selected sources and resume a saved team

The owner previews a comparison, starts it and receives the run ID before the result.
A new slot admits the next reader as soon as a reader finishes. A quote from another
source fails validation. Other completed cards survive a restart. An owner can resume
missing steps, review the source links, recall the report later or forget the snapshot.
An inbound letter or someone else's message cannot authorize a start or recall.

The [owner channel test](../../packages/core/test/e2e/mailbox.e2e.test.ts),
[coordinator tests](../../packages/core/test/research-team.test.ts),
[Herder tools](../../packages/herder/test/mailbox.test.ts) and
[CLI model endpoint test](../../packages/cli/test/research-team.test.ts) exercise
these paths. The [offline source comparison](../subscriptions.md) includes a notice with no supporting passage.

### E2E-NOI-WORK — General owner goals and real file delivery

An owner imports a plan and starts it from the CLI. Tool work is forwarded to the running
local host. An ACP child uses the selected workspace. The coordinator checks the promised
file and records the native task ID and receipt. An outsider's message starts nothing.
Completing and reopening the team cannot reissue its accepted action. The same scheduler
supports independent outputs, a join, text-only requests and explicit reconciliation.
For a text plan with no initial inputs, use the quantities in the goal and shared
context to calculate a shortfall. Pass it to the note writer. Withhold one quantity
and confirm the writer waits for clarification.
[CLI-to-host test](../../packages/cli/test/work-team.test.ts),
[Herder tool boundaries](../../packages/herder/test/work-team.test.ts) and
[scheduler tests](../../packages/core/test/work-team.test.ts) cover these behaviors.

### E2E-NOI-CONTEXT — Recover a missing detail from an earlier delivery

An intermediate step passes on a meeting time but omits its format. The invitation worker
can find the organizer's earlier notice and request a passage by reference. Check that the
initial packet omits the format, the reply includes it and the saved read identifies the
correct version and range. An unrelated task and a later turn cannot read it. After restart,
changing a separate source invalidates the worker that consulted it and its consumers.
Preserve an independent result whose worker could have consulted it but never did.
[Runtime tests](../../packages/core/test/work-context.test.ts) and
[gateway test](../../packages/core/test/e2e/mcp.e2e.test.ts) cover these cases.

### E2E-NOI-CODEX — Follow and hand off a selected Codex thread

Choose one visible thread, inspect an older page, then receive one notice as the
latest turn finishes. Check that summaries exclude private items. A new version,
account visibility loss or a changed model prevents silent reuse. Transfer a reviewed
excerpt and confirm no worker ran. Disconnect during a read and confirm it cannot
restore the selection. See [session tests](../../packages/host/test/codex-sessions.test.ts).

### E2E-NOI-LOCAL-RECALL — Start a conversation while the memory model loads

Hold model loading open. Verify that the first search returns an existing keyword hit
before releasing the loader. Then finish the load and check the next request can
compute a vector. Only one loader should run. See the
[host test](../../packages/host/test/embedder.test.ts).

### E2E-NOI-CALENDAR — Review future work and recheck it at dispatch

Use [the host with a fake clock](../../packages/core/test/calendar.test.ts) to preview
a goal. Check that existing entries stay local and no timer exists until confirmation.
Insert a conflicting entry and reject the stale preview. Check rollback on a failed batch
and on a failed reminder enqueue. Pause, deliver the team task, then resume. Skip the
obsolete check and dispatch the review once. Confirm that an expired or unavailable
action never masquerades as completed work. Inspect the history and the owner command.
Check weekly projections with [the desktop tests](../../apps/desktop/test/calendar-days.test.ts).

### E2E-NOI-CATCHUP — Decide once after a missed recurrence

Simulate a stopped mailbox, three missed intervals, and a restart just inside the configured window. Dispatch the latest occurrence at most once and keep the next fixed boundary. Outside the window, retain a skipped record without a notification or model call. Verify default behavior, quiet hours, no model, owner runs and limit-only edits in the [calendar lifecycle](../../packages/core/test/calendar.test.ts). Compare local weekday and interval arithmetic with [iterated occurrences](../../packages/core/test/schedule-window.test.ts). Check the [weekly display](../../apps/desktop/test/calendar-days.test.ts) against expanded reminders.

### E2E-NOI-FUTURE — Maintain a delegated goal

Use [a synthetic team and a local clock](../../packages/core/test/future-plans.test.ts).
Delegate an agenda. Avoid an existing appointment without passing it to the model.
Restart, resume the draft and deliver once. Check that an unchanged team costs no
further calls and that a delivery wakes a waiting plan. Pin a time, add a note,
pause and enter quiet hours. Verify that stale actions and in-flight replies cannot
override a newer decision. Check the deadline, missing model, invalid output,
questions, stop, both limits and the local day change. Verify [owner-only
delegation](../../packages/herder/test/future-plan.test.ts) and the
[weekly projection](../../apps/desktop/test/calendar-days.test.ts).

Check that quiet hours, reminders and another plan affect a proposed review. Preview it without writes. Reject a stale repair after another event arrives. Restore a first draft that could not be scheduled, extend the deadline and keep the original budget. Compare 512 generated schedules with explicit occurrences in [calendar tests](../../packages/core/test/future-rhythm.test.ts).

### E2E-NOI-BOARD — Inspect, copy and run part of a graph

Build a text plan and a copy. Check that no answer, permission, result or side effect transfers between them. Dispatch to a target only, resume through the join and preserve an unrelated step. Compare desktop, team summary and personal recap. Test stale versions, interrupted calls, text-only controls and evidence ranges in [board tests](../../packages/core/test/work-board.test.ts), [layout tests](../../apps/desktop/test/work-layout.test.ts) and [designer tests](../../apps/desktop/test/work-designer.test.ts).

### E2E-NOI-DIRECTORY — Find an older task and its open requests

Create more than twenty teams, page across a concurrent insert and match by ID or normalized goal. Answer a single question. Check the local count after a separate connection edits the database. Confirm the count projection has no content. Stop one planning request and reject a late result from the provider. See [board tests](../../packages/core/test/work-board.test.ts), [host tests](../../packages/host/test/host.test.ts) and [review tests](../../packages/core/test/work-review.test.ts).

### E2E-NOI-REVIEW — Confirm a draft or correct a delivery

Hold one text step for review and run a parallel branch. Reopen the database. Confirm a changed draft and assert that an existing delivery gate sees only the approved text. Reject stale approvals, plain answers and retries. Check both actual readers and unread siblings after editing a source. See [review tests](../../packages/core/test/work-review.test.ts).

### E2E-NOI-QUESTIONS — Continue the correct branch after a restart

Block two independent workers for facts. Restart, answer one code and explicitly continue. The other branch must still wait. Verify redaction, code retirement, full-width punctuation, invalid model replies and no tool activation in [question tests](../../packages/core/test/work-questions.test.ts).

### E2E-NOI-GATE — Follow a delivery without polling a model

Use [future plan tests](../../packages/core/test/future-plans.test.ts) to wait across a restart for one named delivery. Verify zero pre-delivery calls, isolation from sibling changes, pinned times, quiet hours and withdrawal of old questions. Replay the [offline demonstration](../../scripts/noi-collab-demo.ts). Change a source, rerun three of five steps and compare the full resulting package to a fresh run.

### E2E-NOI-RECOMPUTE — Compare every output with a clean execution

Use the [offline scheduling suite](../../scripts/noi-schedule-eval.ts) to generate 64 graphs and perturb one numeric input per graph. Check affected steps against an independent calculation, compare full and selective execution, and repeat under tight per-round budgets in a separate store. Every output, read count and call count in the bounded replay must match the original selective pass. See the [reference run](../coordination-evaluation.md).

### E2E-NOI-TIMING — Prefer a confirmed hour

Update three distinct plans on at least two target dates. Verify that a chat-generated edit has no vote and a repeated plan has only one. Apply the suggestion, restart, turn collection off, and reset the hour. Confirm automatic reviews move around appointments while owner pins stay fixed. Exercise the [timing rules](../../packages/core/test/future-rhythm.test.ts) and [calendar integration](../../packages/core/test/future-plans.test.ts).

### E2E-NOI-BUDGET — Continue under a hard call cap

Run with one call per round. Stop after a lookup, then resume generation without another selection. Repeat with changed evidence and concurrently failing workers. Verify usage by round in [budget tests](../../packages/core/test/work-budget.test.ts).

### E2E-NOI-TREE — Recheck before interrupting the owner

Open the Behavior tree page, select 提醒规则 and switch between the four simulated outcomes. Confirm that
no message or rule is written. Add a real reminder, pause from chat, reopen the page,
resume and verify a single notice. Inspect, then remove a repeat. Confirm that the QQ bot
is available under Connections and its private commands update this same tree.

Set a deadline watch and a review reminder for one team. During overnight quiet hours
the team blocks and then delivers. On leaving quiet hours send only the review reminder.
For a different team, report a block before its deadline with a command to inspect the step.
Check a missed repeat, pause, restart, rollback on enqueue failure and owner-only access.
With a fake QQ gateway, set a reminder in private chat, preview on desktop and receive
one fresh notice. The tests use [the real host and fake clock](../../packages/core/test/personal-tree.test.ts)
and [the QQ transport fixture](../../packages/host/test/qqbot.test.ts).

### E2E-NOI-GOAL — Follow an unfinished goal when the world changes

A calendar update moves a review from Friday to Wednesday. An independent description is already written. Only a live notice from a followed source can initiate an assessment. The owner sees the original constraint, an excerpt from the notice, the affected step and its consumer. A stranger's tap does nothing. The owner accepts, resumes the run and receives a briefing with the updated date and the original description. A repeated tap, an expired card, an old plan version or a forgotten goal cannot change the plan. A muted source stays quiet across a restart.

A team with two named tool workers keeps their distinct assignments. A revised external step retains its child for explicit reconciliation. The CLI-to-host path verifies a real file written by the step's assigned ACP process. [Goal and branch tests](../../packages/core/test/goal-team.test.ts) · [Native tools](../../packages/herder/test/work-team.test.ts) · [CLI and file test](../../packages/cli/test/work-team.test.ts)

### E2E-NOI-RECAP — Read the same delivery with a changed personal preference

A team delivers a JSON record and a letter after an internal preparation step. The owner reads a numbered recap, edits the reply style and reads it again, then forgets the field. Both originals and all attempt counts stay identical. The recap model sees the terminal passages and one style value. An obsolete or invalid selection yields either the current default excerpts or an indication that the delivery changed. [Recap tests](../../packages/core/test/work-recap.test.ts) · [Owner-only chat tool](../../packages/herder/test/work-team.test.ts)

### E2E-NOI-DESKTOP — Work without pairing a chat account

Start with a fresh profile. The host accepts a desktop command, saves the owner's preferred name and schedules a timer before any remote adapter is created. Pair and unlink a test bot. The original host, timer and profile remain available and the desktop still answers. A different account or a replaced bot cannot answer an owner card. Local approvals keep their original provenance. [Host lifecycle](../../packages/host/test/host.test.ts) · [Transport and cards](../../packages/host/test/pet.test.ts)

### E2E-NOI-QQBOT — Continue the desktop conversation in QQ

Pair a dedicated bot by scan and by manual entry in separate test runs. Replace a scan and deliver its stale callback. Verify that the old shared action, a legacy binding and a reserved app ID never open a gateway. Send the displayed code in a private chat. Verify that only the paired sender can submit a command, see a text reply and answer a current choice. A group, a duplicate event and a replaced connection start no work. If the model returns an empty direct answer, the owner gets a retry prompt. Pause, restart and resume. Unlink QQ while desktop and Feishu remain usable. Check that other clients' files stay intact and that both paths remove the local secret on unlink.

[Host and pairing](../../packages/host/test/qqbot.test.ts) · [Text channel](../../packages/channel-qqbot/test/channel.test.ts) · [Empty replies](../../packages/herder/test/herder.test.ts)

### E2E-NOI-KEY-FILE — Use a provider key without importing it

Launch with a temporary key file. Check that only the intended built-in service resolves
the key, including when a custom service has the same ID. Verify that the file path is
removed from the host environment, no credential is saved, and malformed input is ignored.
See the [host configuration test](../../packages/host/test/config.test.ts).
