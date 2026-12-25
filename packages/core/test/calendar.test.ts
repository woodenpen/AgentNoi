import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FakeChannel } from "@agentherd/channel-fake";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type CalendarEntry, localTime } from "../src/calendar.ts";
import { FakeClock } from "../src/clock.ts";
import { Herd } from "../src/herd.ts";
import type { Schedule } from "../src/schedules.ts";
import { Store } from "../src/store.ts";
import { createWorkPlan } from "../src/work-plan.ts";

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const clean of cleanups.splice(0)) await clean();
});

async function setup(withModel = true) {
  const home = mkdtempSync(join(tmpdir(), "noi-calendar-"));
  const store = Store.open(":memory:");
  const channel = new FakeChannel("owner");
  const clock = new FakeClock(new Date(2026, 9, 5, 8, 0).toISOString());
  const scheduled: Schedule[] = [];
  const complete = vi.fn(async (_system: string, _prompt: string) =>
    JSON.stringify([
      { title: "List", note: "List options", mode: "work" },
      { title: "Check", note: "Check prices" },
    ]),
  );
  const herd = new Herd({
    home,
    userHome: home,
    clock,
    store,
    channel,
    mode: "assist",
    profiles: [],
    binding: { channelId: "fake", ownerId: "owner", data: {} },
    mailbox: { check: async () => ({ letters: [] }) },
    ...(withModel
      ? {
          herder: () => ({
            ownerMessage() {},
            ownerAnswer() {},
            event() {},
            scheduled: (s: Schedule) => {
              scheduled.push(s);
            },
            stop: async () => {},
          }),
          teamModel: () => ({ ref: "local", complete }),
        }
      : {}),
  });
  await herd.start();
  cleanups.push(async () => {
    await herd.stop();
    store.close();
    rmSync(home, { recursive: true, force: true });
  });
  const box = herd.mailbox;
  if (!box) throw Error("Missing mailbox");
  const read = () => box.calendar();
  const at = (min: number) => localTime(new Date(2026, 9, 5, 8, min));
  const once = (min: number): CalendarEntry => ({
    mode: "remind",
    title: "Review",
    note: "Review the draft",
    when: { kind: "once", at: at(min) },
  });
  const add = (...items: CalendarEntry[]) =>
    herd.treeView({ op: "calendar", change: { op: "save", items } });
  const advance = async (min: number) => {
    await clock.advance(min * 60_000);
    await box.tick();
    await clock.advance(1);
  };
  return { at, herd, channel, box, store, add, once, read, scheduled, advance, clock, complete };
}

