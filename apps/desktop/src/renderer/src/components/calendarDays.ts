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
  if (day(selected) > day(now)) return day(selected) + 9 * 3600_000;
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
/** Project occurrences, without creating extra timers. Keep an overdue run visible today. */
export function agenda(view: TreeView, date: number): Slot[] {
  const from = day(date),
    to = day(date, 1),
    today = day(view.now);
  const slots: Slot[] = [];
  if (from < today) return slots;
  function repeat(first: number, interval: number, append: (at: number) => void) {
    if (first < from && today === from) append(first);
    if (!interval) {
      if (first >= from && first < to) append(first);
      return;
    }
    const next =
      first + Math.max(0, Math.ceil((Math.max(view.now, from) - first) / interval)) * interval;
    if (first >= from && first < view.now) append(first);
    for (let t = next; t < to; t += interval) append(t);
  }
  for (const event of view.calendar?.events ?? []) {
    const { next, when } = event;
    if (next === undefined) continue;
    const put = (at: number) => {
      slots.push({ event, at });
    };
    if (event.paused) {
      repeat(next, 0, put);
      continue;
    }
    if (when.kind === "daily") {
      const d = new Date(from);
      if (next < from && today === from) put(next);
      if (when.days && !when.days.includes(d.getDay() || 7)) continue;
      const [hour, minute] = when.at.split(":").map(Number);
      const at = d.setHours(hour, minute, 0, 0);
      if (at >= next && at < to) put(at);
    } else repeat(next, when.kind === "every" ? when.hours * 3600000 : 0, put);
  }
  for (const p of view.calendar?.future?.plans ?? []) {
    if (p.nextAt !== undefined) repeat(p.nextAt, 0, (at) => slots.push({ future: p, at }));
  }
  for (const rule of view.rules) {
    if (rule.kind === "after") continue;
    repeat(rule.due, rule.kind === "remind" ? rule.repeat : 0, (at) => slots.push({ rule, at }));
  }
  return slots.sort((a, b) => a.at - b.at);
}
