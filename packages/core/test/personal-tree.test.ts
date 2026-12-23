import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FakeChannel } from "@agentherd/channel-fake";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isQuiet } from "../src/attention-policy.ts";
import { behaviors } from "../src/behavior-tree.ts";
import { FakeClock } from "../src/clock.ts";
import { Herd } from "../src/herd.ts";
import { Store } from "../src/store.ts";
import { createWorkPlan, type WorkRun } from "../src/work-plan.ts";

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

async function setup() {
  const home = mkdtempSync(join(tmpdir(), "noi-tree-"));
  const channel = new FakeChannel("owner");
  const clock = new FakeClock(new Date(2026, 0, 2, 23, 59, 30).toISOString());
  let store: Store, herd: Herd;
  async function open() {
    store = Store.open(join(home, "tree.db"));
    herd = new Herd({
      home,
      userHome: home,
      channel,
      clock,
      store,
      profiles: [],
      mode: "assist",
      locale: "en",
      binding: { channelId: "fake", ownerId: "owner", data: {} },
      teamModel: () => {
        throw new Error("No model should be requested");
      },
    });
    await herd.start();
  }
  async function close() {
    await herd.stop();
    store.close();
  }
  await open();
  cleanups.push(async () => {
    await close();
    rmSync(home, { recursive: true, force: true });
  });
  const last = () => channel.ofKind("text").at(-1)?.view.text ?? "";
  const alerts = () =>
    channel
      .ofKind("text")
      .map((m) => m.view.text)
      .filter((t) => t.startsWith("Reminder · "));
  const say = async (text: string, from = "owner") => {
    await channel.say(`/team tree ${text}`, from);
    return last();
  };
  const restart = async (off = 0) => {
    await close();
    await clock.advance(off);
    await open();
  };
  const team = () =>
    createWorkPlan(store, {
      goal: "Publish the checklist",
      steps: [
        { key: "draft", mode: "text", task: "List the changes", deliverable: "Notes", needs: [] },
      ],
    });
  function update(run: WorkRun, state: "done" | "blocked") {
    const now = clock.now().getTime();
    run.settings = { width: 1 };
    for (const step of run.steps) step.state = state;
    expect(store.workTeams.claim(run.id, "test", now, 1000)).toBe(true);
    store.workTeams.save(run, "test", now, 1000);
    store.workTeams.release(run.id, "test");
  }
  return {
    say,
    channel,
    alerts,
    restart,
    clock,
    team,
    update,
    db: () => store,
    tree: () => herd.treeView.bind(herd),
  };
}

