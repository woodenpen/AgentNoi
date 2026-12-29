import type { CalendarChange, TreeView } from "@agentherd/host/api";

export type EventRow = NonNullable<TreeView["calendar"]>["events"][number];
export type CalendarProps = {
  view: TreeView;
  busy: boolean;
  save: (change: CalendarChange) => Promise<boolean>;
};
export const weekDays = ["一", "二", "三", "四", "五", "六", "日"];
export const localDate = (at: number) => {
  const d = new Date(at);
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
};
export const time = (at: number) => new Date(at).toTimeString().slice(0, 5);
export const stamp = (at: number) => `${localDate(at)}T${time(at)}`;
export function day(at: number, offset = 0) {
  const date = new Date(at);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset).getTime();
}
export function defaultStart(now: number, selected: number) {
  if (day(selected) > day(now)) return new Date(selected).setHours(9, 0, 0, 0);
  return Math.ceil((now + 10 * 60_000) / 900000) * 900000;
}

export function recurrence(event: EventRow) {
  const w = event.when;
  if (w.kind === "every") return `每 ${w.hours} 小时`;
  if (w.kind === "daily")
    return `${w.days ? `每周${w.days.map((n) => weekDays[n - 1]).join("、")}` : "每天"} ${w.at}`;
  return "单次";
}

type Slot = { at: number } & (
  | { event: EventRow }
  | { rule: TreeView["rules"][number] }
  | { future: import("./FuturePlans").Plan }
);
/** One display row per source. An overdue occurrence is shown once today,
 * followed by the exact count of future ones within this local day. */
export function compactAgenda(view: TreeView, date: number) {
  return projectDay(view, date, true);
}
/** Expanded dates for callers that need individual times. */
export function agenda(view: TreeView, date: number) {
  return projectDay(view, date, false);
}
function projectDay(view: TreeView, date: number, compact: boolean) {
  const from = day(date),
    to = day(date, 1),
    today = day(view.now);
  const slots: (Slot & { reps?: number })[] = [];
  if (from < today) return slots;

  function series(slot: Slot, interval = 0) {
    const first = slot.at;
    if (first >= to) return;
    const overdue = first <= view.now && from === today;
    const pending = first >= from || overdue;
    if (!interval) {
      if (pending) slots.push(slot);
      return;
    }
    const after = Math.max(from, view.now + 1);
    const start = first + Math.max(0, Math.ceil((after - first) / interval)) * interval;
    const count = Math.max(0, Math.ceil((to - start) / interval));
    if (compact) {
      if (overdue || count)
        slots.push({ ...slot, at: overdue ? first : start, reps: count + Number(overdue) });
    } else {
      if (overdue) slots.push(slot);
      for (let i = 0; i < count; i++) slots.push({ ...slot, at: start + i * interval });
    }
  }
  for (const event of view.calendar?.events ?? []) {
    const { when } = event;
    const next = event.decision?.batch?.scheduled ?? event.next;
    if (next === undefined) continue;
    if (event.paused || when.kind !== "daily") {
      series(
        { event, at: next },
        !event.paused && when.kind === "every" ? Math.trunc(when.hours * 3600000) : 0,
      );
      continue;
    }
    const d = new Date(from);
    const overdue = next < from && today === from;
    const [hour, minute] = when.at.split(":").map(Number);
    const at = d.setHours(hour, minute, 0, 0);
    const planned =
      (!when.days || when.days.includes(d.getDay() || 7)) &&
      at >= next &&
      at < to &&
      (!overdue || at > view.now);
    if (overdue && planned && compact) slots.push({ event, at: next, reps: 2 });
    else {
      if (overdue) slots.push({ event, at: next });
      if (planned) slots.push({ event, at });
    }
  }
  for (const future of view.calendar?.future?.plans ?? []) {
    if (future.nextAt !== undefined) series({ future, at: future.nextAt });
  }
  for (const rule of view.rules)
    if (rule.kind !== "after")
      series({ rule, at: rule.due }, rule.kind === "remind" ? rule.repeat : 0);
  return slots.sort((a, b) => a.at - b.at);
}
