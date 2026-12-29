import type { TreeView } from "@agentherd/host/api";
import {
  Bell,
  Bot,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  GitBranch,
  Pause,
  Pencil,
  Play,
  Plus,
  Sparkles,
} from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { useApp } from "../store";
import { CalendarEditor } from "./CalendarEditor";
import { CalendarPlan } from "./CalendarPlan";
import {
  type CalendarProps,
  compactAgenda,
  day,
  type EventRow,
  localDate,
  recurrence,
  stamp,
  time,
  weekDays,
} from "./calendarDays";
import { DecisionTree } from "./DecisionTree";
import { FuturePlans, planStatus } from "./FuturePlans";
import { ruleTitle, typeLabel } from "./TreeDiagram";
import { Badge, Button, Group, IconTile, Section, Segmented } from "./ui";

const tabs = [
  { value: "calendar", label: "日历" },
  { value: "future", label: "自主计划" },
  { value: "tree", label: "决策树" },
  { value: "history", label: "执行记录" },
  { value: "rules", label: "提醒规则" },
] as const;
type Tab = (typeof tabs)[number]["value"];
type History = NonNullable<TreeView["calendar"]>["history"];
function Records({ items }: { items: History }) {
  return (
    <Group>
      {!items.length && (
        <p className="p-5 text-ink-muted">日程触发后，这里会显示原定时间和实际处理结果。</p>
      )}
      {items.map((entry) => (
        <div
          key={entry.id + entry.at + entry.outcome}
          className="flex items-center gap-3 px-4 py-3"
        >
          <span className="w-20 shrink-0 text-ink-muted text-sm tabular-nums">
            {stamp(entry.at).slice(5).replace("T", " ")}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium">{entry.title}</p>
            <p className="mt-1 text-ink-muted text-sm">
              {entry.combined
                ? `合并 ${entry.combined.count} 轮 · ${stamp(entry.combined.first).slice(5).replace("T", " ")} 至 ${stamp(entry.scheduled).slice(5).replace("T", " ")}`
                : `原定 ${stamp(entry.scheduled).replace("T", " ")}`}{" "}
              · {entry.reason}
              {entry.catchUpMinutes && ` · 补做时限 ${entry.catchUpMinutes} 分钟`}
            </p>
          </div>
          <Badge
            tone={
              entry.outcome === "skipped"
                ? "gray"
                : entry.outcome === "dispatched"
                  ? "blue"
                  : "green"
            }
          >
            {entry.outcome === "skipped"
              ? "已跳过"
              : entry.outcome === "dispatched"
                ? "已交给主代理"
                : "已发出提醒"}
          </Badge>
        </div>
      ))}
    </Group>
  );
}