describe("E2E-NOI-CALENDAR", () => {
  it("proposes steps without leaking existing events, saving or granting model authority", async () => {
    const { box, at, herd, add, complete } = await setup();
    add({
      ...{ mode: "work" as const, title: "private", note: "Existing duty" },
      when: { kind: "daily", at: "09:00", days: [1] },
    });
    herd.treeView({ op: "quiet", range: "08:00-09:00" });
    const request = { goal: "Pick a venue", start: at(15), end: at(90), model: "local" };
    const draft = await herd.calendarPlan(request);
    expect(complete.mock.calls[0]?.[1]).toBe("Pick a venue");
    expect(box.list()).toHaveLength(1);
    expect(draft.map((i) => [i.mode, i.when])).toEqual([
      ["remind", { kind: "once", at: at(70) }],
      ["remind", { kind: "once", at: at(80) }],
    ]);
    expect(draft[0]?.until).toBe(at(80));
    expect(draft[1]?.until).toBe(at(90));
    await expect(herd.calendarPlan({ ...request, model: "different" })).rejects.toThrow();
    complete.mockResolvedValueOnce("no");
    await expect(herd.calendarPlan(request)).rejects.toThrow();
    expect(box.list()).toHaveLength(1);
  });
  it("fits manual steps around attention rules and refuses unplaceable windows", async () => {
    const { herd, at, complete, add, read } = await setup();
    herd.treeView({ op: "remind", wait: "10m", note: "Check mail" });
    const request = { goal: "Get numbers\nCompare costs", start: at(10), end: at(40) };
    await expect(herd.calendarPlan({ ...request, end: at(35) })).rejects.toThrow();
    const draft = await herd.calendarPlan(request);
    expect(draft[0]?.when).toMatchObject({ at: at(20) });
    expect(complete).not.toHaveBeenCalled();
    add(...draft);
    expect(read().events).toHaveLength(2);
  });
  it("delivers a reminder once without a model and retires a stale work order", async () => {
    const { add, once, at, read, advance, channel, scheduled } = await setup(false);
    add(once(1), { ...once(2), mode: "work", until: at(3) });
    await advance(2);
    expect(read().events[0]?.decision.intent).toBe("noModel");
    await advance(3);
    expect(read().history.map((h) => h.outcome)).toEqual(["skipped", "reminded"]);
    expect(read().events).toHaveLength(0);
    expect(scheduled).toHaveLength(0);
    expect(
      channel.ofKind("text").filter((m) => m.view.text.includes("Review the draft")),
    ).toHaveLength(1);
  });
  it("shares mailbox timers and rechecks quiet hours before dispatching just once", async () => {
    const { herd, box, scheduled, read, advance, at } = await setup();
    const timer = box.add({
      kind: "timer",
      name: "Check",
      note: "Check totals",
      config: { when: { kind: "once", at: at(1) } },
    });
    herd.treeView({ op: "quiet", range: "08:00-08:05" });
    await advance(2);
    expect(read().events[0]).toMatchObject({
      id: timer.id,
      decision: {
        intent: "quiet",
        trace: expect.arrayContaining([{ name: "处于免打扰时段", pass: true }]),
      },
    });
    await expect(box.runNow(timer.id)).rejects.toThrow();
    expect(scheduled).toHaveLength(0);
    await advance(5);
    expect(scheduled.map((s) => s.prompt)).toEqual(["Check totals"]);
    expect(read().history[0]?.outcome).toBe("dispatched");
    expect(box.list()).toHaveLength(0);
  });
  it("checks actual delivery again after a pause and while waiting for a prerequisite", async () => {
    const { store, clock, add, once, advance, scheduled, herd, read } = await setup();
    const run = createWorkPlan(store, {
      goal: "Publish checklist",
      steps: [
        { key: "draft", mode: "text", task: "List changes", deliverable: "Notes", needs: [] },
      ],
    });
    add(
      { ...once(1), mode: "work", guard: { team: run.id, when: "delivered" } },
      { ...once(1), guard: { team: run.id, when: "unfinished" } },
    );
    herd.treeView({ op: "pause" });
    await advance(2);
    expect(read().history).toHaveLength(0);
    const now = clock.now().getTime();
    run.settings = { width: 1 };
    for (const step of run.steps) step.state = "done";
    expect(store.workTeams.claim(run.id, "test", now, 1000)).toBe(true);
    store.workTeams.save(run, "test", now, 1000);
    store.workTeams.release(run.id, "test");
    herd.treeView({ op: "resume" });
    await advance(2);
    expect(scheduled).toHaveLength(1);
    expect(
      read()
        .history.map((h) => h.outcome)
        .sort(),
    ).toEqual(["dispatched", "skipped"]);
  });
  it("rejects stale editors, preserves reminder mode, resumes one-shots and validates whole batches", async () => {
    const { box, once, add, advance, read, scheduled } = await setup();
    expect(() => add(once(1), once(-1))).toThrow();
    expect(read().events).toHaveLength(0);
    add(once(1));
    const old = read().events[0];
    if (!old) throw Error("missing");
    box.set(old.id, { config: { when: old.when }, name: "Changed", paused: true });
    expect(() => box.changeCalendar({ op: "remove", id: old.id, version: old.version })).toThrow();
    await advance(2);
    expect(read().history).toHaveLength(0);
    box.set(old.id, { paused: false });
    await advance(1);
    expect(scheduled).toHaveLength(0);
    expect(read().history[0]).toMatchObject({ title: "Changed", outcome: "reminded" });
  });
  it("records ordinary rules and links pending stages to dispatched occurrences", async () => {
    const { herd, channel, once, read, advance, add } = await setup();
    herd.treeView({ op: "remind", wait: "10s", note: "Stand up" });
    add(once(1), { ...once(5), title: "Next stage", note: "A private instruction" });
    await channel.say("/team tree why");
    const reply = channel.ofKind("text").at(-1)?.view.text;
    expect(reply).toContain("Next stage");
    expect(reply).not.toContain("A private instruction");
    await advance(2);
    const { events, history } = read();
    expect(history.map((h) => h.title)).toEqual(["Review", "Stand up"]);
    expect(history[0]?.plan?.id).toBeTruthy();
    expect(events[0]?.plan).toEqual({ id: history[0]?.plan?.id, step: 2 });
    expect(history[0]?.at).toBeGreaterThanOrEqual(history[0]?.scheduled ?? 0);
  });
  it("rolls back a multi-entry save and a failed reminder enqueue", async () => {
    const { box, store, once, read, add } = await setup();
    const original = store.mailbox.addSource.bind(store.mailbox);
    const insert = vi
      .spyOn(store.mailbox, "addSource")
      .mockImplementationOnce(original)
      .mockImplementationOnce(() => {
        throw Error("write failed");
      });
    expect(() => add(once(1), once(2))).toThrow("write failed");
    insert.mockRestore();
    expect(read().events).toHaveLength(0);
    add(once(1));
    const id = read().events[0]?.id ?? "";
    const fail = vi.spyOn(store, "addOutbox").mockImplementationOnce(() => {
      throw Error("outbox failed");
    });
    await expect(box.runNow(id)).rejects.toThrow("outbox failed");
    fail.mockRestore();
    expect(read().events).toHaveLength(1);
    expect(read().history).toHaveLength(0);
  });
  it("waits for a prerequisite and stops when the action window closes", async () => {
    const { add, store, once, at, advance, read, scheduled } = await setup();
    const run = createWorkPlan(store, {
      goal: "Review a plan",
      steps: [
        { key: "review", mode: "text", task: "Check totals", deliverable: "Notes", needs: [] },
      ],
    });
    add({ ...once(1), mode: "work", until: at(3), guard: { team: run.id, when: "delivered" } });
    await advance(2);
    expect(read().events[0]?.decision.intent).toBe("pending");
    await advance(2);
    expect(read().history.map((h) => h.outcome)).toEqual(["skipped"]);
    expect(scheduled).toHaveLength(0);
  });
  it("rechecks a preview against new commitments and does not partially publish", async () => {
    const { herd, at, read, add, once } = await setup();
    const items = await herd.calendarPlan({ goal: "Draft\nReview", start: at(20), end: at(80) });
    add(once(51));
    expect(() =>
      herd.treeView({ op: "calendar", change: { op: "save", items, fromPlan: true } }),
    ).toThrow(/冲突/);
    expect(read().events).toHaveLength(1);
  });
  it("does not lose another timer when an enqueue fails, and retries the rolled-back one", async () => {
    const { store, add, once, read, advance } = await setup(false);
    add(once(1), { ...once(1), title: "Independent" });
    const fail = vi.spyOn(store, "addOutbox").mockImplementationOnce(() => {
      throw Error("try again");
    });
    await advance(3);
    fail.mockRestore();
    expect(
      read()
        .history.map((h) => h.title)
        .sort(),
    ).toEqual(["Independent", "Review"]);
    expect(read().events).toHaveLength(0);
  });
});
