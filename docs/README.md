# AgentNoi documentation

Start with the [installation and demo](../README.md#quick-start), then [run your own task](quickstart.md). [中文快速上手](quickstart.zh-CN.md)

- [Task teams](personal-task-teams.md) covers plans, file outputs, resuming work and changes to a goal.
- [Personal assistant capabilities](personal-agent-capabilities.md) describes memory, follow-ups and how each feature is implemented.
- [Subscriptions](subscriptions.md) explains sources, briefs and feedback.

## For contributors

| Folder | Answers | Who writes it |
| --- | --- | --- |
| [spec/](spec/00-baseline.md) | **What** AgentHerd does and its contracts | Maintainer, with agents; updated with every behavior change |
| [adr/](adr/README.md) | **Why** a hard-to-reverse choice was made | One ADR per decision; never edited after acceptance |
| [../plans/](../plans/README.md) | **How** to build the next step, as executable steps for an agent | Written before implementation, kept after |
| [references.md](references.md) | Which projects we studied and what we took from them | |

How a change flows:

1. A new need or question goes into `spec/open-questions.md` or straight into a spec draft.
2. A choice with real alternatives becomes an ADR.
3. When the spec is stable, a plan splits the work into verified steps.
4. An agent (or a human) executes the plan; code, spec, tests and the plan state change together.

Writing style: English, short sentences, common words, tables for facts, one H1 per page,
relative links. Facts that are not yet checked are marked **(verify)** and listed as open questions.
