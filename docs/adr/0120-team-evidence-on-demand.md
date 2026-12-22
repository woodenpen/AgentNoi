# 0120. Read earlier team deliveries on demand

Status: Accepted

An organizer confirms a meeting time and format. A scheduling worker passes on only the time. A later worker drafting the invitation needs a way to recover the format. Copying full conversations into every assignment would expose unrelated material and accumulate the cost of earlier work.

## Handoffs

Keep a compact state and the redacted delivery as separate fields of the saved step. The state contains short passages about decisions, constraints and open questions. A worker can supply them in a leading `NOI_STATE` line on a long answer. The host checks that each passage occurs in the delivery. This checks the wording only. Without a header, the host keeps short answers intact and uses the beginning and end of long answers. The total state text budget is 640 UTF-16 code units. The host can derive the same projection from an older saved step.

The owner and personal recap still use the full delivery. A reader receives the shared goal and context, relevant amendments, its own assignment, direct input states and a list of available sources. Each source names a step, a short deliverable description, length and revision-specific reference. A reference includes a digest of team ID, step, producing revision, attempt, body and receipt metadata. The host separately checks membership and current version. The reference alone grants no access.

## Who can read what

- A worker may look up completed steps along its `needs` paths, including earlier ancestors. A plan can add a separate branch through `contextFrom`. The scheduler waits for that branch, checks for cycles and advertises its selected step only. Extra permissions do not propagate through the graph.
- A text worker checks for gaps only if a source has material beyond the current inputs. It returns a missing fact and a source key, or empty fields if it has enough. The host resolves the key to the offered version and appends the page. Sources fully present drop out of the next selection. The delivery call sees the inputs and requested pages. All calls share one 75-second deadline. The extra selection call costs latency and model usage even if no source is opened.
- A tool worker uses `herd_evidence` under its existing task token during the first turn. It stays in its existing session. A worker without the gateway receives full direct results and no lookup access.
- The request supplies a listed reference, an optional case-sensitive literal query and an optional offset. Return at most 3,200 UTF-16 code units, starting up to 320 units before a match, and a continuation offset when available. Avoid splitting surrogate pairs. Reject duplicate requests and cap each attempt at four reads. An unsuccessful search returns an empty excerpt.
- Only saved deliveries and receipt metadata are available through this path. Transcripts, arbitrary files, other teams and profile memory are outside its scope. Treat retrieved passages as data. Existing tool approval and workspace rules still apply.

## Changes and recovery

Record the source, version and half-open range in the consumer's latest attempt before releasing the page. This also checks the coordinator lease. A miss counts because a new version can change the search result. The read log omits the query and passage. Replacing an attempt resets its reads.

Revising an upstream step clears its state and delivery and invalidates the transitive consumers through both `needs` and actual reads. A branch advertised through `contextFrom` but never opened adds no invalidation edge. Existing external work still requires owner inspection. The team record keeps only the latest results and read references.

[Owner guide](../personal-task-teams.md) · [Runtime tests](../../packages/core/test/work-context.test.ts) · [Gateway test](../../packages/core/test/e2e/mcp.e2e.test.ts)
