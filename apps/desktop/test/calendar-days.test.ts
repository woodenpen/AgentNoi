import type { TreeView } from "@agentherd/host/api";
import { expect, it } from "vitest";
import {
  agenda,
  compactAgenda,
  day,
  defaultStart,
  type EventRow,
  stamp,
} from "../src/renderer/src/components/calendarDays.ts";

const now = new Date(2026, 9, 5, 8).getTime();
const hour = 3600000;
const view = (events: Partial<EventRow>[], rules: TreeView["rules"] = []) =>
  ({
    calendar: { events, history: [], ready: true, future: { plans: [], spent: 0, limit: 12 } },
    now,
    rules,
  }) as TreeView;
it("moves a delegated review without duplicating it and removes it while waiting for a reply", () => {
  const calendar = view([]);
  const future = calendar.calendar?.future;
  if (!future) throw Error("missing calendar");
  const plan = { id: "review", nextAt: now + hour } as (typeof future.plans)[number];
  future.plans.push(plan);
  expect(agenda(calendar, now)).toEqual([{ future: plan, at: plan.nextAt }]);
  plan.nextAt = now + 25 * hour;
  expect(agenda(calendar, now)).toEqual([]);
  expect(agenda(calendar, day(now, 1))).toHaveLength(1);
  plan.nextAt = undefined;
  expect(agenda(calendar, day(now, 1))).toHaveLength(0);
});
it("keeps the same day counts without expanding dense reminders", () => {
  const rules = Array.from({ length: 12 }, (_, i) => ({
    id: String(i),
    kind: "remind",
    due: day(now) + i * 1000,
    repeat: 60000,
    note: "",
  })) as TreeView["rules"];
  const calendar = view([{ when: { kind: "every", hours: 2 }, next: now - 7 * hour }], rules);
  for (let i = 0; i < 7; i++) {
    const at = day(now, i);
    const slots = compactAgenda(calendar, at);
    expect(slots).toHaveLength(13);
    const expanded = agenda(calendar, at);
    expect(slots.reduce((n, s) => n + (s.reps ?? 1), 0)).toBe(expanded.length);
    for (const row of slots) {
      const actual = expanded.filter((s) =>
        "rule" in row ? "rule" in s && s.rule === row.rule : "event" in s,
      );
      expect(row.at).toBe(actual[0]?.at);
      expect(row.reps).toBe(actual.length);
    }
  }
});
it("shows a single overdue trigger when an interval aligns with the current minute", () => {
  const event = { when: { kind: "every" as const, hours: 1 }, next: now - 2 * hour };
  const calendar = view([event]);
  expect(agenda(calendar, now).filter((row) => row.at <= now)).toHaveLength(1);
  expect(compactAgenda(calendar, now)[0]?.reps).toBe(16);
});
it("counts a daily backlog once, keeping today's later time and local start hour", () => {
  const event = { when: { kind: "daily" as const, at: "12:00" }, next: day(now, -1) + 12 * hour };
  expect(compactAgenda(view([event]), now)).toMatchObject([{ at: event.next, reps: 2 }]);
  const last = day(now) + 6 * hour;
  expect(
    compactAgenda(
      view([
        {
          ...event,
          when: { kind: "daily", at: "06:00" },
          decision: { batch: { scheduled: last } } as EventRow["decision"],
        },
      ]),
      now,
    ),
  ).toMatchObject([{ at: last }]);
  const sunday = +new Date(2026, 2, 8, 18);
  expect(new Date(defaultStart(day(sunday, -1), sunday)).getHours()).toBe(9);
});
it("projects selected weekdays from the real next occurrence, with local dates", () => {
  const calendar = view([{ when: { kind: "daily", at: "09:00", days: [1, 5] }, next: now + hour }]);
  expect(agenda(calendar, now).map((s) => stamp(s.at))).toEqual(["2026-10-05T09:00"]);
  expect(agenda(calendar, day(now, 1))).toHaveLength(0);
  expect(agenda(calendar, day(now, 4)).map((s) => stamp(s.at))).toEqual(["2026-10-09T09:00"]);
  expect(stamp(defaultStart(now, day(now, 2)))).toBe("2026-10-07T09:00");
});
it("includes an overdue timer today, never backfills past days or invents dates for a follow-up", () => {
  const calendar = view(
    [{ when: { kind: "once", at: "2026-10-04 07:00" }, next: now - 25 * hour }],
    [
      {
        kind: "after",
        team: "a",
        note: "Review",
        id: "1",
        trace: [],
        reason: "Waiting",
        intent: "waiting",
        effect: "wait",
        goal: "A",
      },
    ],
  );
  expect(agenda(calendar, now).map((s) => s.at)).toEqual([now - 25 * hour]);
  expect(agenda(calendar, day(now, -1))).toHaveLength(0);
  expect(agenda(calendar, day(now, 1))).toHaveLength(0);
});
it("projects elapsed intervals across a week and suspends repeats when paused", () => {
  const event = { when: { kind: "every" as const, hours: 6 }, next: now + hour };
  expect(agenda(view([event]), day(now, 2))).toHaveLength(4);
  expect(agenda(view([{ ...event, paused: true }]), day(now, 2))).toHaveLength(0);
});
