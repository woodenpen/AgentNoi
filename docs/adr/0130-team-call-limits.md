# 0130. Share a call limit across text workers

Status: Accepted in AgentNoi

## Decision

One explicit launch starts a round. The owner can set a width of 1–4 and a per-round limit of 1–60 logical calls for a text-only team. Both settings persist with that team. A single counter is reserved and checkpointed before each model request. Independent branches cannot use the same remaining slot. Failed requests consume a slot. The limit covers evidence decisions and reply generation only. Provider retries, planning, future reviews and external workers are outside this count.

On reaching the limit, let already issued calls settle and leave new work pending. If a worker is between evidence selection and generation, store the assignment fingerprint, which operation comes next and the existing read ranges. When resumed, rebuild the current assignment. Reuse the ranges only if the fingerprint, source versions, scope and bounds agree. A revision removes affected checkpoints. This supports progress even with a one-call limit.

The last twelve rounds keep start and end times, scope, concurrency, counts, outcome and optional target key. No request bodies, model replies or original evidence enter these statistics. An interrupted run is identified from the lease and the next successful launch. The metrics are local, with no external exporter.

## Prior art

[Pydantic AI usage limits](https://ai.pydantic.dev/api/usage/) distinguish framework requests from provider attempts. The [OpenAI Agents SDK tracing guide](https://openai.github.io/openai-agents-python/tracing/) describes controlling sensitive content in traces.

## Consequences

The owner can inspect how many steps ran and which results were reused. The counts describe logical calls, not costs, token counts or network transactions. Old saved teams start collecting metrics on their next launch.
