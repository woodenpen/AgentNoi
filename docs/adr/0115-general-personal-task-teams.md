# 0115. Coordinate general owner tasks through the existing workers

Status: Accepted in AgentNoi

An owner can ask for a timetable, a piece of writing, a local file change or a comparison. A fixed set of readers, an editor and a reviewer consumes subscription letters and fits only the last case. A general coordinator needs to express different work, different prerequisites and several independent outputs.

The Herder proposes a directed acyclic graph of instructions and expected deliverables for the owner's actual request. A plan may contain one step, independent branches, a chain, or several terminal outputs. Ordinary tasks retain the single-worker entry point. Imported plans, chat tools and the standalone planner use the same graph validator. The standalone planner can express ordered phases if its first graph has invalid dependencies.

Each worker receives the owner goal, shared background and its direct predecessors' saved results. Ready steps are ordered by longest downstream path in units of steps, with declaration order breaking ties. Up to four slots can be used in a run. Steps using the same selected project are serialized within that run. ACP steps go through the existing task runner and the owner's approval channel. An isolated text call cannot mutate a project. An explicit output filename belongs to a project step and must resolve to a regular file inside the selected project.

A separate schema-22 table shares the lease implementation with saved source comparisons. Per-step commits let the owner reuse finished work, inspect a child task or reconcile a result after interruption. The coordinator does not automatically replay an uncertain external action. File receipts record observed paths and sizes, and model prose remains a separate field. An owner can inspect the original child task to evaluate substantive quality.

See the [general workflow](../personal-task-teams.md), [worker integration](../../packages/core/src/work-acp.ts) and [scheduler tests](../../packages/core/test/work-team.test.ts).
