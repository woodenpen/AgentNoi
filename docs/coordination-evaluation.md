# Reproducing the team scheduling checks

The [offline suite](../scripts/noi-schedule-eval.ts) checks what remains in the team store after an input changes. It takes the outcome-based approach described in [Anthropic's guide to agent evaluation](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents). The workload was built for this repository.

Run from an installed checkout with Node.js 24.

```sh
pnpm noi:schedule-eval
node scripts/noi-schedule-eval.ts --json
node scripts/noi-schedule-eval.ts --start 17 --cases 1
```

Every generated graph has 6–12 steps, a fork, a join, a worker that reads optional evidence and another that can see the same source but skips it. Declaration order is shuffled. Workers sum small numbers from the assignments, handoffs and excerpts they actually receive. A separate function computes the correct subtotals directly from the input numbers.

1. Execute the original graph and verify all stored deliveries.
2. Change one input by a positive amount. Predict the exact set of changed outputs with the independent calculation. Check which deliveries the coordinator invalidates.
3. Run the affected steps. Build another team from scratch with the same change. Compare every step with the independent answer. Both paths use the same concurrency and a limit of 60 logical calls.
4. Start again from the saved revision in another in-memory database. Cap each round at 1–4 calls. Check the concurrency limit and compare the final results, total calls and evidence reads against the 60-call selective pass.

## Reference run

These are deterministic counts for cases 0–63 with scripted workers and real in-memory SQLite stores.

| Measure after the edit | Clean run | Selective run |
| --- | ---: | ---: |
| Graphs matching the independent answer | 64 / 64 | 64 / 64 |
| Steps regenerated | 577 | 356 |
| Evidence decisions plus generations | 960 | 611 |

The initial 960 calls to produce the old results are excluded from both columns. The selective run reuses 221 deliveries and saves 349 logical calls (36.35% of the clean rerun). In the tight-budget replay, 255 additional rounds produced the same answers with the same call count.

## Interpretation

The generated graphs deliberately include opportunities to reuse work. A single chain edited at its root may need to recompute every step. A model that consults more optional evidence may create more dependencies. Number of calls alone cannot predict latency, tokens or invoices. This suite makes no claims about the quality of a language model, external tools or user preferences.

Each failing case prints a reproduction command. The [offline collaboration example](../scripts/noi-collab-demo.ts) adds an owner question, a restart and a follow-up. The [review tests](../packages/core/test/work-review.test.ts) exercise draft acceptance, denial of stale decisions and correction of an earlier delivery.
