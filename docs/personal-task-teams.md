# Working with a general personal task agent

A team starts with a goal and the outcome the owner wants. It can produce several separate deliverables. For example, a club organizer can ask for a common meeting date and an invitation, a maintainer can turn the same changes into customer-facing release notes and internal checks, and someone doing expenses can ask for a report in their own folder. All three use the same coordinator.

## Entry points

Use Node 22.18+ and pnpm. After `pnpm install --frozen-lockfile`, run `pnpm noi:demo`. It uses an isolated temporary home. For a real task, configure the supervisor's model in the desktop settings. Install or select a normal ACP worker when the task needs tools. A folder task can use the desktop or paired host's ordinary approval surface.

| Owner action | Command or behavior |
| --- | --- |
| Delegate in natural language | The Herder can use `team_plan`, `team_run` and `team_recall` independently of mailbox configuration. The owner’s original words become the saved goal. A simple request can use the existing direct answer or single-worker path. |
| Preview or act | `/team plan GOAL` saves a plan. `/team do GOAL` can start it immediately. Steps needing an unselected worker or folder leave the plan available to run later. |
| Request a text delivery | `/team do --text GOAL` asks for work using only supplied information. A completed text draft has no external action receipt. |
| Require a file | `/team plan --file reports/summary.md -- GOAL` binds a required project output independently of the model. The host needs the owner-selected folder before executing the plan. |
| Execute the plan | `/team run ID --width 2 --agent PROFILE --dir ABSOLUTE_FOLDER`. The folder option comes last and can contain spaces. Width defaults to two and can range from one to four. |
| Read progress or return tomorrow | `/team list`, `/team show ID` and `/team show ID STEP`. The last shows a step's saved output and its associated child task or file receipts. |
| Read a recap for yourself | After delivery, ask for a personal recap or enter `/team recap ID`. The assistant selects keyed excerpts from the original outputs using your current reply preference. Open a step to see the full original. [Recap design](adr/0117-owner-recaps-of-team-deliveries.md) |
| Continue or reconcile | `/team resume ID` keeps completed steps. For an interrupted tool action, inspect its linked task. Use `/team retry ID STEP` to explicitly repeat it or `/team resolve ID STEP verified result` to supply the checked outcome, then resume. `/team forget ID` removes a saved team when it has no active lease. |
| Use the local CLI | Replace `/team` with `node packages/cli/bin/agentherd.ts team`. Text tasks can run standalone. Executing a plan with outstanding ACP steps forwards the request to the running desktop host over its existing local socket. A connection failure does not start a second host. |

To compare items from feeds you selected, use `/team compare help`. The general task planner works with an empty mailbox. [Subscription commands](subscriptions.md)

## Try your own goal

From the desktop or Feishu, enter `/team do --text` followed by a request and the facts it needs. With a local model service, the following command creates an empty temporary profile, sends your goal through the normal CLI planner and text workers, prints the plan and results, and removes the profile when it exits. Supply the model alias registered on your service. A blocked run exits unsuccessfully and includes the recorded reason.

```sh
pnpm noi:work-live http://127.0.0.1:8080/v1 MODEL --goal "I have 19 tickets and 24 guests. Tell me how many more tickets to book."
```

For work on real files, use a project step with a selected folder and worker. [File example](../scripts/noi-work-demo.ts)

## A plan that you can edit

Save this example as `plan.json` and run `node packages/cli/bin/agentherd.ts team import plan.json`. Use the printed team ID to execute it. The same input works with an empty mailbox.

```json
{
  "goal": "Prepare the volunteers for our open day",
  "context": "Doors open at 09:00. Two volunteers greet visitors and one manages registration.",
  "steps": [
    { "key": "assign", "mode": "text", "task": "Allocate the three volunteers.", "deliverable": "A duty roster.", "needs": [] },
    { "key": "welcome", "mode": "text", "task": "Draft the welcome announcement.", "deliverable": "A short announcement.", "needs": [] },
    { "key": "brief", "mode": "text", "task": "Combine both outputs.", "deliverable": "A briefing the organizer can share.", "needs": ["assign", "welcome"] }
  ]
}
```

Step keys are unique lowercase identifiers. A graph contains 1–12 steps. Forward references are allowed in imported graphs. Duplicate keys, missing dependencies and cycles are rejected before saving. The CLI planner identifies the required access separately from producing the task graph. The owner can state a text or file requirement explicitly. If the model's first graph has invalid references, a second attempt can give ordered phases. Parallel work is allowed inside a phase and the next phase waits for its predecessor. [Plan representation and validation](../packages/core/src/work-plan.ts)

