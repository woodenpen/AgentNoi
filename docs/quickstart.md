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

### DeepSeek with a local key file

Keep a single API key in a file outside the repository, readable only by your account.
Before launching the desktop host, set `NOI_DEEPSEEK_KEY_FILE` to its absolute path in
the launch environment. Open **模型**, add the built-in DeepSeek service, leave the key
field empty and select `deepseek-flash` for the supervisor. A previously saved key takes
priority. Restart after updating the file. Model calls send context to the provider and
may incur charges. [DeepSeek API guide](https://api-docs.deepseek.com/)

### Behavior tree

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

1. Open **应用连接 → QQ 机器人**. For a separate bot, click **扫码绑定** and scan with mobile QQ. To use an existing DeepSeek Harness (DSH) Desktop bot, first pause its QQ plugin or quit DSH. Click **复用 DSH → 已暂停，开始配对**. AgentNoi reads the local DSH credentials on demand. Use separate bots to keep both assistants online at once.
2. Within five minutes, **privately message the bot** the complete code shown on the desktop, including `NOI` and the space. Only that QQ account can use the assistant. The bot accepts text in private chats and ignores groups, images and voice messages.
3. Send `/team list` for team tasks or `status` for the worker board. Choose a supervisor model to chat in natural language. For a question or approval, reply with `选`, the code on the latest card and the option number, separated by spaces.

While connected, QQ receives new replies, reports and ordinary decisions. Proactive messages are subject to QQ quotas. The desktop keeps the results. To switch back to DSH, click **暂停接收** before enabling the DSH plugin. The pause survives a restart. **解除绑定** removes AgentNoi's pairing. DSH manages its own credentials.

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
