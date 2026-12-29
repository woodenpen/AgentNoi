import { nextRun, type ScheduleWhen } from "./schedules.ts";

/** Multiple missed triggers become a single decision about the latest occurrence.
 * 'first' stays available for the audit trail. The next fixed slot stays anchored
 * to the original schedule even when the host was asleep. */
export type Occurrences = { first: number; scheduled: number; count: number; next: number };

const localDay = (date: Date) =>
  Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000;

export function dueOccurrences(
  when: ScheduleWhen,
  first: number,
  now: number,
): Occurrences | undefined {
  if (when.kind === "once" || !Number.isFinite(first) || first > now) return undefined;
  if (when.kind === "every") {
    const period = Math.trunc(when.hours * 3600000);
    const completed = Math.floor((now - first) / period);
    const scheduled = first + completed * period;
    return { first, scheduled, count: completed + 1, next: scheduled + period };
  }
  // Count complete local weeks without walking every missed day. The final
  // partial weeks go through the normal local scheduler, including DST changes.
  let scheduled = first,
    count = 1;
  const cursor = nextRun(when, new Date(first));
  if (!cursor) return undefined;
  const weeks = Math.max(0, Math.floor((localDay(new Date(now)) - localDay(cursor) - 1) / 7));
  if (weeks > 0) {
    count += weeks * (when.days?.length ?? 7);
    const [hour, minute] = when.at.split(":").map(Number) as [number, number];
    cursor.setDate(cursor.getDate() + 7 * weeks);
    cursor.setHours(hour, minute, 0, 0);
  }
  let next = cursor;
  while (+next <= now) {
    scheduled = +next;
    count++;
    const following = nextRun(when, next);
    if (!following) return undefined;
    next = following;
  }
  return { first, scheduled, count, next: +next };
}
