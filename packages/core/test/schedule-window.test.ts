import { describe, expect, it } from "vitest";
import { dueOccurrences } from "../src/schedule-window.ts";
import { checkWhen, nextRun } from "../src/schedules.ts";

describe("Fixed calendar catch-up boundaries", () => {
  it("matches a day-by-day walk across weeks, sparse weekdays and local clock changes", () => {
    const origin = new Date(2025, 0, 2, 12);
    for (const at of ["00:15", "01:30", "02:30", "23:45"]) {
      for (const days of [[], [1], [7], [1, 3, 5], [2, 4, 6, 7]]) {
        const when = checkWhen({ kind: "daily", at, days });
        const start = nextRun(when, origin);
        if (!start) throw Error("Invalid test time");
        let target = start;
        for (let i = 0; i < 480; i++) {
          const next = nextRun(when, target);
          if (!next) throw Error("No next time");
          if (i % 11 === 0 || i < 20 || i === 479) {
            const result = { first: +start, scheduled: +target, count: i + 1, next: +next };
            expect(dueOccurrences(when, +start, +target)).toEqual(result);
            expect(dueOccurrences(when, +start, +next - 1)).toEqual(result);
          }
          target = next;
        }
      }
    }
  });
  it("does not consume future or one-off triggers, or drift across long fractional intervals", () => {
    const when = checkWhen({ kind: "every", hours: 1.25 });
    const first = +new Date(2026, 3, 4, 14, 15);
    const step = 75 * 60000;
    expect(dueOccurrences(when, first, first - 1)).toBeUndefined();
    expect(
      dueOccurrences({ kind: "once", at: "2026-04-04 14:15" }, first, first + step),
    ).toBeUndefined();
    expect(dueOccurrences(when, first, first + 1200 * step - 1)).toEqual({
      first,
      scheduled: first + 1199 * step,
      count: 1200,
      next: first + 1200 * step,
    });
  });
});