describe("E2E-NOI-TREE", () => {
  it("shares real timer state between the tree page and the owner command without posting on reads", async () => {
    const { say, clock, tree, alerts, restart } = await setup();
    const view = tree();
    expect(view().examples.blocked.effect).toBe("notify");
    expect(view().examples.delivered.effect).toBe("retire");
    expect(view().examples.quiet.effect).toBe("defer");
    expect(view().examples.running.effect).toBe("wait");
    expect(view().rules).toEqual([]);
    const first = view({ op: "remind", wait: "5s", note: "Review notes" }).rules[0];
    if (!first) throw new Error("Expected the page to create a rule");
    expect(first.effect).toBe("wait");
    expect(await say("list")).toContain(first.id);
    await say("pause");
    expect(view().rules[0]?.intent).toBe("paused");
    await restart(8000);
    expect(() => view()).toThrow();
    const refreshed = tree();
    expect(refreshed().paused).toBe(true);
    expect(alerts()).toEqual([]);
    expect(refreshed({ op: "resume" }).rules[0]?.effect).toBe("notify");
    await clock.advance(300);
    expect(alerts()).toEqual(["Reminder · Review notes"]);
    expect(refreshed().rules).toHaveLength(0);
  });
  it("uses current team status and the same quiet-hour and duplicate checks in the tree page", async () => {
    const { tree, team, update, say, clock, alerts } = await setup();
    const view = tree(),
      run = team();
    expect(view().teams[0]?.id).toBe(run.id);
    const watch = { op: "watch" as const, team: run.id, wait: "10m" };
    expect(view(watch).rules[0]?.intent).toBe("watching");
    expect(() => view(watch)).toThrow();
    expect(() => view({ ...watch, wait: "5s invalid" })).toThrow();
    expect(() => view({ op: "every", wait: "1s", note: "Test" })).toThrow();
    expect(view({ op: "quiet", range: "23:00-07:00" }).muted).toBe(true);
    update(run, "blocked");
    expect(view().rules[0]?.intent).toBe("quiet");
    await say("quiet off");
    expect(view().rules[0]?.intent).toBe("blocked");
    view({ op: "after", team: run.id, note: "Check result" });
    update(run, "done");
    expect(view().rules.map((r) => r.effect)).toEqual(["retire", "notify"]);
    expect(view().teams).toEqual([]);
    expect(alerts()).toEqual([]);
    await clock.advance(6000);
    expect(alerts()).toHaveLength(1);
    expect(alerts()[0]).toContain("Check result");
    const pending = view({ op: "every", wait: "10m", note: "Stretch" }).rules[0];
    if (!pending) throw new Error("Expected a pending repeat");
    expect(view({ op: "remove", id: pending.id }).rules).toHaveLength(0);
  });
  it("revisits high-priority conditions, stops on running and falls through on failure", () => {
    const { action, condition, sequence, selector } = behaviors<number, string>();
    const last = vi.fn(action("send"));
    const root = selector(
      sequence(
        condition((n) => n === 1),
        action("hold", "running"),
      ),
      last,
    );
    expect(root(1)).toEqual({ status: "running", intent: "hold" });
    expect(last).not.toHaveBeenCalled();
    expect(root(2).intent).toBe("send");
    expect(root(1).intent).toBe("hold");
    expect(last).toHaveBeenCalledTimes(1);
  });
  it("ignores a visitor and delivers once across a restart without a model", async () => {
    const { say, clock, restart, alerts } = await setup();
    await say("remind 5s outsider", "visitor");
    expect(await say("remind 10s Check the list")).toContain("Check the list");
    expect(await say("why")).toContain("Waiting for the reminder time");
    await clock.advance(6000);
    await restart(3000);
    await clock.advance(999);
    expect(alerts()).toEqual([]);
    await clock.advance(1);
    await restart(15000);
    await clock.advance(1000);
    expect(alerts()).toEqual(["Reminder · Check the list"]);
    expect(await say("list")).toContain("No rules");
  });
  it("holds across midnight, then rechecks real delivery before sending", async () => {
    const { say, team, update, clock, alerts } = await setup();
    const r = team();
    await say("quiet 23:30-00:00");
    await say(`watch ${r.id} 10s`);
    await say(`after ${r.id} Read the notes`);
    update(r, "blocked");
    await clock.advance(15000);
    expect(await say("why")).toContain("Quiet hours");
    expect(alerts()).toHaveLength(0);
    update(r, "done");
    await clock.advance(15000);
    expect(alerts()).toHaveLength(1);
    expect(alerts()[0]).toContain("Read the notes");
    expect(alerts()[0]).not.toContain("overdue");
    expect(await say("list")).toContain("No rules");
    expect(isQuiet("09:00-11:00", new Date(2026, 0, 2, 9, 0))).toBe(true);
    expect(isQuiet("09:00-11:00", new Date(2026, 0, 2, 11, 0))).toBe(false);
  });
  it("alerts on a block before the deadline, coalesces simultaneous notices and retires missing work", async () => {
    const { say, team, update, db, clock, alerts } = await setup();
    const a = team(),
      b = team(),
      c = team();
    await say(`watch ${a.id} 20m`);
    await say(`watch ${b.id} 5s`);
    await say(`after ${c.id} Removed task`);
    db().workTeams.forget(c.id, clock.now().getTime());
    update(a, "blocked");
    expect(await say("why")).toContain("Team blocked");
    expect(alerts()).toHaveLength(0);
    await clock.advance(30000);
    expect(alerts()).toHaveLength(1);
    expect(alerts()[0]).toContain(`/team show ${a.id} draft`);
    expect(alerts()[0]).toContain("Delivery overdue");
    expect(alerts()[0]).not.toContain(c.id);
    expect(await say("list")).toContain("No rules");
  });
  it("coalesces missed repeats, preserves their phase and allows removal", async () => {
    const { say, restart, clock, alerts } = await setup();
    const list = await say("every 1m Stretch");
    const id = list.split("\n")[1]?.split(" ")[0];
    await say("pause");
    await restart(198000);
    await clock.advance(2000);
    expect(alerts()).toHaveLength(0);
    expect(await say("why")).toContain("Paused");
    await say("resume");
    await clock.advance(39999);
    expect(alerts()).toHaveLength(1);
    await clock.advance(1);
    expect(alerts()).toHaveLength(2);
    await say(`remove ${id}`);
    await clock.advance(60000);
    expect(alerts()).toHaveLength(2);
  });
  it("recovers a queued reminder after transport failure without scheduling it twice", async () => {
    const { say, clock, channel, alerts, restart, db } = await setup();
    await say("remind 5s Confirm");
    vi.spyOn(channel, "send").mockRejectedValueOnce(new Error("offline"));
    await clock.advance(5000);
    expect(db().outbox()).toHaveLength(1);
    await restart();
    await clock.advance(10000);
    expect(db().outbox()).toHaveLength(0);
    expect(alerts()).toEqual(["Reminder · Confirm"]);
  });
  it("rolls back a failed enqueue and rejects a stale state transition", async () => {
    const { db, clock } = await setup();
    const store = db(),
      now = clock.now();
    store.setState("test", 1);
    vi.spyOn(store, "addOutbox").mockImplementationOnce(() => {
      throw new Error("disk full");
    });
    expect(() => store.advanceWithNotice("test", 1, 2, "check", now)).toThrow("disk full");
    expect(store.getState("test")).toBe(1);
    expect(store.advanceWithNotice("test", 1, 2, "check", now)).toBe(true);
    expect(store.advanceWithNotice("test", 1, 2, "check", now)).toBe(false);
    expect(store.outbox()).toHaveLength(1);
  });
  it("rejects ambiguous durations, invalid local time, empty notes and missing teams", async () => {
    const { say } = await setup();
    for (const s of [
      "remind 0s test",
      "every 59s test",
      "remind 366d test",
      "remind 10x test",
      "remind 20s",
      "watch unknown 5m",
      "quiet 25:00-06:00",
      "quiet 11:00-11:00",
      "remove missing",
    ]) {
      await say(s);
      expect(await say("list")).toBe("Active\nNo rules.");
    }
  });
});
