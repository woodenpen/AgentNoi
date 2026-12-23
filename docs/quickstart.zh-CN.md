# 用 AgentNoi 完成第一个任务

[English](quickstart.md) · [安装与离线演示](../README.zh-CN.md#快速开始)

完成首页的安装后，在 `AgentNoi` 目录打开终端。想立即试自己的题目，可以只用本机模型。需要日常对话、个人记忆和消息提醒时，直接打开桌面端。

## 用本机模型试一道题

这个示例用本机免密的 OpenAI Chat Completions 兼容服务。如果服务已经在运行，在浏览器打开它的 `/v1/models`，记下返回的 `id`。例如，使用 llama.cpp 时，在单独的终端启动服务，将 `model.gguf` 换成实际权重文件的路径。Windows 若从程序所在目录运行，把命令开头写成 `.\llama-server.exe`。[llama.cpp 下载](https://github.com/ggml-org/llama.cpp/releases) · [可用的 Qwen GGUF 权重](https://huggingface.co/Qwen/Qwen2.5-3B-Instruct-GGUF)

```sh
llama-server -m "model.gguf" --jinja --ctx-size 32768 --parallel 1 --alias noi-local --host 127.0.0.1 --port 8080
```

保持服务运行。在仓库的终端提交任务。若使用已有服务，把地址和 `noi-local` 换成它的实际地址与模型 ID。

```sh
pnpm noi:work-live http://127.0.0.1:8080/v1 noi-local --goal "活动需要 18 个杯子，现有 11 个。请用一句话写出需要补买多少个杯子。"
```

在终端输出里找到 `status` 和 `steps`。每一步的 `needs` 表示它依赖的步骤，`output` 是它实际返回的文字。这道题可以直接核对是否写出了 **7 个**。把引号里的话换成你的材料和要求，即可再试一道题。这个入口处理纯文本任务，每次使用新的临时档案，退出时清理。

### 在终端保留任务记录

沿用刚才的本机服务，首次使用时登记服务并给主管选模型。本例中的本机服务免密，在密钥提示处直接结束输入即可。Windows 按 Ctrl+Z 再回车，macOS 按 Ctrl+D。

```sh
node packages/cli/bin/agentherd.ts model add-compatible local --base-url http://127.0.0.1:8080/v1 --models noi-local
node packages/cli/bin/agentherd.ts model use herder local/noi-local
node packages/cli/bin/agentherd.ts model test local/noi-local
```

之后直接提交任务。关掉终端再回来，`team list` 也能找到它。用实际任务 ID 替换最后一行的 `ID`。

```sh
node packages/cli/bin/agentherd.ts team do --text "活动需要 18 个杯子，现有 11 个。请用一句话写出需要补买多少个杯子。"
node packages/cli/bin/agentherd.ts team list
node packages/cli/bin/agentherd.ts team show ID
```

## 在桌面开始对话

在 Windows 或 macOS 的仓库终端启动桌面端。首次启动会准备 Electron 并构建界面。

```sh
pnpm noi:desktop
```

1. 打开「欢迎使用 AgentNoi」，点「开始」，填写称呼并选一个桌宠。
2. 在「添加模型服务」选择可用的服务。本机服务可选「自定义服务」，填入 Base URL 和模型 ID，留空免密服务的 Key。保存后，在「给主管选模型」中选中它并等待测试完成。
3. 点「进入 AgentNoi」，在左侧「对话」发消息。也可以点桌宠打开同一段对话。先告诉它「以后汇报时用编号列出要点」，再把下面的任务发到对话框。

```text
/team do --text 这次更新增加了 CSV 导出，修复了暗色模式下文字对比度不足的问题。请给客户写一段更新说明，再给测试同事列一份验收清单。
```

交付时检查更新说明和清单是否都涵盖了两项改动。用 `/team list` 找到任务 ID，`/team show ID 步骤名` 查看该步原文，`/team recap ID` 按当前汇报偏好摘录结果。

### 使用本机密钥文件接入 DeepSeek

把单行 API 密钥放在仓库外、只有自己账号能读的文件中。在启动桌面端的环境里，将 `NOI_DEEPSEEK_KEY_FILE` 设为文件的绝对路径。打开「模型」，添加内置 DeepSeek 服务，密钥栏留空，主管模型选择 `deepseek-flash`。之前手动保存的密钥优先使用。更新文件后重启助手。模型请求会把相关上下文发送给服务商，可能产生费用。[DeepSeek 接入文档](https://api-docs.deepseek.com/zh-cn/)

### 行为树

打开左栏「行为树」，选择一条规则，高亮分支会显示助手为什么提醒、等待、暂缓或结束跟进。点击「模拟场景」可以切换任务状态，预览不会发送消息。点「添加规则」设置单次或定期提醒，也可以选择未交付的团队任务，设置催办或交付后验收提醒。「免打扰」按电脑本地时间生效。桌面和聊天共用一份规则。

在桌面「对话」或已配对的 QQ 私聊中逐条发送以下命令。第一次使用可以点「跳过引导」。这些规则在本机运行，无需模型。先试一条 30 秒提醒，紧接着暂停，等时间到了再问它为什么还没发。

```text
/team tree remind 30s 起来活动一下
/team tree pause
/team tree why
/team tree resume
```

暂停只影响行为树。恢复时它会重新检查条件。到期的提醒会发一次，已完成的任务会取消催办，期间错过的周期会合并。

| 想做什么 | 在对话里发送 |
| --- | --- |
| 每隔 45 分钟休息 | `/team tree every 45m 看看窗外` |
| 按电脑本地时间静音到次日早上 | `/team tree quiet 23:00-08:00`，取消用 `/team tree quiet off` |
| 任务受阻时，或 20 分钟后仍未交付时，提醒一次 | `/team tree watch 任务ID 20m` |
| 交付后提醒自己验收 | `/team tree after 任务ID 核对交付清单` |
| 查看或删除规则 | `/team tree list`，然后用 `/team tree remove 规则ID` |

配置主管模型后，可用 `/team plan --text 写一份活动通知和一份物资清单` 创建计划。用 `/team list` 找到未交付的任务 ID，把它填入上表的两条任务规则，再发 `/team run 任务ID`。若按时交付，只会触发验收提醒。若任务受阻，消息会附带查看对应步骤的命令。行为树只提醒你，重试和审批仍由你决定。

最多保存 12 条规则。时长用 s、m、h、d，最短 5 秒，周期最短 1 分钟，最长 365 天。电脑休眠或程序退出时不会发送，恢复后会核对当前状态。免打扰仅延迟行为树新产生的提醒。QQ 主动消息受平台额度限制，桌面保留记录。

### Codex 会话

请在运行 Codex 的同一台电脑、同一系统账号下使用。AgentNoi 会寻找 Codex 桌面版附带的 CLI，或在 PATH 中查找 `codex`。如有多个版本，可在启动 AgentNoi 前将 `CODEX_PATH` 设为可执行文件的绝对路径。需要支持 `thread/list` 和 `thread/turns/list` 的版本。

1. 打开桌面「对话 → Codex」。也可以在主窗口输入 `/codex`。按标题搜索或粘贴完整会话 ID，核对项目和更新时间后选择。一次只跟进一条当前 Codex 账号可见、未归档的会话。
2. 展开最近几轮的要求、回复和本轮进展。每页最多六轮，点「查看更早对话」回看，点「回到最新」返回。后台始终关注最新一轮。展开「查看提问与移交使用的摘录」可以核对实际引用范围，长文本会截短。
3. 输入“上一轮做完了什么？哪些验证还没做？”，或点「生成交接说明」。这会把预览摘录和问题发送给下方标注的主管模型。追问最多带同一版本的两轮问答。使用云端模型时请先检查摘录。仅查看、复制和监控都无需模型。
4. 想接着做时，点「移交给 Noi」，写下“把待验证的事项写成测试用例，分别列出操作和预期结果”，核对后点「创建待运行任务」。此时已将摘录保存到本机团队任务，已配对聊天可以通过团队命令查看。回到普通对话后，按回车发送 `/team run …` 才会运行这份纯文本任务。若原文变化，请刷新后重新核对。
5. 在会话顶部选择「桌面跟进」「结束状态同步到已配对聊天」或「手动刷新」。前两种模式约每 12 秒检查一次。开启同步后，所有已配对聊天都会收到结束、中断或出错状态，提醒内没有标题或正文。点「断开」取消绑定和检查。已创建的独立团队任务仍保留，可用 `/team forget 任务ID` 清除。

此入口只读，不在 Codex 里发消息、批准操作或执行命令。显示“本轮已结束”只表示该轮结束，测试是否通过仍需看实际回复。若无法确认运行情况，会显示“状态待确认”。关闭应用或电脑休眠时，检查暂停。不要把自动脱敏当作保密保证。

### 用手机继续对话（可选）

#### QQ 机器人私聊

1. 打开「应用连接 → QQ 机器人」。使用独立机器人时，点「扫码绑定」并用手机 QQ 扫码。如果已经在本机 DSH 桌面版接入 QQ，先暂停 DSH 的 QQ 插件或退出 DSH，再点「复用 DSH → 已暂停，开始配对」。AgentNoi 只读使用 DSH 的凭据。两个助手需要同时在线时，各用一个机器人。
2. 在 5 分钟内，用自己的 QQ **私聊该机器人**，发送桌面显示的整行配对码（包括 `NOI` 和空格）。配对成功后，只有这个账号的私聊文本能操作助手。群聊、图片和语音会被忽略。
3. 发送 `/team list` 查看团队任务，或发 `status` 查看工作代理的进度。配置主管模型后可以直接用自然语言交代任务。遇到选项时，按最新消息的提示回复「选 卡片码 序号」。

连接期间，助手会把新的回复、任务报告和普通确认请求发到 QQ。主动消息受 QQ 平台额度限制，完整结果可在桌面查看。要切回 DSH，先点「暂停接收」，再启用 DSH 的 QQ 插件。暂停状态在重启后保留。「解除绑定」会移除 AgentNoi 保存的配对信息。复用的凭据由 DSH 管理。

#### 飞书或 Lark

在「设置 → 飞书 · 可选」点「扫码绑定」，用飞书或 Lark 完成授权。连接后，新消息、任务结果和审批卡片同步到手机。企业微信和钉钉中要求通过飞书确认的操作仍在飞书审批。

任务调度、工作代理和记忆库都在运行 AgentNoi 的机器上。Windows 收起主窗口到托盘、macOS 关闭主窗口时，后台可以继续工作。机器休眠、关机或宿主进程退出后，助手无法实时收取消息、回复或执行任务。若要全天使用，可把宿主、模型连接和工作目录配置在一台常开的机器上，并在那里绑定机器人。

### 让工作代理交付一个文件

准备一个测试文件夹，放入写有几条会议决定的 `notes.txt`。文件任务需要已配置模型的工作代理和选定的目录。在「Agent」页确认可用的代理。从源码安装随附的 Pi 和 Codex 时，在仓库终端运行 `pnpm --filter @agentherd/desktop fetch-agents`，再启动桌面端。

在对话框发送第一行，拿到计划的 ID 后再发第二行。把 `ID` 和 `FOLDER` 换成任务 ID 和测试文件夹的绝对路径。示例使用已配置好的 `pi`。

```text
/team plan --file summary.md -- 读取目录中的 notes.txt，把会议决定整理成三条，写入 summary.md。
/team run ID --agent pi --dir FOLDER
```

完成后，在原目录打开 `summary.md` 核对内容。步骤记录会显示系统核实过的文件路径和大小。如果执行停住，先用 `/team show ID` 查看是哪一步在等待以及原因。[任务命令、恢复和主动跟进](personal-task-teams.md)

### 如果下载中断

首次启动桌面端需要下载 Electron，`fetch-agents` 还需从 GitHub Releases 和 npm 获取工作代理。如果终端报告 `ECONNRESET`，检查终端能否访问对应的发布源。在 Windows 上使用 Node.js 24 和 HTTP 代理时，可以在当前 PowerShell 会话中将 `$env:HTTPS_PROXY` 和 `$env:HTTP_PROXY` 设为自己的代理地址，再设置 `$env:NODE_USE_ENV_PROXY = '1'`，重新运行 `fetch-agents`。已经安装并通过校验的工作代理会被复用。等待下载时，仍可以用上面的终端流程处理文本任务。
