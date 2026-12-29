import type { TreeView } from "@agentherd/host/api";
import {
  Bell,
  CalendarDays,
  ChevronRight,
  GitBranch,
  GitFork,
  Hourglass,
  ListChecks,
} from "lucide-react";
import type { ReactNode } from "react";
import type { EventRow } from "./calendarDays";
import { recurrence, stamp } from "./calendarDays";
import { ruleTitle, typeLabel } from "./TreeDiagram";
import { Badge, Button, Group } from "./ui";

type Rule = TreeView["rules"][number];
type Node = { event: EventRow } | { rule: Rule };
function branch(node: Node) {
  if ("rule" in node) {
    const r = node.rule;
    return {
      id: r.id,
      title: ruleTitle(r),
      hint: typeLabel(r),
      decision: r,
      trigger:
        r.kind === "after"
          ? "团队任务交付"
          : stamp(r.due).replace("T", " ") + (r.kind === "watch" ? " 到期或提前受阻" : ""),
      outcome:
        r.effect === "retire" ? "结束跟进" : r.effect === "notify" ? "发出提醒" : "等待下一次检查",
      checks:
        r.kind === "after"
          ? ["若任务已移除，取消跟进", "暂停或免打扰时等候", "交付后发送验收提醒"]
          : r.kind === "watch"
            ? ["已交付就取消催办", "暂停或免打扰时等候", "受阻或到期未交付就提醒"]
            : ["暂停或免打扰时等候", "到时发送提醒"],
    };
  }
  const e = node.event;
  return {
    id: e.id,
    title: e.title,
    hint: recurrence(e),
    decision: e.decision,
    trigger: e.next ? stamp(e.next).replace("T", " ") : "尚无触发时间",
    outcome: e.decision.waiting
      ? "等待下一次检查"
      : e.decision.intent === "wake"
        ? "唤醒主代理"
        : e.decision.intent === "notify"
          ? "发出提醒"
          : "跳过本次",
    checks: [
      ...(e.guard
        ? [e.guard.when === "unfinished" ? "任务已交付就取消催办" : "任务未交付就继续等待"]
        : []),
      ...(e.until ? [`超过 ${e.until.replace("T", " ")} 就跳过`] : []),
      ...(e.catchUpMinutes ? [`多轮只判断最近一次，迟到超过 ${e.catchUpMinutes} 分钟就跳过`] : []),
      "暂停或免打扰时推迟",
      e.mode === "work" ? "条件满足，交给主代理" : "条件满足，直接提醒",
    ],
  };
}
function Limb({ children }: { children: ReactNode }) {
  return (
    <div className="relative ml-2.5 border-line-strong border-l pl-4">
      <span className="absolute top-4 left-0 h-px w-4 bg-[var(--ah-border-strong)]" />
      {children}
    </div>
  );
}
export function DecisionTree({
  view,
  focus,
  select,
  edit,
  openRules,
}: {
  view: TreeView;
  focus?: string;
  select: (id: string) => void;
  edit: (event: EventRow) => void;
  openRules: (id?: string) => void;
}) {
  const groups = [
    {
      title: "日历安排",
      icon: CalendarDays,
      items: [...(view.calendar?.events ?? [])]
        .sort((a, b) => (a.next ?? 0) - (b.next ?? 0))
        .map((event) => ({ event })),
    },
    {
      title: "任务跟进",
      icon: ListChecks,
      items: view.rules.filter((r) => r.kind !== "remind").map((rule) => ({ rule })),
    },
    {
      title: "定时提醒",
      icon: Bell,
      items: view.rules.filter((r) => r.kind === "remind").map((rule) => ({ rule })),
    },
  ];
  const nodes: Node[] = groups.flatMap((g) => g.items as Node[]);
  const selected = nodes.find((n) => branch(n).id === focus) ?? nodes[0];
  if (!selected)
    return (
      <Group>
        <div className="flex items-center justify-between gap-3 p-5">
          <span>添加日程或跟进规则后，这里会显示实时判断。</span>
          <Button onClick={() => openRules()}>模拟任务催办</Button>
        </div>
      </Group>
    );
  const row = branch(selected);
  const batch = "event" in selected ? selected.event.plan?.id : undefined;
  const stages = batch
    ? [
        ...(view.calendar?.events ?? [])
          .filter((e) => e.plan?.id === batch)
          .map((e) => ({
            id: e.id,
            title: e.title,
            at: e.next ?? 0,
            label: e.paused ? "已暂停" : e.mode === "work" ? "主代理执行" : "提醒我",
            active: true,
          })),
        ...(view.calendar?.history ?? [])
          .filter((e) => e.plan?.id === batch)
          .map((e) => ({
            id: e.id,
            title: e.title,
            at: e.scheduled,
            label:
              e.outcome === "skipped"
                ? "已跳过"
                : e.outcome === "reminded"
                  ? "已提醒"
                  : "已交给主代理",
            active: false,
          })),
      ].sort((a, b) => a.at - b.at)
    : [];
  return (
    <Group>
      <div className="grid grid-cols-[minmax(164px,0.95fr)_minmax(230px,1.45fr)]">
        <div className="min-w-0 border-line border-r bg-inset px-4 py-4">
          <div className="flex items-center gap-2 font-medium">
            <GitFork size={16} className="text-accent-text" />
            个人行为树
          </div>
          {groups.map((g) => (
            <Limb key={g.title}>
              <div className="flex items-center gap-2 py-2 text-ink-2">
                <g.icon size={14} />
                {g.title}
                <span className="text-ink-muted text-xs">{g.items.length}</span>
              </div>
              {g.items.map((n) => {
                const r = branch(n);
                return (
                  <Limb key={r.id}>
                    <button
                      type="button"
                      title={r.title}
                      aria-pressed={r.id === row.id}
                      onClick={() => select(r.id)}
                      className={`flex w-full min-w-0 items-center gap-1 rounded-md px-2 py-2 text-left ${r.id === row.id ? "bg-accent-soft text-accent-text" : "hover:bg-hover"}`}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{r.title}</span>
                        <span className="mt-0.5 block truncate text-ink-muted text-xs">
                          {r.decision.reason}
                        </span>
                      </span>
                      {r.id === row.id && <ChevronRight size={14} />}
                    </button>
                  </Limb>
                );
              })}
            </Limb>
          ))}
        </div>
        <div className="min-w-0 p-4">
          <div className="mb-3 flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="break-words font-medium">{row.title}</p>
              <p className="mt-1 text-ink-muted text-sm">
                {row.hint} · {row.trigger}
              </p>
            </div>
            <Button
              size="sm"
              variant="link"
              onClick={() => ("event" in selected ? edit(selected.event) : openRules(row.id))}
            >
              查看设置
            </Button>
          </div>
          {stages.length > 1 && (
            <div className="mb-4">
              <p className="mb-1 font-medium">同一计划 · 分时触发</p>
              {stages.map((s) => (
                <Limb key={s.id}>
                  <button
                    type="button"
                    disabled={!s.active}
                    onClick={() => select(s.id)}
                    className={
                      s.id === row.id
                        ? "flex w-full items-center gap-2 py-1.5 text-left text-accent-text text-sm"
                        : "flex w-full items-center gap-2 py-1.5 text-left text-ink-muted text-sm enabled:hover:text-ink"
                    }
                  >
                    <span className="shrink-0 tabular-nums">
                      {stamp(s.at).slice(5).replace("T", " ")}
                    </span>
                    <span className="min-w-0 flex-1 truncate" title={s.title}>
                      {s.title}
                    </span>
                    <span className="shrink-0">{s.label}</span>
                  </button>
                </Limb>
              ))}
            </div>
          )}
          {"event" in selected && selected.event.guard && (
            <p className="mb-3 text-ink-muted text-sm">
              关联任务 · {selected.event.teamTitle ?? "已删除"}{" "}
              {selected.event.teamStatus &&
                " · " +
                  {
                    ready: "待继续",
                    delivered: "已交付",
                    blocked: "受阻",
                    planned: "待执行",
                    running: "进行中",
                  }[selected.event.teamStatus]}
            </p>
          )}
          <div className="flex items-center gap-2 font-medium">
            <GitBranch size={15} />
            触发条件
          </div>
          {row.checks.map((check) => (
            <Limb key={check}>
              <div className="py-1.5 text-ink-2 text-sm">{check}</div>
            </Limb>
          ))}
          <div className="mt-4 flex items-center gap-2 font-medium">
            <Hourglass size={15} />
            本次判断
          </div>
          {row.decision.trace.map((t) => (
            <Limb key={t.name}>
              <div className="flex items-center justify-between gap-3 py-1.5 text-sm">
                <span>{t.name}</span>
                <Badge tone={t.pass ? "blue" : "gray"}>{t.pass ? "是" : "否"}</Badge>
              </div>
            </Limb>
          ))}
          <div className="mt-2 rounded-lg bg-accent-soft px-3 py-2 text-accent-text text-sm">
            {row.decision.reason} · {row.outcome}
          </div>
        </div>
      </div>
    </Group>
  );
}
