# 0116. Follow an owner's goal and revise only affected work

Status: Accepted in AgentNoi

An unfinished task can outlive a conversation. A source the owner already follows may change a requirement after one worker has finished. The assistant needs to decide whether to interrupt, show why a change matters and preserve useful work if the owner agrees.

## Scheduling and revisions

A team can use a default installed worker and explicit per-step assignments. A started run keeps its chosen profiles and project. Only ready steps enter a slot. Longer downstream dependency chains run first. Concurrent writers in the same project are serialized within the team. The owner can inspect the actual native child task. A project step that declares a file must supply an observed file receipt.

An owner revision claims the team's existing lease and invalidates the changed node and its transitive consumers. Independent deliveries and receipts stay usable. The next run supplies accepted changes in revision order to the branch concerned. An attempted external step retains its child ID and waits for inspection, an explicit retry or an owner-confirmed result. A saved quoted notice carries its letter ID as provenance and is treated as data by workers.

## Deciding when to ask

An owner binds a named, active sorting source to a saved goal. A live mailbox look can produce candidates after the subscription cursor. Old snapshots, timers, muted watches and delivered goals do not produce candidates. During a mailbox tick, a tool-free call to the configured team model compares a new notice with the goal, individual steps and previous changes. It identifies the affected step, a shared subject, a verbatim plan constraint, a verbatim notice excerpt and the practical consequence. The host verifies the step key, quotes and subject before it can surface a question. Dispatching mailbox work still goes through its ordinary independent policy.

SQLite stores the binding, cursor, plan revision and one outstanding suggestion per goal. Identical normalized notice text is deduplicated within the goal. A transient provider failure backs off. Malformed or ungrounded assessments are set aside. The owner sees both passages and the branches they might reopen. The owner can skip one event, mute this source just for this goal or accept the quoted evidence. Acceptance and the scoped change commit together. Running the modified plan is a separate owner action. Unanswered cards expire, and old or repeated taps cannot revise the plan after it changes, finishes or is deleted. Re-enabling a muted source starts at its current cursor.

The shared-subject check favors a low interruption rate. Aliases, paraphrases and cross-language notices can be missed. A verbatim passage can still support an incorrect inference. File receipts show that a file exists at inspection, while task-specific checks are needed to judge its contents. The workflow does not require fine-tuning a model.

[Owner guide](../personal-task-teams.md) · [Owner-channel tests](../../packages/core/test/goal-team.test.ts) · [Always-On Personal Intelligence](https://always-on-intelligence.github.io/) · [DeepSeek's event-driven prototype](https://github.com/deepseek-ai/dsh-superagent-prototype)
