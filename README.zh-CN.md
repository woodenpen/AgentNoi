# AgentNoi

[English](README.md) · [快速开始](#快速开始) · [提交第一个任务](docs/quickstart.zh-CN.md)

AgentNoi 是运行在你电脑上的个人助手。你可以在桌面、QQ 机器人私聊或飞书里交代任务、接收结果。它能记住你的工作习惯，把一个目标分给多个子代理，还能在你关注的消息影响原计划时，带着依据回来找你。

## 快速开始

准备好 Git 和 Node.js 22.18 或更高版本。如果还没有 pnpm，运行 `npm install --global pnpm@11.18.0` 装好项目指定的版本。以下命令也适用于 Windows PowerShell。

```sh
git clone https://github.com/woodenpen/AgentNoi.git
cd AgentNoi
pnpm install --frozen-lockfile
pnpm noi:desktop
```

打开「对话」，为主管选择模型，就能交代自己的任务。使用本机模型时，选择「自定义服务」填写地址和模型 ID。想从手机继续对话，可在「设置」连接 QQ 或飞书。QQ 支持扫码绑定，也可以复用 DeepSeek Harness（DSH）桌面版的机器人。[手机配对步骤](docs/quickstart.zh-CN.md#用手机继续对话可选)

运行 `pnpm noi:demo` 可以离线演示。程序使用预设计划和文本回复，你会先看到约在周二的邀请，再看到工作代理在临时目录写出的 Markdown 报告，里面有一行 `Total: 70`。接着运行 `pnpm noi:follow-demo` 可以看一次改期。主办方将评审提前到周三，用户确认并恢复执行后，日程重新生成，展签沿用原稿。

运行 `pnpm noi:context-demo` 可以看子代理怎么补查信息。两条日程只写了同一个时间，写邀请的子代理回查原通知，分别写出线上和线下两种邀请。第三条日程已经写明会议方式，可以直接交付。默认使用预设回复离线演示，也可以[用本机模型测试并查看查阅记录](docs/personal-task-teams.md#recover-a-missing-detail)。

终端也能提交自己的任务。[配置模型、提交第一个任务、交付文件](docs/quickstart.zh-CN.md)

### 先试一次主动提醒

首次启动可以点「跳过引导」，打开「对话」，发送 `/team tree remind 30s 起来活动一下`。接着发 `/team tree why` 查看等待原因。保持程序运行，半分钟后会收到提醒。此过程无需配置模型。

对正在进行的团队任务，发送 `/team tree watch 任务ID 20m`。任务受阻时，助手会告诉你该查看哪一步。20 分钟仍未完成也会提醒一次，提前交付就取消催办。[试用行为树、交付后提醒和免打扰](docs/quickstart.zh-CN.md#行为树)

## 可以交给它什么

| 你交代的事 | 可以验收的结果 |
| --- | --- |
| 找两个人都有空的一天，起草邀请 | 汇总时段，返回共同日期和邀请草稿 |
| 将发布记录交给客户和测试同事 | 两份独立的交付物，分别面向两种读者 |
| 把所选目录中的开支 CSV 整理成报告 | 工作代理读取文件，在该目录生成可打开的 Markdown 报告 |
| 留意活动主办方是否改期 | 展示原要求和新通知，确认后只调整受影响的步骤 |

## 它怎么记住你的事

- **记得你喜欢怎样沟通。** 你可以告诉它“以后给我汇报，用编号列要点”，也能在桌面的记忆页更正或删除。普通对话会逐轮召回相关记忆。团队交付后，说“按我的习惯汇报一下”，或输入 `/team recap 任务ID`，就能按当前偏好读到摘录。每条摘录都标着来自哪一步，方便打开原件。
- **跟进还没结束的目标。** 你可以让一个目标关注某个已有的 RSS 或 GitHub 来源。新消息可能影响计划时，Noi 会列出原要求、新消息的原文和受影响的步骤。你可以接受、略过，或只对这个目标关闭该来源的跟进。到期未答，提问会收起。
- **整理你订阅的内容。** 设定关注主题后，简报会把指向同一原文的消息合并，保留出处。你对条目投票后，对应来源的排序会随之调整，反馈也可以清除。

## 怎样把任务交给它

简单问题可以直接问，单项任务可以交给一个工作代理。需要多份交付物时，可以在对话里试试下面的请求。

```text
/team do --text 这次更新增加了 CSV 导出，修复了暗色模式下文字对比度不足的问题。请给客户写一段更新说明，再单独给测试同事列一份验收清单。
```

主管列出每步要交付什么、依赖谁的结果。调度器从已经就绪的步骤里优先派发后续依赖链更长的任务，最多并行四步。需要工具的步骤可以交给指定的 ACP 工作代理，在选定目录中执行。声明了输出文件时，系统会到磁盘上核对路径和大小。[任务命令与文件交付示例](docs/personal-task-teams.md)

Noi 分开保存交接摘要和交付原文。子代理发现信息缺失时，可以按需查阅更早步骤的原文片段。输入 `/team show 任务ID 步骤名` 能看到它查过哪个版本、哪段文字。上游更新后，系统沿任务依赖和实际查阅记录标记受影响的结果，保留无关分支，方便下次继续。

[功能与实现依据](docs/personal-agent-capabilities.md) · [订阅简报](docs/subscriptions.md) · [文档目录](docs/README.md)

## 许可与致谢

代码采用 [MIT 许可证](LICENSE)。主管使用 [Pi 的代理循环](packages/herder-loop/UPSTREAM.md)，上下文管理使用 [billion-context](https://github.com/ranxianglei/billion-context) 的 [acp-kernel](https://github.com/ranxianglei/acp-kernel)。桌宠美术素材有各自的授权条款和作者署名。[上下文组件许可](packages/context-kernel/LICENSE) · [美术素材授权](apps/desktop/src/renderer/src/pet/figures/NOTICE.md)
