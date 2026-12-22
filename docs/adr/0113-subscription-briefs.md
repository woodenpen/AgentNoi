# ADR 0113 — Subscription briefs

Accepted in AgentNoi on 2026-12-06. Builds on the existing owner command and task paths. [Mailbox decision](0099-a-mailbox-for-the-herder.md)

## Context

Several feeds can link to the same announcement. An owner who follows a topic wants the original update and its sources in one place. The upstream mailbox already owns sources, polling, filing and morning delivery. It has enough information to produce a short, inspectable reading list.

## Decision

Rank retained letters from RSS, repository subscriptions and HN on the owner's machine. Use a saved topic and a reversible per-letter vote. The lexical score requires some topic overlap. A normalized URL identifies the same resource across sources. The best matching copy supplies the displayed excerpt; additional matching copies stay inspectable by ID. One explicit vote hides that resource and adjusts future scores for its source. The source prior is bounded.

SQLite schema 20 adds a checked vote column to existing mailbox letters. The owner's focus uses the existing state store. Old databases take the standard backup and transactional migration. Source removal and retention remove associated votes. Reimports of the same feed and provider entry ID do not change previous feedback or enqueue historical alerts. Snapshot import uses a single writer transaction, including source creation and delivery flags.

The natural-language agent can request three extracts during an owner turn. The scheduled digest uses the same ranker only on its current batch. The owner can hand a cited item to a worker by naming the letter, worker, folder and question. The normal runtime still manages the task. Its prompt receives the verified locator and the owner's question. A publisher cannot supply a worker, directory or task instruction through the feed.

## Consequences

The CLI works offline with a feed snapshot and each recommendation is reproducible from the same store. Word overlap misses cross-language intent and synonyms; URL identity misses mirrors, redirects and some versioned resource URLs. Source feedback can reward an entire feed after a vote on one item. The retained record limit bounds history. The replay and these limitations are documented in the [reading brief guide](../subscriptions.md).
