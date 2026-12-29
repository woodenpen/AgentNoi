# 0127. Inspect and resume a team from the desktop

Status: Accepted in AgentNoi

## Decision

The desktop calls the local host's `workBoard` method. It can request a text plan, define one by hand or save a copy of a text graph with a new goal. A new graph carries step instructions, deliverables, optional input questions and edges. Only those fields can be copied. No earlier results, owner answers, approvals, workers, profile paths or project files are copied. Saving is local. An explicit launch is required for execution.

A single graph projection computes levels for display and remaining chain lengths for dispatch. Both a direct predecessor and an optional evidence source must be ready before a consumer starts. A direct edge carries a handoff. An optional edge offers a catalog entry. On changes, only direct edges and actual reads propagate invalidation. A declared source is internal to the graph even when no consumer opened it. All output surfaces use the same final steps.

The board shows a list of recent teams and one selected result, including current evidence excerpts and a bounded event log. An invalidated range cannot reveal the corresponding bytes of a replacement. A partial run includes just the chosen step and its prerequisites, reusing deliveries. A version derived from the inspected state is checked under the coordinator lease. Pausing targets an exact launch. All worker and project actions still use the existing owner channel and approval pipeline.

A required input prevents dispatch until the owner responds. A hosted text worker returns a validated `deliver` or `ask` object. A malformed reply blocks the step. Adapters using tagged text may request `NEEDS_INPUT`. Transport failures cannot create questions. Each question has an ID, and at most six redacted answers stay with that step. Saving an answer never executes the team. Revisions retire codes for affected steps.

## Prior art

- [LangGraph interrupts](https://docs.langchain.com/oss/python/langgraph/interrupts) illustrate resuming a specific outstanding question.
- [n8n partial runs](https://docs.n8n.io/workflows/executions/manual-partial-and-production-executions/) and [workflow templates](https://docs.n8n.io/workflows/templates/) illustrate inspecting individual steps and reusing a design.
- [LangSmith Studio](https://docs.langchain.com/langsmith/studio) illustrates inspecting a graph before changing it.

## Consequences

The store remains authoritative. The renderer has no database, shell or direct model access. Existing mixed teams can be inspected but cannot be launched by the text-only controls. The host retains the latest 80 state transitions and validates requests independently of the renderer. The clock and model in the offline example are scripted. SQLite, graph scheduling, evidence reads and resumption run the production code.