export function CalendarWorkspace({
  view,
  busy,
  save,
  children,
  activateRule,
  refresh,
}: CalendarProps & {
  refresh: () => void;
  children: ReactNode;
  activateRule: (id?: string) => void;
}) {
  const [tab, setTab] = useState<Tab>(() => (useApp.getState().openPlan ? "future" : "calendar"));
  const [date, setDate] = useState<number>();
  const [focus, setFocus] = useState<string>();
  const [planFocus, setPlanFocus] = useState<string | undefined>(() => useApp.getState().openPlan);
  useEffect(() => {
    useApp.setState({ openPlan: undefined });
  }, []);
  const [dialog, setDialog] = useState<"new" | "plan" | EventRow>();
  const today = day(view.now);
  const selected = date ?? today;
  const week = day(selected, -((new Date(selected).getDay() + 6) % 7));
  const calendar = view.calendar;
  if (!calendar) return <>{children}</>;
  const history = calendar.history;
  const warnings = calendar.future.plans.filter((p) => p.advice).sort((a, b) => a.until - b.until);
  const firstWarning = warnings[0];
  const days = weekDays.map((name, i) => {
    const at = day(week, i);
    const slots = compactAgenda(view, at);
    const records = history.filter((e) => day(e.at) === at);
    return { at, name, slots, records };
  });
  const current = days.find((d) => d.at === selected) ?? days[0];
  const unique = current.slots;
  const follow = view.rules.filter((r) => r.kind === "after");
  const openRules = (id?: string) => {
    setTab("rules");
    activateRule(id);
  };
  const inspect = (id: string) => {
    setFocus(id);
    setTab("tree");
  };
  const common = {
    view,
    busy,
    save: async (change: Parameters<CalendarProps["save"]>[0]) => {
      const ok = await save(change);
      if (ok && change.op === "save") {
        const when = change.items[0].when;
        if (when.kind === "once") {
          const target = day(new Date(when.at.replace(" ", "T")).getTime());
          setDate(target === today ? undefined : target);
          setTab("calendar");
        }
      }
      return ok;
    },
    selected,
    close: () => {
      if (!busy) setDialog(undefined);
    },
  };
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmented
          label="行为树视图"
          value={tab}
          options={tabs}
          onChange={(v) => {
            setTab(v);
            refresh();
          }}
        />
        <div className="flex gap-2">
          <Button size="sm" disabled={busy} onClick={() => setDialog("plan")}>
            <Sparkles size={14} />
            目标排期
          </Button>
          <Button size="sm" variant="primary" disabled={busy} onClick={() => setDialog("new")}>
            <Plus size={14} />
            新建日程
          </Button>
        </div>
      </div>
      {tab === "future" && (
        <FuturePlans view={view} busy={busy} selected={selected} focus={planFocus} save={save} />
      )}
      {tab === "rules" && children}
      {tab === "history" && (
        <Section
          title="最近的日程"
          hint="保留最近 80 条。交给主代理后，实际结果请在对话或任务中查看。"
        >
          <Records items={history} />
        </Section>
      )}
      {tab === "tree" && (
        <Section title="实时决策" hint="选择左侧分支，查看触发条件与实际检查结果。">
          <DecisionTree
            view={view}
            focus={focus}
            select={setFocus}
            edit={setDialog}
            openRules={openRules}
          />
        </Section>
      )}
      {tab === "calendar" && (
        <>
          {firstWarning && (
            <button
              type="button"
              className="flex w-full items-center gap-3 rounded-xl bg-warning-soft px-4 py-3 text-left text-sm text-warning-text hover:brightness-95"
              onClick={() => {
                setPlanFocus(firstWarning.id);
                setTab("future");
              }}
            >
              <CalendarDays size={16} className="shrink-0" />
              <span className="shrink-0 font-medium">{warnings.length} 项复盘需要核对时间</span>
              <span className="min-w-0 flex-1 truncate">{firstWarning.goal}</span>
              <span className="flex shrink-0 items-center gap-1">
                查看计划
                <ChevronRight size={14} />
              </span>
            </button>
          )}
          <Group>
            <div className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="flex items-center gap-2">
                <CalendarDays size={16} className="text-accent-text" />
                <span className="font-medium">
                  {new Date(selected).toLocaleDateString("zh-CN", {
                    year: "numeric",
                    month: "long",
                  })}
                </span>
                <input
                  aria-label="跳转日期"
                  type="date"
                  value={localDate(selected)}
                  onChange={(e) => {
                    if (e.target.value) setDate(new Date(`${e.target.value}T00:00`).getTime());
                  }}
                  className="w-5 cursor-pointer text-transparent"
                />
              </div>
              <div className="flex gap-1">
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label="上一周"
                  onClick={() => setDate(day(selected, -7))}
                >
                  <ChevronLeft size={15} />
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setDate(undefined)}>
                  今天
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label="下一周"
                  onClick={() => setDate(day(selected, 7))}
                >
                  <ChevronRight size={15} />
                </Button>
              </div>
            </div>
            <div className="grid grid-cols-7 gap-1 p-2">
              {days.map((d) => (
                <button
                  type="button"
                  key={d.at}
                  aria-label={localDate(d.at)}
                  aria-pressed={d.at === selected}
                  onClick={() => setDate(d.at === today ? undefined : d.at)}
                  className={`flex min-w-0 flex-col items-center gap-1 rounded-lg py-2 ${d.at === selected ? "bg-accent-soft text-accent-text" : "hover:bg-hover"}`}
                >
                  <span className="text-sm">{d.at === today ? "今天" : `周${d.name}`}</span>
                  <span className="font-semibold text-xl tabular-nums">
                    {new Date(d.at).getDate()}
                  </span>
                  <span className="flex h-2 items-center gap-1">
                    {d.slots.some(
                      (s) => "future" in s || ("event" in s && s.event.mode === "work"),
                    ) && <span className="size-1.5 rounded-full bg-accent" />}
                    {d.slots.some(
                      (s) => "rule" in s || ("event" in s && s.event.mode === "remind"),
                    ) && <span className="size-1.5 rounded-full bg-warning" />}
                    {!!d.records.length && <span className="size-1.5 rounded-full bg-success" />}
                  </span>
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-4 px-4 py-2 text-ink-muted text-xs">
              <span className="flex items-center gap-1.5">
                <span className="size-1.5 rounded-full bg-accent" />
                主代理执行
              </span>
              <span className="flex items-center gap-1.5">
                <span className="size-1.5 rounded-full bg-warning" />
                提醒
              </span>
              <span className="flex items-center gap-1.5">
                <span className="size-1.5 rounded-full bg-success" />
                已有记录
              </span>
              <span className="ml-auto">本机时间 · {time(view.now)}</span>
            </div>
          </Group>
          <Section
            title={`${new Date(selected).getMonth() + 1} 月 ${new Date(selected).getDate()} 日 · ${selected < today ? "历史安排" : "待办日程"}`}
            actions={
              !!unique.length && (
                <span className="text-ink-muted text-sm">{unique.length} 项安排</span>
              )
            }
          >
            {selected >= today && (
              <Group>
                {!unique.length && (
                  <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-5">
                    <div>
                      <div className="font-medium">这天还没有定时安排</div>
                      <p className="mt-1 text-ink-muted text-sm">
                        写下一个目标，先看看每一步可以安排在什么时候。
                      </p>
                    </div>
                    <Button onClick={() => setDialog("plan")} disabled={busy}>
                      试着排期
                    </Button>
                  </div>
                )}
                {unique.map((slot) => {
                  if ("future" in slot) {
                    const p = slot.future;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          setPlanFocus(p.id);
                          setTab("future");
                        }}
                        className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-hover"
                      >
                        <span className="w-11 text-ink-2 tabular-nums">{time(slot.at)}</span>
                        <IconTile tone="blue">
                          <Bot size={16} />
                        </IconTile>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{p.goal}</span>
                          <span className="mt-1 block truncate text-ink-muted text-sm">
                            自主计划 · {p.next}
                          </span>
                        </span>
                        <Badge tone={p.advice ? "amber" : p.paused ? "gray" : "blue"}>
                          {p.advice ? "核对时间" : planStatus(p)}
                        </Badge>
                        <ChevronRight size={15} />
                      </button>
                    );
                  }
                  const e = "event" in slot ? slot.event : undefined;
                  const rule = "rule" in slot ? slot.rule : undefined;
                  const id = e?.id ?? rule?.id ?? "";
                  const title = rule ? ruleTitle(rule) : e?.title;
                  const work = e?.mode === "work";
                  const reason = rule ? typeLabel(rule) : e && recurrence(e);
                  const status = e?.paused
                    ? "已暂停"
                    : slot.at <= view.now
                      ? (e?.decision.reason ?? rule?.reason)
                      : e?.guard
                        ? e.guard.when === "unfinished"
                          ? "交付后跳过"
                          : "等交付后执行"
                        : undefined;
                  const reps = slot.reps ?? 1;
                  return (
                    <div key={id} className="flex items-center gap-1 pr-2">
                      <button
                        type="button"
                        onClick={() => inspect(id)}
                        className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3 text-left hover:bg-hover"
                      >
                        <span className="w-11 text-ink-2 tabular-nums">{time(slot.at)}</span>
                        <IconTile tone={work ? "blue" : "amber"}>
                          {work ? <Bot size={16} /> : <Bell size={15} />}
                        </IconTile>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium" title={title}>
                            {title}
                          </span>
                          <span className="mt-1 block truncate text-ink-muted text-sm">
                            {work ? "主代理执行" : "提醒我"} · {reason}
                            {e?.catchUpMinutes ? ` · 最多迟到 ${e.catchUpMinutes} 分钟` : ""}
                            {reps > 1 ? ` · 当天 ${reps} 次` : ""}
                            {e?.until
                              ? " · " +
                                (e.until.slice(0, 10) === localDate(selected)
                                  ? e.until.slice(-5)
                                  : e.until.replace("T", " ")) +
                                " 失效"
                              : ""}
                          </span>
                        </span>
                        {status && <Badge>{status}</Badge>}
                        <GitBranch size={14} className="text-ink-muted" />
                      </button>
                      {e && (
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={(e.paused ? "恢复 " : "暂停 ") + e.title}
                          disabled={busy}
                          onClick={() =>
                            void save({
                              op: e.paused ? "resume" : "pause",
                              id: e.id,
                              version: e.version,
                            })
                          }
                        >
                          {e.paused ? <Play size={14} /> : <Pause size={14} />}
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`查看设置 ${title}`}
                        disabled={busy}
                        onClick={() => (e ? setDialog(e) : openRules(id))}
                      >
                        <Pencil size={14} />
                      </Button>
                    </div>
                  );
                })}
              </Group>
            )}
            {(selected < today || !!current.records.length) && <Records items={current.records} />}
          </Section>
          {!!follow.length && (
            <Section title="持续跟进" hint="由任务状态触发，没有固定时间。">
              <Group>
                {follow.map((r) => (
                  <button
                    type="button"
                    key={r.id}
                    className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-hover"
                    onClick={() => inspect(r.id)}
                  >
                    <IconTile tone="blue">
                      <GitBranch size={15} />
                    </IconTile>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{ruleTitle(r)}</span>
                      <span className="mt-1 block truncate text-ink-muted text-sm">
                        {r.goal ?? r.team}
                      </span>
                    </span>
                    <Badge>{r.reason}</Badge>
                    <ChevronRight size={14} className="text-ink-muted" />
                  </button>
                ))}
              </Group>
            </Section>
          )}
          <p className="text-ink-muted text-sm">
            关闭窗口后可在托盘运行。电脑休眠或助手退出时无法触发，恢复后重新检查，重复日程最多补一次。
          </p>
        </>
      )}
      {dialog === "plan" ? (
        <CalendarPlan {...common} />
      ) : (
        dialog && <CalendarEditor {...common} event={dialog === "new" ? undefined : dialog} />
      )}
    </div>
  );
}
