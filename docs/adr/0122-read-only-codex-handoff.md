# 0122. Follow one Codex thread from desktop chat

Status: Accepted

The owner works in Codex and wants to check progress from the assistant. A handoff should preserve the visible facts a later worker needs without transferring control of the original session.

## Source and selection

The local host starts a dedicated [Codex app-server](https://developers.openai.com/codex/app-server/) over stdio on demand. Allow initialization, `thread/list` and `thread/turns/list`. There is no resume, write, approval or start-turn operation. A reader has a 12 MiB single-response cap, a 12 second request timeout and a 35 second idle timeout.

List current-account, unarchived metadata. Before reading a selected ID, look it up again under the same filter and require an exact match. Never accept a filesystem path from the picker. Render up to six turns per page. A separate read of the latest turn supplies progress and completed change filenames. Fall back to summaries when details are unavailable. An older page uses the cursor from its predecessor. The background watcher continues from the live head.

A second Codex server can mark another process's active turn as interrupted. For an ambiguous local turn, inspect at most the final MiB of the matching JSONL file under the canonical Codex sessions directory. Use lifecycle markers matching the turn ID only. When neither source establishes the state, report uncertainty. Completion describes the turn, without inferring whether the work succeeded.

## What crosses each boundary

- Extract visible user text, assistant commentary, replies and completed change basenames. Discard all other item kinds. Apply the common redactor, strip control characters and clip excerpts. Do not put raw frames or transport errors in logs.
- The desktop owner API exposes selection and previews. The agent tool catalog and paired channels cannot invoke it. Keep the thread ID, monitoring choice and deduplication markers in local state. Keep the transcript in process memory. A manual or scheduled refresh checks visibility again.
- Desktop notices describe a change. A separate opt-in permits generic end status in paired chats. Titles, messages, file paths and model replies stay out of these notices. There is no model in the polling path.
- An explicit question sends the preview, question and at most two recent exchanges from the same version to the displayed supervisor model without tools. Validate the model reference and excerpt version first. Clearing the connection cancels in-flight questions.
- An explicit transfer copies the reviewed excerpt into an ordinary pending text plan. The owner provides the goal. The plan treats the transcript as quoted data. Subsequent edits to Codex do not mutate it. Ordinary team visibility, execution and removal rules apply from that point. The assistant does not execute the plan until the owner requests it.

## Tradeoffs

Polling can miss short intermediate states. Very large turns can lose progress detail. Keyword and token redaction cannot detect all sensitive data. The preview lets the owner decide what to share. The local path is specific to current Codex installations and is optional for reading history.
