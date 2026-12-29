// The app shell: a sidebar on the window frame, and the page on a rounded card beside it.

import {
  Bot,
  Boxes,
  Brain,
  FileText,
  GitFork,
  Inbox,
  ListTodo,
  Loader2,
  type LucideIcon,
  MessagesSquare,
  Plug,
  Settings,
  SquareTerminal,
  WifiOff,
  Workflow,
} from "lucide-react";
import { useEffect } from "react";
import { Logo } from "./components/Logo";
import { SidebarStatus } from "./components/SidebarStatus";
import { Dot, Toasts } from "./components/ui";
import { FirstRun } from "./firstrun/FirstRun";
import { AgentsPage } from "./pages/AgentsPage";
import { ChatPage } from "./pages/ChatPage";
import { ConnectionsPage } from "./pages/ConnectionsPage";
import { DocsPage } from "./pages/DocsPage";
import { HerdersPage } from "./pages/HerdersPage";
import { MailboxPage } from "./pages/MailboxPage";
import { MemoryPage } from "./pages/MemoryPage";
import { ModelsPage } from "./pages/ModelsPage";
import { SettingsPage } from "./pages/SettingsPage";
import { TasksPage } from "./pages/TasksPage";
import { TeamsPage } from "./pages/TeamsPage";
import { TreePage } from "./pages/TreePage";
import { isMac } from "./platform";
import { type Page, startStore, useApp } from "./store";

const NAV: { page: Page; label: string; icon: LucideIcon }[] = [
  { page: "chat", label: "对话", icon: MessagesSquare },
  { page: "tasks", label: "任务", icon: ListTodo },
  { page: "teams", label: "团队协作", icon: Workflow },
  { page: "tree", label: "行为树", icon: GitFork },
  { page: "herders", label: "主管", icon: Bot },
  { page: "memory", label: "记忆", icon: Brain },
  { page: "mailbox", label: "信箱", icon: Inbox },
  { page: "docs", label: "文档", icon: FileText },
  { page: "connections", label: "应用连接", icon: Plug },
  { page: "models", label: "模型", icon: Boxes },
  { page: "agents", label: "Agent", icon: SquareTerminal },
  { page: "settings", label: "设置", icon: Settings },
];

const HEADERS: Record<Page, { title: string; hint: string }> = {
  chat: { title: "对话", hint: "交代任务、查看进度，或回应主管的提问" },
  tasks: { title: "任务", hint: "Agent 在做什么，哪些在等你" },
  teams: { title: "团队协作", hint: "查看分工、查阅依据和交付结果，按需执行或调整某个分支" },
  tree: { title: "行为树", hint: "安排未来的工作，查看助手何时行动、等待或跳过" },
  herders: {
    title: "主管",
    hint: "主管每一轮因为什么开始、做了哪些事、回了你什么；它不会替你批准任何请求",
  },
  memory: {
    title: "记忆",
    hint: "主管长期记住的事；可随时查看、纠正或删除",
  },
  mailbox: {
    title: "信箱",
    hint: "外面来的消息和定时要做的事都在这里，主管看过再决定马上告诉你、早上汇总还是记下；跟主管说就能加",
  },
  docs: {
    title: "文档",
    hint: "主管和任务写给你看的文章，放在 ~/.agentherd/docs",
  },
  connections: {
    title: "应用连接",
    hint: "连接 QQ 机器人，管理可用的账号和资讯来源",
  },
  models: { title: "模型", hint: "模型服务、Key 和订阅登录，主管和各档任务用哪个模型" },
  agents: { title: "Agent", hint: "替你干活的编程 Agent；主管开任务时按模型自动挑" },
  settings: { title: "设置", hint: "飞书、审批方式、外观、桌宠、电源和数据目录" },
};

function Sidebar() {
  const mac = isMac();
  const page = useApp((s) => s.page);
  const setPage = useApp((s) => s.setPage);
  const waiting = useApp((s) => s.tasks?.items.length ?? 0);
  const teamPending = useApp((s) => s.tasks?.teamPending ?? 0);
  const herderOff = useApp((s) => s.status?.herder.on === false);
  return (
    <aside className="relative z-10 flex w-(--ah-sidebar-width) shrink-0 flex-col">
      {/* The traffic lights of the hiddenInset title bar sit in this strip on macOS;
          Windows/Linux reserve 36px to align with the top caption frame strip. */}
      <div className={`app-drag shrink-0 ${mac ? "h-(--ah-titlebar-height)" : "h-9"}`} />
      <div className="app-drag flex items-center gap-1.5 px-2.5 pt-1 pb-5">
        <Logo size={28} />
        <span className="whitespace-nowrap font-semibold text-ink text-md tracking-tight">
          AgentNoi
        </span>
      </div>
      <nav className="flex min-h-0 flex-col gap-px overflow-y-auto px-2 [&>button]:shrink-0">
        {NAV.map(({ page: p, label, icon: Icon }) => {
          const active = page === p;
          const count = p === "tasks" ? waiting : p === "teams" ? teamPending : 0;
          return (
            <button
              key={p}
              type="button"
              data-nav={p}
              aria-current={active ? "page" : undefined}
              onClick={() => setPage(p)}
              className={`flex h-8 items-center gap-2 rounded-md px-2 text-left text-md ${
                active
                  ? "bg-selected font-medium text-ink"
                  : "text-ink-2 hover:bg-hover hover:text-ink"
              }`}
            >
              <Icon
                size={18}
                strokeWidth={1.75}
                className={active ? "text-accent-text" : "text-ink-muted"}
              />
              <span className="flex-1 whitespace-nowrap">{label}</span>
              {count > 0 && (
                <span className="flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-warning px-1.5 font-semibold text-white text-xs">
                  {count > 99 ? "99+" : count}
                </span>
              )}
              {p === "herders" && herderOff && <Dot tone="amber" />}
            </button>
          );
        })}
      </nav>
      <SidebarStatus />
    </aside>
  );
}

