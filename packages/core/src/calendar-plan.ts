import { isQuiet, type Rules } from "./attention-policy.ts";
import { type CalendarEntry, type describeEntry, localInstant, localTime } from "./calendar.ts";
import type { HerdContext } from "./herd-context.ts";
import type { TreeView } from "./personal-tree.ts";
import { nextRun } from "./schedules.ts";

export type CalendarRequest = { goal: string; start: string; end: string; model?: string };
type Step = { title: string; note: string };
const minute = 60_000;
const gap = 10 * minute;
const instruction =
  '将目标拆成按先后顺序排列的 2 到 4 个可单独理解的步骤。优先覆盖用户列出的每个要求，无需安排挑选时间。每步写明具体对象、动作及产出。只输出 JSON 对象 {"steps":[{"title":"简短标题","note":"具体执行要求"}]}。每个标题不超过 16 字，内容不超过 60 字。不编造日期、承诺、工具权限或已完成的结果。用用户的语言。';

const stepFormat = {
  name: "calendar_steps",
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["steps"],
    properties: {
      steps: {
        type: "array",
        minItems: 2,
        maxItems: 4,
        items: {
          type: "object",
          additionalProperties: false,
          required: ["title", "note"],
          properties: { title: { type: "string" }, note: { type: "string" } },
        },
      },
    },
  },
};
function readSteps(text: string): Step[] {
  const start = text.indexOf("["),
    end = text.lastIndexOf("]");
  let items: unknown;
  try {
    items = JSON.parse(text.slice(start, end + 1));
  } catch {
    items = undefined;
  }
  if (
    !Array.isArray(items) ||
    items.length < 2 ||
    items.length > 4 ||
    !items.every(
      (i) =>
        typeof i?.title === "string" &&
        i.title.trim() &&
        typeof i.note === "string" &&
        i.note.trim() &&
        i.note.length <= 2000,
    )
  )
    throw new Error("模型未给出可排期的步骤，请重试，或切换到「每行一步」。");
  return items.map(({ title, note }) => ({ title: title.trim().slice(0, 40), note: note.trim() }));
}

/** Only the user's goal is sent to the selected model. Calendar constraints stay local.
 * Every step still needs owner review. Model output cannot choose actions or times. */
export async function draftCalendar(
  ctx: HerdContext,
  request: CalendarRequest,
  read: () => TreeView,
): Promise<CalendarEntry[]> {
  const goal = ctx.store.memory.redact(request.goal.trim());
  if (!goal || goal.length > 1200) throw new Error("请填写 1 到 1200 字的目标。");
  const start = localInstant(request.start).getTime(),
    end = localInstant(request.end).getTime();
  if (start <= ctx.clock.now().getTime() || end - start < gap || end - start > 31 * 86400000)
    throw new Error("请选未来的时间窗口，长度为 10 分钟至 31 天。");
  let steps: Step[];
  if (request.model) {
    const model = ctx.opts.teamModel?.();
    if (!model || model.ref !== request.model)
      throw new Error("所选模型当前不可用，请重试或改用「每行一步」。");
    const signal = AbortSignal.timeout(45_000);
    const raw = await model.complete(instruction, goal, signal, stepFormat);
    signal.throwIfAborted();
    steps = readSteps(raw);
  } else {
    steps = goal
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((note) => ({ title: note.slice(0, 40), note }));
  }
  if (!steps.length || steps.length > 6) throw new Error("请填写 1 到 6 行步骤。");
  const times = planTimes(read(), start, end, steps.length);
  return steps.map(({ title, note }, i) => ({
    title: ctx.store.memory.redact(title),
    note: ctx.store.memory.redact(note),
    mode: "remind",
    when: { kind: "once", at: localTime(new Date(times[i] as number)) },
    until: localTime(new Date(times[i + 1] ?? end)),
  }));
}

/** Reserve ten minutes around known triggers. Prefer evenly spaced stages, but leave
 * enough future slots for later stages. Re-read the live week after model latency. */
type PlanningView = Pick<Rules, "rules"> & {
  quiet?: string | undefined;
  /** Applies only to the single flexible review, never to fixed entries. */
  preferredHour?: number | undefined;
  now: number;
  calendar?:
    | {
        events: ReturnType<typeof describeEntry>[];
        future?: { plans: { paused: boolean; nextAt?: number | undefined }[] };
      }
    | undefined;
};
/** Build once per search. A one-minute reminder can repeat 44,640 times in
 * a month. Keep its phase instead of allocating a timestamp for every occurrence. */
