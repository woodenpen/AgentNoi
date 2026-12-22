# 0114. Compare selected sources with verifiable excerpts

Status: Accepted in AgentNoi

## Context

The reading brief can send one citation to an ACP task. An owner comparing notices or release updates needs to see each claim alongside its source, gaps in coverage and the progress saved before an interruption. A group chat alone does not expose these facts.

## Decision

The owner selects two to four distinct subscription originals and asks a question. The Herder may propose a plan and recall previous work. An explicit owner start runs a dependency graph. A source reader sees only its excerpt. The editor receives the question and sorted evidence cards. The reviewer receives those cards and the draft. Roles in model mode are independent, tool-free requests to the configured Herder model. Local mode uses a deterministic extractor through the same contracts.

A single coordinator dispatches ready steps in source order, with a per-run width of two by default. It persists each validated result. A review can request one rewrite. An editor that omitted a supported card can use its normal retry to fill one field per evidenced source. An unknown citation, missing required field or unverified quote fails the step. The final report keeps the quotes, links and missing sources visible even when the reviewer accepts. Mechanical checks cannot establish relevance or entailment.

SQLite schema 21 stores the question, source snapshots, steps, model reference, accepted artifacts and recent transitions. A renewable token and expiry grant one writer per run. A resumed writer uses completed evidence again and retries unfinished work. A crash between receiving a provider response and saving the result can repeat that call. The owner can inspect or forget a run.

## Alternatives and consequences

An arbitrary model-generated graph could handle more task types. The dependencies for comparing a given set of sources can be validated in code and exercised offline. Sending the whole transcript to each role would also expose unrelated sources and make context costs grow with team size. The existing one-source worker remains available for tasks requiring tools, a working directory or a longer investigation. The team operates on subscription excerpts and cannot answer details available only in the full text.

See the [source comparison guide](../subscriptions.md) and [reading brief decision](0113-subscription-briefs.md).
