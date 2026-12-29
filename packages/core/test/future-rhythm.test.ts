import { describe, expect, it } from "vitest";
import { planTimes, reviewAdvice } from "../src/calendar-plan.ts";
import { changeTiming, type ReviewTiming, recordMove, reviewTiming } from "../src/future-rhythm.ts";

const minute = 60_000;
const now = +new Date(2026, 3, 20, 7, 0);
const hour = (h: number, day = 0) => +new Date(2026, 3, 20 + day, h);
function history(hours: number[], days = true) {
  let record: ReviewTiming | undefined;
  hours.forEach((h, i) => {
    record = recordMove(record, `p${i}`, now + i * minute, hour(8), hour(h, days ? i : 0));
  });
  return record;
}

describe("Owner-confirmed timing", () => {
  it("agrees with explicit occurrences for 512 calendars, including sub-minute boundaries and future repeats", () => {
    let seed = 503;
    const draw = (max: number) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed % max;
    };
    for (let i = 0; i < 512; i++) {
      const start = hour(8) + draw(90) * minute,
        end = start + (10 + draw(96)) * minute;
      const rules = Array.from({ length: 1 + draw(4) }, (_, k) => ({
        id: String(k),
        kind: "remind" as const,
        note: "",
        due: now + draw(3 * 3600) * 1000,
        repeat: (draw(3) === 0 ? 0 : 120 + draw(4000)) * 1000,
      }));
      const pins = [{ paused: i % 2 === 0, nextAt: hour(8) + draw(150) * minute }];
      const quiet = i % 3 === 0 ? "08:30-09:00" : undefined;
      const blocked = pins.filter((p) => !p.paused).map((p) => p.nextAt);
      for (const r of rules) {
        for (let t = r.due; t < end + 10 * minute; t += r.repeat) {
          blocked.push(t);
          if (!r.repeat) break;
        }
      }
      const free = (t: number) =>
        (!quiet || t < hour(8) + 30 * minute || t >= hour(9)) &&
        blocked.every((b) => Math.abs(b - t) >= 10 * minute);
      const first = (grid: number) => {
        for (let t = start; t <= end - 10 * minute; t += grid * minute) if (free(t)) return t;
        return undefined;
      };
      const view = { now, quiet, rules, calendar: { events: [], future: { plans: pins } } };
      const preview = reviewAdvice(view, start, end, false);
      expect(preview ? preview.alternative : start).toBe(first(1));
      const expected = first(5);
      if (expected === undefined) expect(() => planTimes(view, start, end, 1)).toThrow(/空闲/);
      else expect(planTimes(view, start, end, 1)).toEqual([expected]);
    }
  });
  it("keeps a ten-minute buffer on both sides and skips no occurrence in a long dense calendar", () => {
    const start = hour(8),
      end = start + 31 * 86400000;
    const rules = Array.from({ length: 12 }, (_, i) => ({
      id: String(i),
      kind: "remind" as const,
      note: "",
      due: now + 5000 * i,
      repeat: minute,
    }));
    expect(reviewAdvice({ now, rules }, start, end, false)).toEqual({ issue: "busy" });
    expect(() => planTimes({ now, rules }, start, end, 1)).toThrow(/空闲/);
    const spaced = {
      now,
      rules: [
        {
          id: "one",
          kind: "remind" as const,
          note: "",
          due: start - 10 * minute,
          repeat: 20 * minute,
        },
      ],
    };
    expect(reviewAdvice(spaced, start, end, false)).toBeUndefined();
    expect(reviewAdvice(spaced, start + minute, end, false)).toEqual({
      issue: "busy",
      alternative: start + 20 * minute,
    });
  });
  it("requires independent decisions on at least two dates, including an 80% consensus", () => {
    const at = hour(8);
    expect(reviewTiming(history([9, 9, 9], false), at).candidate).toBeUndefined();
    expect(reviewTiming(history([9, 9, 9, 10]), at).candidate).toBeUndefined();
    const good = history([9, 9, 9, 10, 9]);
    expect(reviewTiming(good, at).candidate).toEqual({ hour: 9, support: 4, days: 4 });
    const revised = recordMove(good, "p0", hour(7) + 30 * minute, hour(9), hour(10));
    expect(reviewTiming(revised, at).candidate).toBeUndefined();
    expect(revised.moves.length).toBe(5);
    expect(reviewTiming(good, now + 31 * 86400000).moves).toHaveLength(0);
    expect(reviewTiming(history(Array(15).fill(10)), at).moves).toHaveLength(8);
    expect(JSON.stringify(reviewTiming(good, at))).not.toContain("p0");
  });
  it("ignores a repeated time, a past time, incorrect candidate acceptance and stale edits", () => {
    const record = history([9, 9, 9]);
    expect(recordMove(record, "x", now, hour(9), hour(9))).toBe(record);
    expect(recordMove(record, "x", now, now - 1, hour(9))).toBe(record);
    const version = record?.version ?? 0;
    expect(() => changeTiming(record, { choice: "accept", hour: 10, version }, hour(8))).toThrow();
    expect(() =>
      changeTiming(record, { choice: "accept", hour: 9, version }, now + 31 * 86400000),
    ).toThrow();
    expect(() => changeTiming(record, { choice: "set", hour: 24, version }, hour(8))).toThrow();
    const dismissed = changeTiming(record, { choice: "dismiss", version }, hour(8));
    expect(dismissed.moves).toEqual([]);
    expect(() => changeTiming(dismissed, { choice: "set", hour: 9, version }, hour(8))).toThrow();
  });
  it("never moves a check over midnight, into quiet hours, too close to a deadline, or more than two hours for a preference", () => {
    const view = { now, rules: [], preferredHour: 9 };
    const start = hour(8) + 20 * minute;
    expect(planTimes(view, start, hour(11), 1)).toEqual([hour(9)]);
    expect(planTimes({ ...view, quiet: "09:00-09:15" }, start, hour(11), 1)).toEqual([
      hour(9) + 15 * minute,
    ]);
    expect(planTimes({ ...view, quiet: "09:00-10:00" }, start, hour(11), 1)).toEqual([start]);
    expect(planTimes({ ...view, preferredHour: 11 }, start, hour(14), 1)).toEqual([start]);
    expect(planTimes(view, start, hour(9) + 15 * minute, 1)).toEqual([start]);
    expect(planTimes({ ...view, preferredHour: 0 }, hour(23), hour(2, 1), 1)).toEqual([hour(23)]);
    expect(
      planTimes(
        {
          ...view,
          preferredHour: 9,
          calendar: { events: [], future: { plans: [{ paused: false, nextAt: hour(9) }] } },
        },
        start,
        hour(11),
        1,
      ),
    ).toEqual([hour(9) + 10 * minute]);
    expect(planTimes(view, start, hour(12), 3)).toEqual(
      planTimes({ now, rules: [] }, start, hour(12), 3),
    );
  });
});
