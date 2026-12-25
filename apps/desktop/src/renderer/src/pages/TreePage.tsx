import type { TreeAction, TreeView } from "@agentherd/host/api";
import { AlarmClock, Bell, CircleCheck, Clock, Moon, Plus, Repeat, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { CalendarWorkspace } from "../components/CalendarWorkspace";
import { ruleTitle, TreeDiagram, typeLabel } from "../components/TreeDiagram";
import { type TreeDialog, TreeEditor } from "../components/TreeEditor";
import { Badge, Button, Dot, Group, IconTile, Section, Switch } from "../components/ui";
import { call, host, useApp } from "../store";

type Rule = TreeView["rules"][number];

function detail(rule: Rule, now: number) {
  if (rule.kind === "after") return rule.goal || rule.team;
  if (rule.due <= now) return "已到期";
  const date = new Date(rule.due);
  const at = date.toLocaleString("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  const left = Math.ceil((rule.due - now) / 1000);
  return (
    (rule.kind === "watch" ? "截止 " : "下次 ") + at + (left <= 60 ? ` · 剩余 ${left} 秒` : "")
  );
}

export function TreePage() {
  const [view, setView] = useState<TreeView>();
  const [offline, setOffline] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<TreeDialog>();
  const [selection, setSelection] = useState<string>();
  const generation = useRef(0);
  const editing = useRef(false);
  const connected = useApp((s) => s.connected);
  const refresh = useCallback(async () => {
    if (editing.current || document.hidden) return;
    const epoch = ++generation.current;
    try {
      const snapshot = await host().treeView();
      if (epoch === generation.current) {
        setView(snapshot);
        setOffline(false);
      }
    } catch {
      if (epoch === generation.current) setOffline(true);
    }
  }, []);
  useEffect(() => {
    if (!connected) return;
    void refresh();
    const interval = window.setInterval(refresh, 2000);
    const unsubscribe = useApp.subscribe((next, previous) => {
      if (next.mailbox !== previous.mailbox) void refresh();
    });
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      generation.current++;
      unsubscribe();
      window.removeEventListener("focus", refresh);
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [connected, refresh]);
  if (!connected || offline || !view)
    return (
      <p className="text-ink-muted">
        {offline ? "暂时无法读取行为树，请确认本机助手已经更新并启动。" : "正在读取行为树…"}
      </p>
    );

  const chosen =
    selection === "demo"
      ? undefined
      : (view.rules.find((r) => r.id === selection) ?? view.rules[0]);
  const full = view.rules.length >= view.limit;
  async function save(action: TreeAction) {
    if (editing.current) return false;
    editing.current = true;
    generation.current++;
    setBusy(true);
    const updated = await call((h) => h.treeView(action));
    editing.current = false;
    setBusy(false);
    if (!updated) {
      void refresh();
      return false;
    }
    setView(updated);
    setDialog(undefined);
    if (["remind", "every", "watch", "after"].includes(action.op))
      setSelection(updated.rules.at(-1)?.id);
    if (action.op === "remove" && selection === action.id) setSelection(undefined);
    return true;
  }
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Dot tone={view.paused ? "gray" : view.muted ? "amber" : "green"} />
          <span className="font-medium">
            {view.paused ? "已暂停" : view.muted ? "免打扰中" : "已开启"}
          </span>
          <Switch
            checked={!view.paused}
            label="启用行为树"
            disabled={busy}
            onChange={(on) => void save({ op: on ? "resume" : "pause" })}
          />
          <span className="ml-2 text-ink-muted text-sm">本机判断 · 按需调用模型</span>
        </div>
        <div className="flex items-center gap-2">
          <Button onClick={() => setDialog("quiet")} disabled={busy}>
            <Moon size={14} />
            {view.quiet ? `免打扰 ${view.quiet}` : "免打扰"}
          </Button>
          <Button disabled={full || busy} onClick={() => setDialog("add")}>
            <Plus size={14} />
            添加规则
          </Button>
        </div>
      </div>
      <CalendarWorkspace
        view={view}
        busy={busy}
        save={(change) => save({ op: "calendar", change })}
        refresh={refresh}
        activateRule={(id) => setSelection(id ?? "demo")}
      >
        <Section
          title="判断过程"
          hint={
            chosen
              ? "下方选中规则的实时判断。高亮分支是本次检查的结果。"
              : "切换场景，查看同一条规则的不同判断。模拟不会发出提醒。"
          }
        >
          <TreeDiagram
            view={view}
            rule={chosen}
            onToggle={() => setSelection(chosen ? "demo" : undefined)}
          />
        </Section>
        <Section
          title={`我的规则  ${view.rules.length} / ${view.limit}`}
          actions={
            view.rules.length > 0 && (
              <Button size="sm" variant="link" onClick={() => useApp.getState().setPage("chat")}>
                查看对话
              </Button>
            )
          }
        >
          <Group>
            {view.rules.length === 0 && (
              <div className="flex items-center gap-3 px-4 py-4">
                <IconTile tone="blue">
                  <Clock size={16} />
                </IconTile>
                <div className="min-w-0 flex-1">
                  <p className="font-medium">试一条 30 秒提醒</p>
                  <p className="mt-1 text-ink-muted text-sm">
                    可先改内容，保存后会在对话和已连接的渠道提醒一次。
                  </p>
                </div>
                <Button onClick={() => setDialog("add")}>试一试</Button>
              </div>
            )}
            {view.rules.map((rule) => {
              const active = chosen?.id === rule.id;
              const Icon =
                rule.kind === "watch"
                  ? AlarmClock
                  : rule.kind === "after"
                    ? CircleCheck
                    : rule.repeat
                      ? Repeat
                      : Bell;
              return (
                <div
                  key={rule.id}
                  className={`flex items-center gap-2 pr-3 ${active ? "bg-selected" : "hover:bg-hover"}`}
                >
                  <button
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelection(rule.id)}
                    className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3 text-left"
                  >
                    <IconTile tone={active ? "blue" : "gray"}>
                      <Icon size={15} />
                    </IconTile>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium" title={ruleTitle(rule)}>
                        {ruleTitle(rule)}
                      </span>
                      <span className="mt-0.5 block truncate text-ink-muted text-sm">
                        {typeLabel(rule)} · {detail(rule, view.now)}
                      </span>
                    </span>
                    <Badge
                      tone={
                        rule.effect === "defer"
                          ? "amber"
                          : rule.effect === "notify"
                            ? "green"
                            : "gray"
                      }
                    >
                      {rule.reason}
                    </Badge>
                  </button>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`删除规则 ${ruleTitle(rule)}`}
                    disabled={busy}
                    onClick={() => setDialog(rule)}
                  >
                    <Trash2 size={14} />
                  </Button>
                </div>
              );
            })}
          </Group>
          <p className="text-ink-muted text-sm">
            {full
              ? "已达到上限，请先删除不用的规则。"
              : "关闭窗口后可在托盘继续运行。电脑休眠或助手退出时暂停检查，恢复后重新判断。"}
          </p>
        </Section>
      </CalendarWorkspace>
      {dialog && (
        <TreeEditor
          view={view}
          dialog={dialog}
          busy={busy}
          onClose={() => setDialog(undefined)}
          onSave={save}
        />
      )}
    </div>
  );
}
