# Run your first task with AgentNoi

[简体中文](quickstart.zh-CN.md) · [Installation and offline demo](../README.md#quick-start)

After the installation on the home page, open a terminal in `AgentNoi`. Try your own prompt with a local model. For ongoing conversations, personal memory and notifications, open the desktop app.

## Try a prompt with a local model

This example uses a local OpenAI Chat Completions server that accepts requests without a key. If one is already running, open its `/v1/models` address in a browser and note a model `id`. For example, to start llama.cpp, open a separate terminal and replace `model.gguf` with the path to your weights. On Windows, use `.\llama-server.exe` when running from the executable's folder. [llama.cpp downloads](https://github.com/ggml-org/llama.cpp/releases) · [Example Qwen GGUF weights](https://huggingface.co/Qwen/Qwen2.5-3B-Instruct-GGUF)

```sh
llama-server -m "model.gguf" --jinja --ctx-size 32768 --parallel 1 --alias noi-local --host 127.0.0.1 --port 8080
```

Leave the server running. From the repository terminal, submit a goal. Substitute your server's address and model ID if they differ.

```sh
pnpm noi:work-live http://127.0.0.1:8080/v1 noi-local --goal "We need 18 cups and have 11. Draft a one-sentence request to buy the missing cups."
```

Find `status` and `steps` in the printed result. Each step lists its dependencies in `needs` and the text it returned in `output`. Check that the request asks for **7 cups**. Replace the quoted goal with your own facts and request to try another task. This command runs text tasks in a fresh temporary profile and removes it on exit.

### Keep your tasks between terminal sessions

With the same local service running, register it once and choose the Herder model. The example server accepts requests without a key. At the key prompt, press Ctrl+Z then Enter on Windows, or Ctrl+D on macOS, to finish empty input.

```sh
node packages/cli/bin/agentherd.ts model add-compatible local --base-url http://127.0.0.1:8080/v1 --models noi-local
node packages/cli/bin/agentherd.ts model use herder local/noi-local
node packages/cli/bin/agentherd.ts model test local/noi-local
```

Now submit a task. You can close the terminal and find it later with `team list`. Replace `ID` on the last line with the task ID from the output.

```sh
node packages/cli/bin/agentherd.ts team do --text "We need 18 cups and have 11. Draft a one-sentence request to buy the missing cups."
node packages/cli/bin/agentherd.ts team list
node packages/cli/bin/agentherd.ts team show ID
```

## Start a desktop conversation

On Windows or macOS, start the app from the repository terminal. The first launch prepares Electron and builds the interface.

```sh
pnpm noi:desktop
```

1. On the AgentNoi welcome screen, click **开始**, enter your preferred name and choose a desktop figure.
2. Add a model service. For the local server above, choose **自定义服务** (Custom service), enter the Base URL and model ID, and leave the key empty if the server accepts anonymous local requests. Save, select the model for the supervisor, and wait for its test.
3. Click **进入 AgentNoi** and open **对话** (Chat) in the sidebar. The desktop figure opens the same conversation. Tell Noi “Use a numbered list when you recap work for me.” Then send this task in chat.

```text
/team do --text Our release adds CSV export and fixes text contrast in dark mode. Draft a customer update and a separate acceptance checklist for QA.
```

Check that both deliverables cover the two supplied changes. Find the task ID with `/team list`. Use `/team show ID STEP` to read one step's original output and `/team recap ID` to get excerpts in your current reply style.

### Team workspace

1. Open **团队协作 → 新建团队任务**. For an offline plan, choose **自定义分工 → 载入示例分工**. Save it with **保存新分工**. This makes a three-step book club plan. Using **生成分工** instead asks your current supervisor to plan a free-form goal.
2. With a supervisor model selected, choose **运行全部**. One worker can prepare the agenda. The room step asks for a fact before it can start. Use **补充信息** to enter “East wing, second floor, room B307” and save. Click **继续剩余步骤**. A saved team answer never starts work on its own.
3. Select the invitation. **步骤详情** shows the handoff and final text. **查阅记录** shows any passages a worker requested separately. The model decides whether to request them. **执行记录** shows the last 12 rounds and 80 changes, including the number of evidence decisions and generations.
4. Select the venue and choose **调整这一步**. Check the impact preview before confirming. If a required answer was invalidated, provide the new room when prompted. Use **只运行到这一步** to stop at a specific deliverable. **复用分工** copies the instructions and dependencies into a new plan. Review them for old details and supply a fresh goal. Previous results, chat replies, model settings and tool access stay with the old team.
5. For a follow-up, select a step and choose **交付后跟进**. Choose that step or the entire team, request a draft and set a deadline. Inspect the waiting state in **行为树 → 自主计划**. The link takes you back to the team. Run the team separately. Following a delivery will never start the team or send a draft to an outside recipient.

To check a step before handoff, select it before its first run and enable **交付前先给我看**. Find the draft under **待我处理**, adjust it in **核对草稿** and choose **确认交付**. Choose **退回修改** to change instructions and request a new draft. Click **继续剩余步骤** to run the team. A previously delegated follow-up can act on a confirmed result within its original limits.

[View a sample draft waiting for review](images/team-review.png)

You can also select **更正正文** on a delivered text step. Check the affected steps first. Saving replaces the original and clears obsolete downstream results, questions and drafts. The search icon finds older teams by goal or ID. The sidebar count includes team questions, drafts and open questions in delegated plans. **停止拆解** lets you correct a goal during planning. The provider may bill requests already sent.

Use the gauge under the goal to set concurrency (1–4) and a shared per-round call limit (1–60) for this text team. A new round begins when you click Run or Continue. Both evidence decisions and generation attempts count, including failures. Provider retries, planning, follow-ups and tool workers have separate costs. When a round stops at the limit, unchanged evidence can be used in the next round.

In chat, use `/team pending` to find unanswered questions. Send `/team answer CODE YOUR_ANSWER` with the current code. Then `/team resume ID` for a team. A delegated plan can continue automatically within its original limits, unless paused. An answer never approves an external action.

Run `node scripts/noi-collab-demo.ts` from the installed workspace for an offline exercise with scripted responses. It uses a temporary profile, no key and no connected account.

### DeepSeek with a local key file

Keep a single API key in a file outside the repository, readable only by your account.
Before launching the desktop host, set `NOI_DEEPSEEK_KEY_FILE` to its absolute path in
the launch environment. Open **模型**, add the built-in DeepSeek service, leave the key
field empty and select `deepseek-flash` for the supervisor. A previously saved key takes
priority. Restart after updating the file. Model calls send context to the provider and
may incur charges. [DeepSeek API guide](https://api-docs.deepseek.com/)

### Behavior tree

Under **自主计划 → 时间偏好**, set or clear a preferred hour. Local suggestions require at least three distinct plans moved by hand, two target dates and at least 80% agreement in one local hour. The host considers the latest move per plan, up to eight plans over 30 days. Only confirmed preferences affect flexible checks. A preference can delay the first free slot by at most two hours within the same day and must leave at least 30 minutes before the deadline. Fixed times always win.

**Resolve a timing conflict.** If quiet hours end at 08:00 and a reminder is due at 08:00, a 07:20 pin can suggest 08:10. Choose the time and save. For later conflicts, open the notice above the calendar and approve a new time. The host checks it again. Pins are advisory with respect to other events. Quiet hours, delivery gates and call limits still apply.

A flexible review without space keeps the draft until the calendar changes. Choose **延长截止时间** to move an active deadline up to 31 days from now. The existing call allowance stays in effect. Ended plans cannot be extended.

**After sleep.** In **行为树 → 新建日程**, select a repeating schedule and choose **错过后的补做时限**. Suppose a two-hour reminder was due at 10:00, 12:00 and 14:00, with a 15-minute limit. At 14:12 it runs once for 14:00. At 14:22 it skips all three. The next slot is 16:00 either way. Quiet hours count toward lateness. The calendar history shows the combined range and outcome.

Without a limit, the host still combines missed occurrences and counts the next interval from actual handling. For a single event, set an expiry time. Processing needs a powered-on computer and a running local service.

Open **行为树** in the sidebar. The local calendar and Mailbox show the same timers.
All dates use the computer's clock. External calendars are separate.

1. Choose **目标排期 → 每行一步 → 填入示例**. Select a future window and preview the steps offline. Alternatively, **模型拆解** sends only the goal to the selected supervisor model for two to four steps.
2. The local scheduler avoids quiet hours and known trigger times. Check the proposal, edit or add steps (up to six). Each defaults to a reminder. Choose **主代理执行** on individual steps to use the supervisor and its approved tools. Confirm to save.
3. Stages trigger independently. Each must start before the next stage or the end of the window. To wait for a team's delivery, edit a one-time event, select the team and choose **等交付后再执行**. For a deadline check, choose **已交付就跳过**. If delivery happens during quiet hours the check retires silently.
4. Click an event to inspect its plan and decision. **执行记录** keeps the last 80 decisions. A dispatch means the supervisor received the request. Look in chat or tasks for the outcome. `/team tree why` includes the next 12 calendar entries.

Allow about a minute for a check. The tray app can run with its window closed. After sleep or shutdown the next check re-evaluates the conditions and combines missed repeats into one run. Pause and quiet hours also affect Mailbox timers. Reminders can reach connected channels.

Switch to **提醒规则**. The highlighted branch shows why the selected rule will
send, wait, defer or retire. **模拟场景** uses sample inputs and sends nothing. Click
**添加规则** to schedule a reminder or pick an unfinished team for a deadline check or
a review after delivery. **免打扰** sets local quiet hours. Desktop and chat share the same rules.

Send these commands one at a time in desktop chat or a paired QQ private chat. You can skip onboarding. The rules run locally without a model. Pause before the deadline, wait 30 seconds, then ask why the reminder is still pending.

```text
/team tree remind 30s Stretch
/team tree pause
/team tree why
/team tree resume
```

Pause applies only to these rules. On resume, the assistant checks current conditions, sends due reminders once, cancels checks on completed work and combines missed repeats.

| Goal | Message |
| --- | --- |
| Take a break every 45 minutes | `/team tree every 45m Look outside` |
| Set quiet hours in local time | `/team tree quiet 23:00-08:00` or `/team tree quiet off` |
| Check in once when blocked or still unfinished after 20 minutes | `/team tree watch TEAM_ID 20m` |
| Review a delivery when it arrives | `/team tree after TEAM_ID Review the checklist` |
| Inspect or remove a rule | `/team tree list` then `/team tree remove RULE_ID` |

With a supervisor model, try `/team plan --text Draft a notice and a supply list for an event`. Copy the unfinished team's ID from `/team list` into the watch and after rules above. Send `/team run TEAM_ID`. On-time delivery triggers just the review reminder. A blocked step produces a link to inspect that step. You still decide whether to retry work or grant approval.

Save up to 12 rules. Use s, m, h or d for delays between 5 seconds and 365 days. Repeats need at least a minute. The host must be awake and running to deliver notices. On restart it rechecks the current state. Quiet hours defer new tree reminders only. QQ can limit proactive sends, so the desktop keeps a record.

#### Let Noi maintain the next step

Open **行为树 → 自主计划 → 委托目标**. Set the deadline two hours from now.
Try “Draft three items for a 60-minute book club meeting. In 20 minutes check the
durations and deliver the final agenda.” Choose **开始跟进**. You can also ask in
chat to keep working on a goal until a deadline.

- Inspect the draft and **计划如何变化**. The calendar shows the next review. Noi
  looks for a free slot outside quiet hours. A time you set takes priority.
- Link an existing team to react early to progress. Waiting for a change uses local
  checks. Answer a question via **补充信息**. Pause, reschedule or stop at any time.
- Automatic reviews work with text and a summary of the selected team. They cannot
  run tools. Questions and results go to the conversation and may reach connected
  owner channels. Keep the local host running.
- Allow one to eight calls per goal, four by default. All goals share twelve calls
  per local day. Work ends at the deadline. `/team tree why` includes open goals.

### Codex sessions

Run both apps on the same computer under the same OS account. AgentNoi looks for the Codex desktop CLI on Windows and checks PATH. Set `CODEX_PATH` to an absolute executable path before launch to choose a specific installation. The CLI must support `thread/list` and `thread/turns/list`.

1. Open **对话 → Codex** or type `/codex` in the main desktop chat. Search by title or paste a full thread ID. Confirm the project and timestamp. Select one unarchived thread visible to the current Codex account.
2. Review requests, replies and recent progress. Each page holds up to six turns. Use **查看更早对话** for older turns and **回到最新** for the latest. The watcher follows the latest turn even while you read older pages. Expand the preview to check the exact excerpt. Long text is clipped.
3. Ask what remains unverified or click **生成交接说明** to request a handoff summary. The displayed supervisor model receives the excerpt and your question. Follow-ups include up to two exchanges from the same version. Check the excerpt before using a hosted model. Viewing, copying and monitoring require no model.
4. Click **移交给 Noi**, enter a goal such as “Write one test case per unresolved issue, with steps and expected results”, and check the preview. **创建待运行任务** saves the excerpt in an independent local text plan visible via team commands in paired chats. Send the proposed `/team run …` command to run it. Refresh if the source changed before confirmation.
5. Choose desktop alerts, end status in paired chats or manual refresh. The first two check for changes about every 12 seconds. Paired alerts contain only end, interruption or failure status. **断开** stops the watcher and removes the binding. Independent tasks remain available until removed with `/team forget TEAM_ID`.

This connection reads history only. It never posts to Codex, approves actions or runs Codex commands. End status records a turn boundary. Check the answer for actual results. An uncertain state is labelled **状态待确认**. The watcher pauses when the host quits or sleeps. Check sensitive excerpts yourself even after automated redaction.

### Continue from your phone (optional)

#### QQ private chat

1. Open **应用连接 → QQ 机器人** and use a bot dedicated to AgentNoi. Choose **扫码绑定** to scan with mobile QQ, or **手动填写** to enter its AppID and AppSecret in the desktop form. Keep secrets out of chat. **刷新二维码** replaces a pending scan.
2. Within five minutes, **privately message the bot** the complete code shown on the desktop, including `NOI` and the space. Only that QQ account can use the assistant. The bot accepts text in private chats and ignores groups, images and voice messages.
3. Send `/team list` for team tasks or `status` for the worker board. Choose a supervisor model to chat in natural language. For a question or approval, reply with `选`, the code on the latest card and the option number, separated by spaces.

While connected, QQ receives new replies, reports and ordinary decisions. Proactive messages are subject to QQ quotas. The desktop keeps the results. **暂停接收** lasts across restarts. **解除绑定** removes the pairing and the saved local secret. Older shared connections are retired automatically. Your other assistant can keep running.

#### Feishu or Lark

Under **设置 → 飞书 · 可选**, choose **扫码绑定** and scan with Feishu or Lark. New messages, task results and actionable cards then reach the phone. WeCom and DingTalk writes that require confirmation in Feishu still use that channel.

The supervisor, workers and memory store live on the machine running AgentNoi. Closing the Windows window to the tray or closing the macOS main window can leave the host running. A sleeping or powered-off machine, or a stopped host process, cannot process new messages. For all-day access, run the host on an always-on machine with access to the model and working directories, and pair the bot there.

### Ask a worker to deliver a file

Make a test folder with a `notes.txt` containing a few meeting decisions. File tasks need a working agent with a model and a selected folder. Check available workers on the Agents page. To install the bundled Pi and Codex workers from source, run `pnpm --filter @agentherd/desktop fetch-agents` from the repository terminal, then start the desktop app.

Send the first line in chat and get the plan ID before sending the second. Replace `ID` with that ID and `FOLDER` with the absolute path to the test folder. The example uses a configured `pi` worker.

```text
/team plan --file summary.md -- Read notes.txt in the selected folder and write three meeting decisions to summary.md.
/team run ID --agent pi --dir FOLDER
```

Open `summary.md` in the selected folder to check the content. The step record includes the verified file path and size. If a task stops, use `/team show ID` to find the waiting step and its reason. [Task commands, recovery and goal follow-ups](personal-task-teams.md)

### If a download stops

The first desktop launch needs the Electron binary. The separate `fetch-agents` command gets workers from GitHub Releases and npm. If the terminal reports `ECONNRESET`, check that the terminal can reach the relevant release host. On Windows with Node.js 24 and an HTTP proxy, set `$env:HTTPS_PROXY` and `$env:HTTP_PROXY` to your proxy address in the current PowerShell session, set `$env:NODE_USE_ENV_PROXY = '1'`, then retry `fetch-agents`. The installer reuses verified worker installations. You can use the terminal workflow above for text tasks in the meantime.
