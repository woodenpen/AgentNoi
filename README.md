# AgentNoi

[简体中文](README.zh-CN.md) · [Quick start](#quick-start) · [Run your own task](docs/quickstart.md)

AgentNoi is a personal assistant that runs on your computer. Chat on the desktop, in a QQ bot private chat or in Feishu. It remembers how you like to work, can delegate a goal to several agents, and follows up when a source you chose changes something you were counting on.

## Quick start

Install Git and Node.js 22.18 or later. If you need pnpm, run `npm install --global pnpm@11.18.0` to get the project version. These commands work in Windows PowerShell as well.

```sh
git clone https://github.com/woodenpen/AgentNoi.git
cd AgentNoi
pnpm install --frozen-lockfile
pnpm noi:desktop
```

Choose a supervisor model and open **对话** (Chat). For a local model, select **自定义服务** (Custom service) and enter its endpoint and model ID. To chat from your phone, open **应用连接 → QQ 机器人** (Connections → QQ bot) or **设置 → 飞书** (Settings → Feishu). Use a separate QQ bot for AgentNoi. Scan with QQ or enter its AppID and AppSecret on the desktop. [Pair a phone](docs/quickstart.md#continue-from-your-phone-optional)

### Try the team workspace

Open **团队协作 → 新建团队任务**. Describe a goal to the supervisor or choose **自定义分工 → 载入示例分工** to build a plan offline. Confirm the plan before running it. Select a step to see its inputs and output, run just its branch, or set a follow-up for when it delivers. You can also [reuse the graph with a new goal](docs/quickstart.md#team-workspace).

Choose **交付前先给我看** to review a step before other workers can use it. Find drafts and questions in **待我处理**. Correcting an existing delivery reopens just the branches that depended on it.

Run `pnpm noi:collab-demo` for an offline walkthrough with scripted workers. It pauses for a missing room, reopens the saved team, follows up on one step and changes the room. Three of five steps run again. The demo checks the final text against a clean run.

Run `pnpm noi:schedule-eval` to check selective recomputation on 64 generated graphs. The scripted workers produce verifiable subtotals. See the [comparison and its limits](docs/coordination-evaluation.md).

<details>
<summary>Other offline examples</summary>

Run `pnpm noi:demo` for an offline example with a preset plan and text replies. Look for the Tuesday invitation, then `Total: 70` from a Markdown report that a worker wrote in a temporary folder. To see a change of plan, run `pnpm noi:follow-demo`. The organizer moves a review to Wednesday. When the owner confirms and resumes, the schedule runs again and the exhibit label is reused.

Run `pnpm noi:context-demo` to see how a worker recovers a missing detail. Two calendar entries show the same time. One meeting is online and the other is in person. The invitation worker can consult the original notice. A third entry already has the format. This offline demo uses scripted workers. [Try a local model and inspect the reads](docs/personal-task-teams.md#recover-a-missing-detail).

</details>

You can also give Noi your own request from the terminal. [First task, model setup and file delivery](docs/quickstart.md)

### Plan ahead and check what happened

Use **行为树 → 自主计划** to delegate a goal until a deadline. Noi drafts text, schedules a review, watches a selected team for changes and asks when a decision is missing. Inspect the reason, change the time or stop. [Try a two-round agenda](docs/quickstart.md#let-noi-maintain-the-next-step).

Open **行为树 → 目标排期** to put a goal on the local calendar. Choose **每行一步** to arrange your own steps without a model, or **模型拆解** to draft them with the selected model. Review the times and pick reminders or work for each step. Nothing runs until you confirm. Click any event to see what the tree checked. **执行记录** shows when the assistant sent a reminder, handed work to the supervisor or skipped it.

For a quick test, open **提醒规则**. Choose **添加规则** (Add rule) to set a 30-second reminder. Keep the app open and check **对话** (Chat) for the result. You can also send `/team tree why` from chat.

For active work, use `/team tree watch TEAM_ID 20m`. The assistant points you to a blocked step or checks in if the team misses the deadline. Early delivery cancels the check. [Try the behavior tree, delivery reminders and quiet hours](docs/quickstart.md#behavior-tree)

### Pick up a Codex conversation

Open **对话 → Codex** in the desktop app and search by title or paste a full thread ID. Review owner requests, Codex replies and current progress. Ask what remains unverified or choose **移交给 Noi** to create a pending text task from the selected excerpt. Send the proposed run command when ready.

Reading and monitoring use no model. Alerts stay on the desktop by default. You can also send the end status to paired chats. [Selection, data sharing and disconnect](docs/quickstart.md#codex-sessions)

## What you can ask

| What you ask | What you can inspect |
| --- | --- |
| Find a shared meeting day and draft an invitation | The common date and a draft based on both people's availability |
| Turn release notes into a customer update and a QA checklist | Two independent deliverables written for different readers |
| Turn an expense CSV in your chosen folder into a report | A Markdown file written by a worker and checked in that folder |
| Follow an organizer's changes to an ongoing event | The old requirement, the new notice and the steps to revisit if you agree |

## What it remembers

- **Review timing.** Under **行为树 → 自主计划 → 时间偏好**, set a preferred hour for flexible reviews. If you often move reviews to the same hour, inspect the local suggestion and choose whether to adopt it. You can turn suggestions off. A conflict with a fixed review appears on the calendar. You decide whether to take a later slot.
- **Your preferences and decisions.** Tell Noi “When you give me a recap, use a numbered list.” You can inspect, edit or forget the entry in desktop memory. The assistant recalls relevant context each turn. After a team delivers, ask for a personal recap or use `/team recap ID`. It selects passages from the saved results and labels each with its step so you can open the original.
- **What you're waiting for.** Bind an unfinished goal to a source you follow, such as an RSS feed or GitHub repository. A follow-up includes the original constraint, the new passage and the steps it affects. Accept, skip, or mute this source for this goal. An unanswered question expires.
- **What you want to read.** Set a topic for your subscription brief. Noi groups items pointing to the same original and keeps their source links. Your votes adjust source ranking and can be cleared.

## Give it work

Ask a question, hand one task to a worker, or give the assistant a goal with several outputs. To try a text-only team in owner chat, use this example.

```text
/team do --text Our release adds CSV export and fixes text contrast in dark mode. Draft a customer update and a separate acceptance checklist for QA.
```

The planner names each deliverable and its dependencies. Among ready steps, the scheduler starts the longest remaining chain first, with up to four steps in flight. An installed ACP worker can use tools in a chosen folder. When you declare a file, Noi checks its path and size on disk. [Task commands and file example](docs/personal-task-teams.md)

Noi keeps the handoff summary and original delivery separately. A worker can look up a passage from an earlier step. Open `/team show ID STEP` to see which version and passage it read. After a change, Noi marks affected results for review or a fresh attempt, including consumers that consulted an optional branch. You can resume the team with independent work intact.

[Capabilities and their implementation](docs/personal-agent-capabilities.md) · [Subscriptions](docs/subscriptions.md) · [Documentation](docs/README.md)

## License and credits

AgentNoi is built on [AgentHerd](https://github.com/zszz3/AgentHerd).

The code uses the [MIT license](LICENSE). The supervisor uses the [Pi agent loop](packages/herder-loop/UPSTREAM.md) and [acp-kernel](https://github.com/ranxianglei/acp-kernel) from [billion-context](https://github.com/ranxianglei/billion-context). The desktop figures have separate terms. [Context kernel license](packages/context-kernel/LICENSE) · [Artwork credits](apps/desktop/src/renderer/src/pet/figures/NOTICE.md)
