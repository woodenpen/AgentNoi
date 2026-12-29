import { createHash } from "node:crypto";
import { isQuiet, type Rules } from "./attention-policy.ts";
import { behaviors } from "./behavior-tree.ts";
import type { MailboxSource } from "./mailbox-store.ts";
import { dueOccurrences } from "./schedule-window.ts";
import { checkWhen, nextRun, type ScheduleWhen } from "./schedules.ts";
import type { Store } from "./store.ts";
import { workStatus } from "./work-plan.ts";

export const ATTENTION_KEY = "noi.attention.v1";
const LOG = "noi.calendar.history.v1";
export type CalendarPolicy = {
  mode: "remind" | "work";
  until?: string;
  /** Repeating calendar entries can opt into bounded, clock-aligned catch-up. */
  catchUpMinutes?: number;
  plan?: { id: string; step: number };
  guard?: { team: string; when: "unfinished" | "delivered" };
};
export type CalendarEntry = CalendarPolicy & { title: string; note: string; when: ScheduleWhen };
export type CalendarRevision = { id: string; version: string };
export type CalendarChange =
  | { op: "timing"; change: import("./future-rhythm.ts").TimingChange }
  | { op: "future"; change: import("./future-policy.ts").FutureChange }
  | { op: "save"; items: CalendarEntry[]; fromPlan?: boolean; replace?: CalendarRevision }
  | ({ op: "pause" | "resume" | "remove" } & CalendarRevision);
export type CalendarRecord = {
  plan?: CalendarPolicy["plan"];
  id: string;
  title: string;
  scheduled: number;
  /** Inclusive range from the oldest missed trigger to the one evaluated. */
  combined?: { first: number; count: number };
  catchUpMinutes?: number;
  at: number;
  outcome: "reminded" | "dispatched" | "skipped";
  reason: string;
};