| Step mode | Work it can perform | What the coordinator saves |
| --- | --- | --- |
| `text` | The configured Herder model can ask for earlier delivery excerpts and draft a result | Concrete text or a blocked reason |
| `agent` | An installed ACP worker in its own scratch workspace, subject to existing permissions | The original task reply, native report details if present, and a linked child task ID in the team record |
| `project` | An ACP worker in the owner-selected project, including workspace synchronization | The reply plus checked receipts for declared file outputs. For example add `"files": ["agenda.md"]` to a project step. Paths are relative to the project. |

## Inspect a team without a terminal

The [desktop walkthrough](quickstart.md#team-workspace) builds a graph, explains the two kinds of edges, waits for a missing fact and revises one branch. In chat, find unanswered items with `/team pending` and address one with `/team answer CODE ANSWER`. A team resumes only when asked. The owner may also use `/team run ID --width 2 --calls 4` for a text-only team. The first value limits parallel steps and the second limits logical model calls across one launch. The same team retains both settings.

Use the desktop search control to browse older teams by goal or ID. In a text-only plan a step may declare `"requireReview": true`. This holds a completed draft for the owner to review on the desktop. A plain answer cannot release the draft. See [owner review](adr/0131-text-review.md) for the treatment of edits, stale versions and selective invalidation.

An [offline replay](../scripts/noi-collab-demo.ts) compares a selective rerun with a new run. Execute `pnpm noi:collab-demo` or `node scripts/noi-collab-demo.ts --json`. The counts describe this scripted graph. Runtime, model quality and cost depend on the actual task and provider.

## Scheduling, memory and failure

The graph can have several terminal outputs. The coordinator favors the ready step with the longest remaining dependency chain, assuming equal step lengths. Ties keep declaration order. As soon as a slot opens another ready step can start. Independent scratch or text workers can overlap. Within one run, only one project step at a time accesses the selected folder. A slow sibling delays only the steps that depend on it. This priority is a heuristic. Model latency, I/O and owner approvals can vary. [Scheduler](../packages/core/src/work-team.ts)

A worker sees the owner goal, shared background, its acceptance target and a compact handoff from each direct predecessor. Task progress, original redacted deliveries, handoffs, lookup records, child IDs and file receipts survive restarts. The host keeps native ACP transcripts and personal memory separate. [Storage](../packages/core/src/run-store.ts) · [ACP handoff](../packages/core/src/work-acp.ts)

A renewable lease allows one coordinator to write each run. Text work can be retried on resume. A tool call interrupted between doing work and saving its result may already have changed the environment. That step waits for an explicit retry or a verified owner result. Project receipts resolve real paths under the selected root and record regular-file size. They prove the file was present on inspection. They do not prove who wrote an existing file or that its contents meet the owner's standard. Add a separate task-specific check for those properties. The expense demo actually reads the generated report and checks its computed total.

## Recover a missing detail

Run `pnpm noi:context-demo`. Two schedule entries say “Friday 15:00”. The invitations must differ because one original notice says “online only” and the other says “in person only”. The invitation worker can open the earlier notice even though the scheduler left out the format. In the third trial the schedule already includes the format. The demo checks the day, time and meeting mode, an exact match for the organizer's format phrase, and the expected number of reads. It scores these separately and requires all three checks for a pass.

The default demo uses scripted responses with the real coordinator and an in-memory store. To let a local model handle the invitation, run `pnpm noi:context-demo http://127.0.0.1:8080/v1 MODEL_ALIAS` against a compatible local endpoint. The earlier deliveries stay fixed. The model can miss a gap or read unnecessarily. The command reports each case and returns a nonzero status on a failed check.

Use `/team show ID STEP` to inspect the original result, handoff, open questions and the latest attempt's source references and character ranges. The source version in a read matches the producing step's delivery reference. An earlier version may no longer be available after revision.

In a plan, `"needs":["schedule"]` passes along the schedule state and makes its ancestors available for lookup. Add `"contextFrom":["venue"]` if the worker may also need a separate venue check. Both steps must finish first. Only the named extra delivery is available from that branch. Revising the venue check affects workers that looked it up, including unsuccessful searches, and their downstream consumers.

Each attempt allows four reads with up to 3,200 UTF-16 code units per read. A text worker can spend an extra model call deciding whether more context is needed. An ACP worker can call `herd_evidence` during its first turn. Workers without the gateway receive complete direct deliveries. Lookup covers saved worker replies and file receipts. Reading the contents of a project file still requires normal workspace access. [Design](adr/0120-team-evidence-on-demand.md)

## Change an ongoing goal

- Assign installed tool workers by step at launch, e.g. `/team run ID --assign inspect=pi --assign write=codex --dir ABSOLUTE_FOLDER`. The unassigned tool steps use the selected default. A running team keeps its worker assignments and folder.
- Revise one requirement with `/team revise ID STEP CHANGE`. Changed steps and all consumers need a fresh result. Completed independent branches keep their outputs. Previously attempted external actions wait for you to inspect their linked child and explicitly retry or reconcile them.
- Use `/team sources` to list active sources and `/team follow ID SOURCE` to associate one with this goal. As new live notices arrive, the model considers each alongside the saved plan. A suggestion needs a shared subject and support from both texts. Historical imports stay out of these follow-ups.
- The owner can apply the proposed change to the plan, skip one notice or mute the source for this goal. After applying, `/team resume ID` executes ready steps. `/team watches ID` shows bindings and recent decisions, `/team unfollow ID SOURCE` mutes, and following again starts with future notices. Ordinary unanswered suggestions close after the configured interval, 60 minutes by default.

`pnpm noi:follow-demo` exercises the two paths together. In this fixture the schedule is tried twice, the exhibit label once and the final briefing once. The final briefing includes the new date and original label. [Design and limits](adr/0116-team-revisions-and-goal-follow-ups.md) · [Owner-channel regression tests](../packages/core/test/goal-team.test.ts)

A Windows CPU replay used Qwen2.5-3B-Instruct Q4_K_M through the normal local model adapter for the notice decision. Source events, text workers and owner button clicks were fixtures. This example was used while developing the prompt and grounding check.

| New notice to the unfinished exhibition goal | Observed owner question |
| --- | --- |
| The city library has new opening hours. | None |
| The exhibition review will still take place on Friday as planned. | None |
| The exhibition review has moved from Friday to Wednesday. | Asked whether to revise the schedule and briefing. The saved plan and the notice were both shown. |

An earlier quote-only version asked about the library. Requiring a verbatim full subject phrase then missed the real change because the model called it “exhibition schedule” while the letter said “exhibition review”. The current check retains identifying subject words and checks them against both passages. Entity aliases can still be missed and similar names can be confused. These three examples support a demo, not an estimate of general notification quality.

## What was exercised

- `pnpm noi:demo` runs three fixture plans through the owner channel. Meeting availability has a two-input join; release notes have two separate terminal outputs; an ACP child reads an expense CSV and produces a Markdown file. The amounts 36, 24 and 10 are checked against the saved total of 70. The two text examples use deterministic responses, and the expense worker is a deliberately small test executable. [Demo](../scripts/noi-work-demo.ts)
- `pnpm noi:eval` exercises graph validation, scheduling, context isolation, interrupted work, desktop-style owner permissions, and CLI-to-host dispatch, then runs the optional subscription replay. [Scheduler tests](../packages/core/test/work-team.test.ts) · [Herder tools](../packages/herder/test/work-team.test.ts) · [CLI and ACP test](../packages/cli/test/work-team.test.ts)
- `pnpm noi:work-live http://127.0.0.1:8080/v1 MODEL` runs fresh owner goals through the real command, configured model and SQLite. It uses synthetic owner inputs and a temporary home. Reading the individual results matters: a model can propose unnecessary tools, misunderstand a constraint, or claim an action it could not take. [Qualification script](../scripts/noi-work-live.ts) · [Recorded results](experiments/noi-general-work.json)

Two research ideas shaped the design. Magentic-One uses a general orchestrator to track progress and coordinate specialized workers across varied tasks. Here the saved graph and step outputs make the work visible to the owner. LLMCompiler separates planning from dependency-aware dispatch. Here graph validation and scheduling are deterministic, while the model proposes the decomposition. Neither paper's benchmark numbers are attributed to AgentNoi. [Magentic-One](https://www.microsoft.com/en-us/research/publication/magentic-one-a-generalist-multi-agent-system-for-solving-complex-tasks/) · [LLMCompiler, ICML 2024](https://proceedings.mlr.press/v235/kim24y.html)

The recorded local model was Qwen2.5-3B-Instruct Q4_K_M on Windows CPU. With the final worker prompts, the meeting goal correctly yielded Tuesday and a draft invitation. The release notes included both supplied changes but invented improved error handling. Both project examples stayed at the planning stage with no selected folder. In an earlier 0.5B run, a text worker claimed it had saved a file despite having no file access. A text-only result is explicitly labeled, and the explicit file contract now requires an observed artifact. These four prompts were used during development. [Exact prompts, plans and outputs](experiments/noi-general-work.json)