function ConnectionBanner() {
  const connected = useApp((s) => s.connected);
  if (connected) return null;
  return (
    <div className="shrink-0 overflow-hidden px-8 pb-3 [scrollbar-gutter:stable]">
      <div className="mx-auto flex max-w-[760px] items-center gap-2 rounded-lg bg-warning-soft px-3 py-2 text-md text-warning-text">
        <WifiOff size={14} />
        正在连接本机助手…
      </div>
    </div>
  );
}

function CurrentPage() {
  const page = useApp((s) => s.page);
  const loaded = useApp((s) => s.loaded);
  if (!loaded) {
    return (
      <div className="flex flex-1 items-center justify-center gap-2 text-ink-muted text-md">
        <Loader2 size={16} className="animate-spin" />
        正在加载…
      </div>
    );
  }
  return <PageBody page={page} />;
}

function PageBody({ page }: { page: Page }) {
  switch (page) {
    case "chat":
      return <ChatPage />;
    case "tasks":
      return <TasksPage />;
    case "teams":
      return <TeamsPage />;
    case "tree":
      return <TreePage />;
    case "herders":
      return <HerdersPage />;
    case "memory":
      return <MemoryPage />;
    case "mailbox":
      return <MailboxPage />;
    case "docs":
      return <DocsPage />;
    case "connections":
      return <ConnectionsPage />;
    case "agents":
      return <AgentsPage />;
    case "models":
      return <ModelsPage />;
    case "settings":
      return <SettingsPage />;
  }
}

export function App() {
  const mac = isMac();
  const page = useApp((s) => s.page);
  const firstRun = useApp((s) => s.firstRun);
  const loaded = useApp((s) => s.loaded);
  useEffect(() => startStore(), []);
  const header = HEADERS[page];
  return (
    <>
      {/* Under the first run the shell stays in the DOM, hidden, so a click on a
          data-nav button (screenshot capture) still opens its page and closes the first run. */}
      <div
        className={`ah-frame flex h-full text-ink ${firstRun ? "invisible" : ""}`}
        aria-hidden={firstRun || undefined}
      >
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col pr-2 pb-2">
          <div className={`app-drag shrink-0 ${mac ? "h-2" : "h-9"}`} />
          <main className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-card border border-line bg-canvas">
            {page === "chat" ? (
              <>
                <ConnectionBanner />
                <CurrentPage />
              </>
            ) : page === "docs" ? (
              // 文档 uses the whole card: a library tree and the article (ADR 0108).
              <>
                <ConnectionBanner />
                <div className="app-no-drag min-h-0 flex-1">
                  {loaded ? <DocsPage /> : <CurrentPage />}
                </div>
              </>
            ) : (
              <>
                {/* Both reserve the scrollbar's width, so the title lines up with the content. */}
                <header className="app-drag flex min-h-[88px] shrink-0 flex-col justify-end overflow-hidden px-8 pb-5 [scrollbar-gutter:stable]">
                  <div
                    className={`mx-auto w-full ${page === "teams" ? "max-w-[1240px]" : "max-w-[760px]"}`}
                  >
                    <h1 className="font-semibold text-ink text-xl tracking-[-0.2px]">
                      {header.title}
                    </h1>
                    <p className="mt-0.5 text-ink-muted text-md">{header.hint}</p>
                  </div>
                </header>
                <ConnectionBanner />
                <div className="min-h-0 flex-1 overflow-y-auto px-8 pb-10 [scrollbar-gutter:stable]">
                  <div
                    className={`mx-auto flex min-h-full w-full flex-col ${page === "teams" ? "max-w-[1240px]" : "max-w-[760px]"}`}
                  >
                    <CurrentPage />
                  </div>
                </div>
              </>
            )}
          </main>
        </div>
      </div>
      {firstRun && loaded && <FirstRun />}
      <Toasts />
    </>
  );
}