export function calendarHistory(store: Store) {
  return store.getState<CalendarRecord[]>(LOG) ?? [];
}
export function recordCalendar(store: Store, item: CalendarRecord) {
  store.setState(LOG, [item, ...calendarHistory(store)].slice(0, 80), new Date(item.at));
}
export function localTime(date: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
export function localInstant(value: string) {
  const d = nextRun(checkWhen({ kind: "once", at: value }), new Date(0));
  if (!d || localTime(d) !== value.replace("T", " ")) throw new Error("请检查本地日期和时间。");
  return d;
}
export function policyFor(source: MailboxSource): CalendarPolicy {
  return (source.config.calendar as CalendarPolicy | undefined) ?? { mode: "work" };
}
export function revision(source: MailboxSource, next?: string) {
  return createHash("sha256")
    .update(
      JSON.stringify([source.id, source.name, source.note, source.config, source.paused, next]),
    )
    .digest("hex");
}

export function prepareEntry(store: Store, input: CalendarEntry, now: Date) {
  if (!input || !["work", "remind"].includes(input.mode)) throw new Error("请选择执行方式。");
  function text(value: string, max: number) {
    if (typeof value !== "string" || !value.trim() || value.length > max)
      throw new Error(`请填写 1 到 ${max} 字的标题或内容。`);
    return store.memory.redact(value.trim());
  }
  const name = text(input.title, 40),
    note = text(input.note, 2000);
  const when = checkWhen(input.when);
  const next = nextRun(when, now);
  if (!next) throw new Error("请将执行时间设在未来。");
  if (when.kind === "once") localInstant(when.at);
  const calendar: CalendarPolicy = { mode: input.mode };
  if (input.until) {
    if (when.kind !== "once" || localInstant(input.until) <= next)
      throw new Error("失效时间须晚于单次日程的开始时间。");
    calendar.until = input.until;
  }
  if (input.catchUpMinutes !== undefined) {
    if (
      when.kind === "once" ||
      !Number.isSafeInteger(input.catchUpMinutes) ||
      input.catchUpMinutes < 1 ||
      input.catchUpMinutes > 1440
    )
      throw Error("补做时限仅适用于重复日程，须为 1 至 1440 分钟的整数。");
    calendar.catchUpMinutes = input.catchUpMinutes;
  }
  if (input.guard) {
    const { team, when: condition } = input.guard;
    if (
      when.kind !== "once" ||
      !["unfinished", "delivered"].includes(condition) ||
      !store.workTeams.get(team)
    )
      throw new Error("请为单次日程选择有效的团队任务。");
    calendar.guard = { team, when: condition };
  }
  return { kind: "timer" as const, name, note, config: { when, calendar } };
}

type Evidence = {
  name: string;
  pass: boolean;
};
type Verdict =
  | "gone"
  | "done"
  | "expired"
  | "late"
  | "paused"
  | "early"
  | "quiet"
  | "pending"
  | "notify"
  | "noModel"
  | "wake";
type Facts = {
  paused: boolean;
  muted: boolean;
  due: boolean;
  expired: boolean;
  late: boolean;
  team: ReturnType<typeof workStatus> | "missing" | undefined;
  guard: CalendarPolicy["guard"];
  remind: boolean;
  ready: boolean;
  trace: Evidence[];
};
const { selector, sequence, condition, action } = behaviors<Facts, Verdict>();
function test(name: string, predicate: (f: Facts) => boolean) {
  return condition((f) => {
    const pass = predicate(f);
    f.trace.push({ name, pass });
    return pass;
  });
}
// Ordered groups give the same path to the host and the desktop. A running leaf
// yields control until the next tick. Expired work never waits out quiet hours.
const tree = selector(
  sequence(
    test("尚未到约定时间", (f) => !f.due),
    action("early", "running"),
  ),
  sequence(
    test("关联任务已删除", (f) => f.team === "missing"),
    action("gone"),
  ),
  sequence(
    test("仅未交付时跟进，现已交付", (f) =>
      f.guard?.when === "unfinished" && f.team === "delivered"),
    action("done"),
  ),
  sequence(
    test("已超过有效期", (f) => f.expired),
    action("expired"),
  ),
  sequence(
    test("已暂停", (f) => f.paused),
    action("paused", "running"),
  ),
  sequence(
    test("最近一次已超过补做时限", (f) => f.late),
    action("late"),
  ),
  sequence(
    test("处于免打扰时段", (f) => f.muted),
    action("quiet", "running"),
  ),
  sequence(
    test("需要先交付，当前未交付", (f) => f.guard?.when === "delivered" && f.team !== "delivered"),
    action("pending", "running"),
  ),
  selector(
    sequence(
      test("只需提醒用户", (f) => f.remind),
      action("notify"),
    ),
    sequence(
      test("主代理暂不可用", (f) => !f.ready),
      action("noModel", "running"),
    ),
    action("wake"),
  ),
);
const reason: Record<Verdict, string> = {
  gone: "关联任务已删除",
  done: "已交付，取消催办",
  expired: "已过期，跳过",
  late: "超过补做时限，跳过本次",
  paused: "已暂停",
  early: "等待约定时间",
  quiet: "免打扰，稍后复查",
  pending: "等待团队交付",
  notify: "发送提醒",
  noModel: "等待主代理可用",
  wake: "交给主代理执行",
};
export function calendarDecision(
  store: Store,
  source: MailboxSource,
  due: string | undefined,
  now: Date,
  ready: boolean,
  manual = false,
) {
  const rule = policyFor(source);
  const state = store.getState<Rules>(ATTENTION_KEY);
  const work = rule.guard && store.workTeams.get(rule.guard.team);
  const batch =
    !manual && due && Date.parse(due) <= +now
      ? dueOccurrences(checkWhen(source.config.when as ScheduleWhen), Date.parse(due), +now)
      : undefined;
  const trace: Evidence[] = [];
  const tick = tree({
    due: manual || (!!due && Date.parse(due) <= now.getTime()),
    paused: source.paused || !!state?.paused,
    muted: isQuiet(state?.quiet, now),
    expired: !!rule.until && localInstant(rule.until) <= now,
    late:
      !!batch &&
      rule.catchUpMinutes !== undefined &&
      +now - batch.scheduled > rule.catchUpMinutes * 60000,
    guard: rule.guard,
    team: work ? workStatus(work) : rule.guard ? "missing" : undefined,
    remind: rule.mode === "remind",
    ready,
    trace,
  });
  if (!tick.intent) throw new Error("Missing calendar decision");
  return {
    intent: tick.intent,
    ...(batch ? { batch } : {}),
    reason: reason[tick.intent],
    trace,
    waiting: tick.status === "running",
  };
}
export function describeEntry(
  store: Store,
  source: MailboxSource,
  due: string | undefined,
  now: Date,
  ready: boolean,
) {
  const rule = policyFor(source);
  const work = rule.guard && store.workTeams.get(rule.guard.team);
  const decision = calendarDecision(store, source, due, now, ready);
  const when = checkWhen(source.config.when as ScheduleWhen);
  return {
    ...rule,
    id: source.id,
    title: store.memory.redact(source.name),
    note: store.memory.redact(source.note),
    when,
    next: due ? Date.parse(due) : undefined,
    paused: source.paused,
    version: revision(source, due),
    decision,
    teamTitle: work && store.memory.redact(work.goal).slice(0, 72),
    teamStatus: work ? workStatus(work) : undefined,
  };
}