function busyCalendar(view: PlanningView, start: number, end: number) {
  const busy: number[] = [];
  const periodic: { first: number; repeat: number }[] = [];
  function reserve(at: number | undefined, repeat = 0) {
    if (at === undefined || at >= end + gap) return;
    if (repeat > 0) periodic.push({ first: at, repeat });
    else if (at > start - gap) busy.push(at);
  }
  for (const event of view.calendar?.events ?? []) {
    if (event.paused) continue;
    const when = event.when;
    if (when.kind === "daily") {
      let d = nextRun(when, new Date(start - gap));
      while (d && d.getTime() < end + gap) {
        reserve(d.getTime());
        d = nextRun(when, d);
      }
    } else reserve(event.next, when.kind === "every" ? when.hours * 3600000 : 0);
  }
  for (const p of view.calendar?.future?.plans ?? []) if (!p.paused) reserve(p.nextAt);
  for (const rule of view.rules)
    if ("due" in rule) reserve(rule.due, rule.kind === "remind" ? rule.repeat : 0);
  busy.sort((a, b) => a - b);
  let cursor = 0;
  // Every caller walks forward. A gap of exactly ten minutes is allowed.
  return (t: number) => {
    while (cursor < busy.length && (busy[cursor] as number) <= t - gap) cursor++;
    if ((busy[cursor] ?? Infinity) < t + gap) return true;
    for (const { first, repeat } of periodic) {
      if (first >= t + gap) continue;
      if (t < first) return true;
      const since = (t - first) % repeat;
      if (since < gap || repeat - since < gap) return true;
    }
    return false;
  };
}
export type ReviewAdvice = {
  issue: "quiet" | "busy" | "cap" | "tight" | "noSlot";
  alternative?: number;
};

/** Local, advisory only. Never infer event titles, move earlier than a pin,
 * or treat an available time as permission to start a review. */
export function reviewAdvice(
  view: PlanningView,
  start: number,
  end: number,
  capped: boolean,
): ReviewAdvice | undefined {
  const day = new Date(view.now);
  const reset = capped ? day.setHours(24, 0, 0, 0) : 0;
  if (start >= end) return { issue: "tight" };
  const blocked = busyCalendar(view, start, end);
  const issue =
    start < reset
      ? "cap"
      : isQuiet(view.quiet, new Date(start))
        ? "quiet"
        : end - start < gap
          ? "tight"
          : blocked(start)
            ? "busy"
            : undefined;
  if (!issue) return undefined;
  // Search at minute precision. A suggested time must survive the local-time
  // editor round trip, including the repeated hour on a clock change.
  let t = Math.max(start + minute, reset, Math.ceil((view.now + 1) / minute) * minute);
  for (; t <= end - gap; t += minute) {
    if (blocked(t) || (view.quiet && isQuiet(view.quiet, new Date(t)))) continue;
    if (+localInstant(localTime(new Date(t))) !== t) continue;
    return { issue, alternative: t };
  }
  return { issue };
}

export function planTimes(view: PlanningView, start: number, end: number, count: number) {
  const blocked = busyCalendar(view, start, end);
  const open: number[] = [];
  let fallback: number | undefined;
  for (let t = start; t <= end - gap; t += 5 * minute) {
    if (
      fallback !== undefined &&
      (t > fallback + 120 * minute ||
        t > end - 30 * minute ||
        new Date(t).toDateString() !== new Date(fallback).toDateString())
    )
      return [fallback];
    if (t <= view.now || blocked(t) || (view.quiet && isQuiet(view.quiet, new Date(t)))) continue;
    if (count === 1) {
      if (view.preferredHour === undefined || new Date(t).getHours() === view.preferredHour)
        return [t];
      fallback ??= t;
      continue;
    }
    open.push(t);
  }
  if (fallback !== undefined) return [fallback];
  const earliest: number[] = [];
  for (const t of open) {
    if (t >= (earliest.at(-1) ?? -Infinity) + gap) earliest.push(t);
    if (earliest.length === count) break;
  }
  const times: number[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const target = start + ((end - start) * i) / count;
    const bound = (times[0] ?? end) - gap;
    let chosen: number | undefined;
    for (const t of open) {
      if (t > bound) break;
      if (t < (earliest[i] ?? Infinity)) continue;
      if (chosen === undefined || Math.abs(t - target) < Math.abs(chosen - target)) chosen = t;
    }
    if (chosen === undefined)
      throw new Error("空闲时间不足，请扩大范围或减少步骤。每步至少预留 10 分钟。");
    times.unshift(chosen);
  }
  return times;
}
/** The owner may leave a preview open while the rest of the calendar changes. */
export function checkPlan(before: TreeView, items: CalendarEntry[]) {
  if (!Array.isArray(items) || !items.length || items.length > 6)
    throw new Error("一次可安排 1 至 6 件事。");
  let previousEnd = 0;
  for (const item of items) {
    if (item.when.kind !== "once" || !item.until) throw new Error("排期中的每一步都需要起止时间。");
    const start = localInstant(item.when.at).getTime();
    const end = localInstant(item.until).getTime();
    if (end - start < gap || start < previousEnd)
      throw new Error("每一步至少留出 10 分钟，时间不能重叠。");
    previousEnd = end;
    if (start <= before.now) throw new Error("计划中的时间已过，请重新排期。");
    try {
      planTimes(before, start, start + gap, 1);
    } catch {
      throw new Error("所选时间与其他安排或免打扰冲突，请调整时间后确认。");
    }
  }
}
