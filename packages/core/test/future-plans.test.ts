import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FakeChannel } from "@agentherd/channel-fake";
import { afterEach, describe, expect, it, vi } from "vitest";
import { localTime } from "../src/calendar.ts";
import { FakeClock } from "../src/clock.ts";
import type { FutureChange } from "../src/future-policy.ts";
import { Herd } from "../src/herd.ts";
import { Store } from "../src/store.ts";
import { createWorkPlan } from "../src/work-plan.ts";

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const clean of cleanups.splice(0).reverse()) await clean();
});
const reply = (action: string, text = "ready", minutes = 20) =>
  JSON.stringify({ action, reason: "evidence", next: "Verify the draft", text, minutes });
async function setup() {
  const home = mkdtempSync(join(tmpdir(), "noi-future-"));
  const db = join(home, "test.db");
  const channel = new FakeChannel("owner");
  const clock = new FakeClock(new Date(2026, 9, 5, 8, 0).toISOString());
  const complete = vi.fn(async (_rules: string, _body: string, _signal: AbortSignal) =>
    reply("finish"),
  );
  const at = (min: number) => localTime(new Date(2026, 9, 5, 8, min));
  let available = true;
  async function start() {
    const store = Store.open(db);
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
      teamModel: () => (available ? { ref: "synthetic", complete } : undefined),
    });
    await herd.start();
    if (!herd.mailbox) throw Error("no mailbox");
    return { herd, store, box: herd.mailbox };
  }
  let s = await start();
  const stop = async () => {
    await s.herd.stop();
    s.store.close();
  };
  cleanups.push(async () => {
    await stop();
    rmSync(home, { recursive: true, force: true });
  });
  const change = (change: FutureChange) =>
    s.herd.treeView({ op: "calendar", change: { op: "future", change } });
  const view = () => s.box.calendar().future;
  const first = () => {
    const p = view().plans[0];
    if (!p) throw Error("no plan");
    return p;
  };
  const target = () => ({ id: first().id, version: first().version });
  const create = (args: Partial<Extract<FutureChange, { op: "create" }>> = {}) =>
    change({ op: "create", goal: "Prepare a short agenda", until: at(240), ...args });
  const tick = async () => {
    await s.box.future.tick();
    await clock.advance(1);
  };
  const advance = async (min: number) => {
    await clock.advance(min * 60000);
    await tick();
  };
  const team = (withSibling = false) => {
    const run = createWorkPlan(s.store, {
      goal: "Prepare release",
      steps: [
        { key: "draft", mode: "text", task: "Review", deliverable: "Findings", needs: [] },
        ...(withSibling
          ? [
              {
                key: "extra",
                mode: "text" as const,
                task: "Separate branch",
                deliverable: "Other",
                needs: [],
              },
            ]
          : []),
      ],
    });
    const deliver = (
      key?: string,
      output = "checked 42 items",
      state: "pending" | "done" | "blocked" = "done",
    ) => {
      const now = +clock.now();
      run.settings = { width: 1 };
      for (const step of run.steps) {
        if (key && step.key !== key) continue;
        step.state = state;
        step.attempts++;
        if (state === "done") step.output = output;
        else delete step.output;
      }
      expect(s.store.workTeams.claim(run.id, "test", now, 1000)).toBe(true);
      s.store.workTeams.save(run, "test", now, 1000);
      s.store.workTeams.release(run.id, "test");
    };
    return { id: run.id, deliver };
  };
  return {
    get herd() {
      return s.herd;
    },
    get box() {
      return s.box;
    },
    channel,
    clock,
    available: (on: boolean) => {
      available = on;
    },
    complete,
    at,
    view,
    first,
    target,
    change,
    create,
    tick,
    advance,
    team,
    restart: async () => {
      await stop();
      s = await start();
    },
  };
}
describe("E2E-NOI-FUTURE", () => {
  it("previews and repairs a pin after checking the latest calendar without training a preference", async () => {
    const t = await setup();
    const date = (n: number) => +new Date(t.at(n).replace(" ", "T"));
    const check = (id?: string) =>
      t.herd.treeView({
        op: "reviewPreview",
        at: t.at(15),
        until: t.at(150),
        ...(id ? { id } : {}),
      }).reviewPreview;
    expect(check()).toEqual({ advice: undefined });
    t.herd.treeView({ op: "quiet", range: "23:00-08:21" });
    t.herd.treeView({ op: "remind", wait: "25m", note: "Private fixture" });
    expect(check()?.advice).toEqual({ issue: "quiet", alternative: date(35) });
    expect(t.view().plans).toHaveLength(0);
    t.create({ at: t.at(15) });
    const before = t.first();
    expect(before.advice).toEqual(check(before.id)?.advice);
    expect(before.nextAt).toBe(date(15));
    const repair = { op: "repair" as const, ...t.target(), alternative: date(35) };
    expect(() => t.box.future.change(repair)).toThrow(/桌面/);
    expect(() => t.change({ ...repair, alternative: date(36) })).toThrow(/已变化/);
    t.herd.treeView({ op: "remind", wait: "36m", note: "Another private fixture" });
    expect(() => t.change(repair)).toThrow(/已变化/);
    expect(() =>
      t.change({ op: "revise", ...t.target(), at: t.at(35), requireFree: true }),
    ).toThrow(/已变化/);
    expect(t.first()).toMatchObject({
      version: before.version,
      nextAt: date(15),
      advice: { alternative: date(46) },
    });
    t.change({ ...repair, alternative: date(46) });
    expect(t.first()).toMatchObject({ pinned: true, nextAt: date(46), used: 0 });
    expect(check(t.first().id)?.advice?.alternative).toBe(date(46));
    expect(check()?.advice?.alternative).toBe(date(56));
    expect(t.first().advice).toBeUndefined();
    expect(JSON.stringify(t.first())).not.toContain("private fixture");
    expect(t.complete).not.toHaveBeenCalled();
    await t.restart();
    await t.advance(45);
    expect(t.complete).not.toHaveBeenCalled();
    await t.advance(2);
    expect(t.complete).toHaveBeenCalledOnce();
    expect(t.complete.mock.calls[0]?.[1]).not.toContain("Private fixture");
  });
  it("leaves collision warnings advisory, skips paused pins and filters a changed delivery only on its own gate", async () => {
    const t = await setup();
    const team = t.team();
    t.create({ goal: "Pinned appointment", at: t.at(30) });
    const id = t.first().id;
    expect(
      t.herd.treeView({ op: "reviewPreview", at: t.at(30), until: t.at(100), id }).reviewPreview
        ?.advice,
    ).toBeUndefined();
    expect(() => t.create({ goal: "Guarded", at: t.at(34), requireFree: true })).toThrow(/已变化/);
    t.create({
      goal: "Require a report",
      team: team.id,
      trigger: "delivery",
      at: t.at(34),
      until: t.at(44),
    });
    expect(t.first().advice).toEqual({ issue: "busy" });
    expect(t.view().plans[1]?.advice?.issue).toBe("busy");
    t.change({ op: "pause", ...t.target() });
    expect(t.view().plans.every((p) => !p.advice)).toBe(true);
    t.change({ op: "resume", ...t.target() });
    t.change({ op: "extend", ...t.target(), until: t.at(90) });
    const alternative = t.first().advice?.alternative;
    if (!alternative) throw Error("no alternative");
    expect(localTime(new Date(alternative))).toBe(t.at(40));
    t.change({ op: "repair", ...t.target(), alternative });
    await t.advance(45);
    expect(t.complete).toHaveBeenCalledOnce();
    expect(t.first().decision.intent).toBe("delivery");
    team.deliver();
    await t.tick();
    expect(t.complete).toHaveBeenCalledTimes(2);
  });
  it("recovers a first review that had no room by extending its deadline without spending again", async () => {
    const t = await setup();
    t.complete.mockResolvedValueOnce(reply("advance", "Retained draft", 25));
    t.create({ until: t.at(26), limit: 2 });
    await t.tick();
    expect(t.first()).toMatchObject({
      phase: "active",
      draft: "Retained draft",
      decision: { intent: "noSlot" },
      advice: { issue: "noSlot" },
    });
    expect(t.first().questionId).toBeUndefined();
    expect(t.box.future.openInputs()).toHaveLength(0);
    const before = t.target();
    await t.restart();
    expect(() => t.change({ op: "extend", ...before, until: t.at(15) })).toThrow(/更晚/);
    expect(() => t.change({ op: "extend", ...before, until: t.at(32 * 1440) })).toThrow(/31/);
    expect(() => t.box.future.change({ op: "extend", ...before, until: t.at(70) })).toThrow(/桌面/);
    t.change({ op: "extend", ...before, until: t.at(70) });
    expect(() => t.change({ op: "extend", ...before, until: t.at(80) })).toThrow(/已变化/);
    expect(t.first().advice).toBeUndefined();
    expect(t.first()).toMatchObject({ limit: 2, used: 1, draft: "Retained draft" });
    await t.advance(24);
    expect(t.complete).toHaveBeenCalledOnce();
    await t.advance(2);
    expect(t.first().phase).toBe("finished");
    expect(t.complete).toHaveBeenCalledTimes(2);
  });
  it("rechecks quiet hours at the deadline and refuses expired pins and excessive preview ranges", async () => {
    const t = await setup();
    const preview = (at: number, until: number) =>
      t.herd.treeView({ op: "reviewPreview", at: t.at(at), until: t.at(until) }).reviewPreview
        ?.advice;
    expect(() => preview(0, 5)).toThrow();
    expect(() => preview(10, 32 * 1440)).toThrow();
    expect(preview(10, 19)).toEqual({ issue: "tight" });
    expect(preview(10, 20)).toBeUndefined();
    t.herd.treeView({ op: "quiet", range: "08:04-09:00" });
    t.create({ at: t.at(5), until: t.at(25) });
    await t.advance(6);
    expect(t.first().advice).toEqual({ issue: "quiet" });
    await t.advance(20);
    expect(t.first().advice).toBeUndefined();
    expect(() => t.change({ op: "extend", ...t.target(), until: t.at(75) })).toThrow();
    expect(t.complete).not.toHaveBeenCalled();
  });
  it("takes one next step, avoids a private appointment and recovers its working draft after restart", async () => {
    const t = await setup();
    t.herd.treeView({
      op: "calendar",
      change: {
        op: "save",
        items: [
          {
            mode: "remind",
            title: "Private title",
            note: "private note",
            when: { kind: "once", at: t.at(20) },
          },
        ],
      },
    });
    t.complete.mockResolvedValueOnce(reply("advance", "agenda v1"));
    t.create();
    await t.tick();
    expect(t.first()).toMatchObject({ phase: "active", used: 1, draft: "agenda v1" });
    expect(localTime(new Date(t.first().nextAt ?? 0))).toBe(t.at(30));
    expect(t.complete.mock.calls[0]?.[1]).not.toContain("private");
    expect(t.box.list()).toHaveLength(1);
    await t.restart();
    await t.advance(29);
    expect(t.complete).toHaveBeenCalledOnce();
    await t.advance(2);
    expect(t.complete.mock.calls.at(-1)?.[1]).toContain("agenda v1");
    expect(t.first().phase).toBe("finished");
    expect(t.first().nextAt).toBeUndefined();
    await t.advance(30);
    expect(t.complete).toHaveBeenCalledTimes(2);
    expect(t.channel.ofKind("text").filter((i) => i.view.text.includes("ready"))).toHaveLength(1);
  });
  it("moves only flexible reviews on new conflicts and restores the preferred slot when freed", async () => {
    const t = await setup();
    t.complete.mockResolvedValueOnce(reply("advance", "draft"));
    t.create();
    await t.tick();
    const flex = t.first().id;
    const at = (id: string) =>
      localTime(new Date(t.view().plans.find((p) => p.id === id)?.nextAt ?? 0));
    expect(at(flex)).toBe(t.at(20));
    const timer = t.herd.treeView({
      op: "calendar",
      change: {
        op: "save",
        items: [
          {
            mode: "remind",
            title: "Private title",
            note: "private note",
            when: { kind: "once", at: t.at(20) },
          },
        ],
      },
    }).calendar?.events[0];
    if (!timer) throw Error("missing timer");
    expect(at(flex)).toBe(t.at(30));
    t.create({ goal: "Owner appointment", at: t.at(30) });
    const pin = t.first().id;
    expect(at(flex)).toBe(t.at(40));
    expect(at(pin)).toBe(t.at(30));
    t.herd.treeView({ op: "quiet", range: "08:35-08:55" });
    expect(at(flex)).toBe(t.at(55));
    t.herd.treeView({ op: "quiet", range: "off" });
    expect(at(flex)).toBe(t.at(40));
    t.box.remove(timer.id);
    expect(at(flex)).toBe(t.at(20));
    expect(at(pin)).toBe(t.at(30));
    expect(t.view().spent).toBe(1);
    await t.advance(21);
    expect(t.complete.mock.calls.at(-1)?.[1]).not.toContain("private note");
    expect(t.complete.mock.calls.at(-1)?.[1]).not.toContain("Private title");
    expect(t.complete.mock.calls.at(-1)?.[1]).not.toContain("Owner appointment");
    expect(t.view().plans.find((p) => p.id === flex)?.phase).toBe("finished");
  });
  it("waits locally for calendar space, preserving the draft through restart and a pause", async () => {
    const t = await setup();
    t.complete.mockResolvedValueOnce(reply("advance", "agenda"));
    t.create({ until: t.at(36) });
    await t.tick();
    t.herd.treeView({ op: "remind", wait: "20m", note: "Appointment" });
    expect(t.first().decision.intent).toBe("noSlot");
    expect(t.first().nextAt).toBeUndefined();
    await t.restart();
    await t.advance(12);
    t.change({ op: "pause", ...t.target() });
    const rule = t.herd.treeView().rules[0];
    if (!rule) throw Error("missing rule");
    t.herd.treeView({ op: "remove", id: rule.id });
    expect(t.first().paused).toBe(true);
    expect(t.first().nextAt).toBeUndefined();
    t.change({ op: "resume", ...t.target() });
    expect(localTime(new Date(t.first().nextAt ?? 0))).toBe(t.at(20));
    expect(t.first().draft).toBe("agenda");
    await t.advance(9);
    expect(t.first().phase).toBe("finished");
    expect(t.view().spent).toBe(2);
  });
  it("learns from distinct desktop moves only, asks before applying, and respects fixed appointments", async () => {
    const t = await setup();
    const changeTiming = (choice: "accept" | "disable" | "enable" | "reset") =>
      t.herd.treeView({
        op: "calendar",
        change: { op: "timing", change: { choice, hour: 9, version: t.view().timing.version } },
      });
    for (let i = 0; i < 3; i++) {
      t.create({ goal: `Pinned ${i}`, at: t.at(45), until: t.at(5800) });
      t.change({ op: "revise", ...t.target(), at: t.at(1440 * (i + 1) + 95) });
    }
    expect(t.view().timing.candidate?.hour).toBe(9);
    const pins = t.view().plans.map((p) => p.nextAt);
    t.create({ goal: "Via chat", at: t.at(130) });
    t.box.future.change({ op: "revise", ...t.target(), at: t.at(125) });
    expect(t.view().timing.moves.length).toBe(3);
    t.complete.mockResolvedValueOnce(reply("advance", "Short version"));
    t.create();
    await t.tick();
    const firstTime = t.first().nextAt;
    expect(localTime(new Date(firstTime ?? 0))).toBe(t.at(20));
    changeTiming("accept");
    expect(t.view().timing).toMatchObject({ hour: 9, moves: [] });
    expect(localTime(new Date(t.first().nextAt ?? 0))).toBe(t.at(60));
    await t.restart();
    expect(t.view().timing.hour).toBe(9);
    expect(
      t
        .view()
        .plans.filter((p) => p.goal.startsWith("Pinned "))
        .map((p) => p.nextAt),
    ).toEqual(pins);
    expect(t.box.future.describe()).not.toMatch(/moves|timing|support/);
    expect(t.complete).toHaveBeenCalledOnce();
    changeTiming("disable");
    expect(t.view().timing.disabled).toBe(true);
    t.create({ goal: "No suggestion", at: t.at(150) });
    t.change({ op: "revise", ...t.target(), at: t.at(160) });
    expect(t.view().timing.moves).toEqual([]);
    changeTiming("reset");
    expect(t.view().timing.hour).toBeUndefined();
    expect(t.view().plans[1]?.nextAt).toBe(firstTime);
    changeTiming("enable");
    expect(t.view().timing.disabled).toBe(false);
    expect(t.complete).toHaveBeenCalledOnce();
  });
  it("uses a team save only for its own delivery even if an unrelated plan is due", async () => {
    const t = await setup(),
      linked = t.team(true);
    t.available(false);
    t.create({ goal: "Unrelated agenda" });
    await t.tick();
    t.create({ goal: "Review this draft", team: linked.id, step: "draft", trigger: "delivery" });
    await t.tick();
    await new Promise<void>((done) => setImmediate(done));
    t.available(true);
    linked.deliver("extra", "Only a sibling");
    await new Promise<void>((done) => setImmediate(done));
    expect(t.complete).not.toHaveBeenCalled();
    linked.deliver("draft", "New delivery");
    await vi.waitFor(() => expect(t.first().phase).toBe("finished"));
    expect(t.complete).toHaveBeenCalledOnce();
    expect(t.complete.mock.calls[0]?.[1]).toContain("New delivery");
    expect(t.view().plans[1]?.used).toBe(0);
    await t.tick();
    expect(t.complete).toHaveBeenCalledTimes(2);
    expect(t.view().plans[1]?.phase).toBe("finished");
  });

  it("coalesces repeated saves and retains every watched team during a slow review", async () => {
    const t = await setup(),
      a = t.team(),
      b = t.team();
    t.create({ team: a.id, trigger: "delivery", goal: "Check A" });
    t.create({ team: b.id, trigger: "delivery", goal: "Check B" });
    let release: ((v: string) => void) | undefined;
    t.complete.mockImplementationOnce(
      () =>
        new Promise<string>((resolve) => {
          release = resolve;
        }),
    );
    t.create({ goal: "Slow other plan" });
    const running = t.box.future.tick();
    await vi.waitFor(() => expect(t.complete).toHaveBeenCalledOnce());
    a.deliver("draft", "First");
    b.deliver("draft", "Obsolete");
    b.deliver("draft", "Latest");
    await new Promise<void>((done) => setImmediate(done));
    expect(t.complete).toHaveBeenCalledOnce();
    release?.(reply("finish", "Ready"));
    await running;
    await vi.waitFor(() => expect(t.view().plans.every((p) => p.phase === "finished")).toBe(true));
    expect(t.complete).toHaveBeenCalledTimes(3);
    const inputs = t.complete.mock.calls.map((c) => c[1]).join("");
    expect(inputs).toContain("First");
    expect(inputs).toContain("Latest");
    expect(inputs).not.toContain("Obsolete");
  });

  it("waits locally for one exact delivery across restarts, then wakes on save without reading a sibling", async () => {
    const t = await setup();
    const r = t.team(true);
    t.create({ team: r.id, trigger: "delivery", step: "draft" });
    expect(t.first()).toMatchObject({ used: 0, decision: { intent: "delivery" } });
    expect(t.first().nextAt).toBeUndefined();
    expect(() => t.change({ op: "now", ...t.target() })).toThrow("还未完成");
    r.deliver("extra", "Unrelated private branch");
    await t.advance(10);
    await t.restart();
    r.deliver("draft", "", "blocked");
    await t.advance(20);
    expect(t.first().decision.intent).toBe("blocked");
    expect(t.complete).not.toHaveBeenCalled();
    r.deliver("draft", "New findings");
    await vi.waitFor(() => expect(t.first().phase).toBe("finished"));
    expect(t.complete).toHaveBeenCalledOnce();
    expect(t.complete.mock.calls[0]?.[1]).toContain("New findings");
    expect(t.complete.mock.calls[0]?.[1]).not.toMatch(/Separate branch|Unrelated private branch/);
    r.deliver("draft", "Another version");
    await t.advance(12);
    expect(t.complete).toHaveBeenCalledOnce();
    expect(t.first().outdated).toBe(true);
  });
  it("preserves pins, quiet hours and full-team delivery as independent prerequisites", async () => {
    const t = await setup(),
      r = t.team(true);
    t.create({ team: r.id, trigger: "delivery", at: t.at(35) });
    r.deliver("extra", "Sibling");
    await t.advance(10);
    expect(t.first().teamStatus).toBe("ready");
    r.deliver("draft", "Complete");
    await t.advance(20);
    t.herd.treeView({ op: "quiet", range: "08:30-08:42" });
    await t.advance(9);
    expect(t.complete).not.toHaveBeenCalled();
    await t.advance(4);
    expect(t.complete).toHaveBeenCalledOnce();
    expect(t.complete.mock.calls[0]?.[1]).toContain("Sibling");
    expect(t.first().phase).toBe("finished");
  });
  it("does not revoke an in-flight step result when only a sibling changes", async () => {
    const t = await setup(),
      r = t.team(true);
    let resolve: ((s: string) => void) | undefined;
    t.complete.mockImplementationOnce(
      () =>
        new Promise<string>((r) => {
          resolve = r;
        }),
    );
    r.deliver("draft", "Only this delivery");
    t.create({ team: r.id, trigger: "delivery", step: "draft" });
    const review = t.box.future.tick();
    r.deliver("extra");
    resolve?.(reply("finish", "Accepted"));
    await review;
    expect(t.first()).toMatchObject({ phase: "finished", draft: "Accepted" });
    expect(t.complete).toHaveBeenCalledOnce();
  });
  it("retires the prior question and scoped answers immediately on invalidation", async () => {
    const t = await setup(),
      r = t.team(true);
    t.complete
      .mockResolvedValueOnce(reply("ask", "Which gallery?"))
      .mockResolvedValueOnce(reply("advance", "First draft"))
      .mockResolvedValueOnce(reply("ask", "Which entrance?"));
    r.deliver("draft", "First version");
    t.create({ team: r.id, trigger: "delivery", step: "draft", limit: 5 });
    await t.tick();
    const code = t.first().questionId;
    if (!code) throw Error("no question");
    t.box.future.questions(code, "First gallery");
    await t.tick();
    expect(t.first().draft).toBe("First draft");
    expect(t.complete.mock.calls[1]?.[1]).toContain("First gallery");
    await t.advance(25);
    const old = t.first().questionId;
    if (!old) throw Error("no second question");
    const inbox = async (query = "") =>
      (await t.herd.workBoard({ op: "browse", filter: "questions", query })).directory?.plans;
    const waiting = await inbox("AGENDA");
    expect(waiting).toEqual([
      {
        id: t.first().id,
        title: "Prepare a short agenda",
        question: "Which entrance?",
        until: t.first().until,
      },
    ]);
    expect(await inbox("First draft")).toEqual([]);
    expect(JSON.stringify(waiting)).not.toMatch(/First gallery|First draft|First version/);
    r.deliver("draft", "", "pending");
    expect(t.first().draft).toBe("");
    expect(t.box.future.questions()).toBe("");
    expect(await inbox()).toEqual([]);
    expect(() => t.box.future.questions(old, "obsolete")).toThrow();
    await t.tick();
    expect(t.view().spent).toBe(3);
    r.deliver("draft", "Latest delivery");
    await t.advance(1);
    expect(t.first().phase).toBe("finished");
    const input = t.complete.mock.calls[3]?.[1];
    expect(input).toContain("Latest delivery");
    expect(input).not.toMatch(/First draft|First gallery|Which entrance|First version/);
  });
  it("rejects an unknown scope, expires without work and can retry an invalid response explicitly", async () => {
    const t = await setup(),
      r = t.team();
    expect(() => t.create({ team: r.id, step: "draft" })).toThrow();
    expect(() => t.create({ trigger: "delivery" })).toThrow();
    expect(() => t.create({ team: r.id, trigger: "delivery", step: "absent" })).toThrow();
    t.create({ team: r.id, trigger: "delivery", until: t.at(3) });
    await t.advance(4);
    expect(t.first().phase).toBe("expired");
    expect(t.view().spent).toBe(0);
    r.deliver();
    t.complete.mockResolvedValueOnce(reply("wait", ""));
    t.create({ team: r.id, trigger: "delivery" });
    await t.tick();
    expect(t.first().paused).toBe(true);
    t.change({ op: "resume", ...t.target() });
    await t.tick();
    expect(t.first().phase).toBe("finished");
  });
  it("waits without tokens, then reviews early when the linked team delivers", async () => {
    const t = await setup();
    const team = t.team();
    t.complete.mockResolvedValueOnce(reply("wait", ""));
    t.create({ team: team.id });
    await t.tick();
    await t.advance(24);
    expect(t.complete).toHaveBeenCalledOnce();
    expect(t.first().phase).toBe("active");
    expect(t.first().nextAt).toBeUndefined();
    const revision = t.first().version;
    await t.advance(64);
    expect(t.first().version).toBe(revision);
    team.deliver();
    await t.tick();
    expect(t.first().phase).toBe("finished");
    expect(t.first().history.at(-1)?.reason).toContain("提前");
    expect(t.complete.mock.calls[1]?.[1]).toContain("checked 42 items");
  });
  it("leaves a pinned time alone, ignores stale edits and honors quiet hours and pause", async () => {
    const t = await setup();
    const team = t.team();
    t.complete.mockResolvedValueOnce(reply("wait", ""));
    t.create({ team: team.id });
    await t.tick();
    const old = t.target();
    t.change({ op: "revise", ...old, at: t.at(45), note: "Only three points" });
    expect(() => t.change({ op: "stop", ...old })).toThrow();
    t.change({ op: "revise", ...t.target(), note: "Keep it short" });
    expect(t.first().pinned).toBe(true);
    team.deliver();
    await t.advance(40);
    t.herd.treeView({ op: "quiet", range: "08:40-08:50" });
    await t.advance(6);
    t.herd.treeView({ op: "pause" });
    await t.advance(8);
    expect(t.complete).toHaveBeenCalledOnce();
    t.herd.treeView({ op: "resume" });
    await t.tick();
    expect(t.complete.mock.calls[1]?.[1]).toContain("Only three points");
    expect(t.first().phase).toBe("finished");
  });
  it("asks once, waits for feedback and never recreates a stopped plan", async () => {
    const t = await setup();
    t.complete.mockResolvedValueOnce(reply("ask", "Which audience?"));
    t.create();
    await t.tick();
    await t.advance(45);
    expect(t.first()).toMatchObject({ phase: "asking", question: "Which audience?", used: 1 });
    expect(() => t.change({ op: "now", ...t.target() })).toThrow();
    t.complete.mockResolvedValueOnce(reply("advance", "Only for organizers"));
    t.change({ op: "revise", ...t.target(), note: "Organizers" });
    await t.tick();
    expect(t.complete.mock.calls[1]?.[1]).toContain("Organizers");
    expect(t.complete.mock.calls[1]?.[1]).toContain("Which audience?");
    t.change({ op: "stop", ...t.target() });
    await t.restart();
    await t.advance(60);
    expect(t.first().phase).toBe("stopped");
    expect(t.complete).toHaveBeenCalledTimes(2);
  });
  it("matches simultaneous questions across a restart, without guessing or replaying an answer", async () => {
    const t = await setup();
    t.complete
      .mockResolvedValueOnce(reply("ask", "Which room?"))
      .mockResolvedValueOnce(reply("ask", "Which day?"))
      .mockResolvedValueOnce(reply("ask", "What time?"));
    t.create({ goal: "Venue" });
    await t.tick();
    const room = t.first().questionId;
    t.create({ goal: "Invitation" });
    await t.tick();
    const day = t.first().questionId;
    expect(day).toMatch(/^[a-f0-9]{8}$/);
    expect(day).not.toEqual(room);
    expect(t.channel.ofKind("text").some((x) => x.view.text.includes(`/team answer ${day}`))).toBe(
      true,
    );
    await t.restart();
    await t.channel.say("/team pending");
    const items = t.channel.ofKind("text").at(-1)?.view.text;
    expect(items).toContain(day);
    expect(items).toContain(room);
    await t.channel.say(`/team answer ${day} Friday`, "stranger");
    expect(t.first().questionId).toBe(day);
    await t.channel.say(`/team answer ${day?.toUpperCase()} Friday\nAfter lunch`);
    await t.tick();
    expect(t.complete.mock.calls.at(-1)?.[1]).toContain("Friday");
    expect(t.complete.mock.calls.at(-1)?.[1]).not.toContain("Which room?");
    const next = t.first().questionId;
    expect(next).not.toEqual(day);
    expect(next).toBeTruthy();
    await t.channel.say(`/team answer ${day} Monday`);
    expect(t.first().questionId).toBe(next);
    expect(t.first().feedback.join(" ")).not.toContain("Monday");
    expect(t.view().spent).toBe(3);
    await t.channel.say(`/team answer ${room} West wing`);
    await t.tick();
    expect(t.view().plans.find((p) => p.goal === "Venue")?.phase).toBe("finished");
    expect(t.first().questionId).toBe(next);
    await t.advance(241);
    await t.channel.say(`/team answer ${next} 5 PM`);
    await t.tick();
    expect(t.view().spent).toBe(4);
    expect(t.first().questionId).toBeUndefined();
  });
  it("discards an in-flight reply if the owner changes the next check", async () => {
    const t = await setup();
    let finish: ((s: string) => void) | undefined;
    t.complete.mockImplementationOnce(
      () =>
        new Promise<string>((resolve) => {
          finish = resolve;
        }),
    );
    t.create();
    const running = t.box.future.tick();
    t.change({ op: "revise", ...t.target(), at: t.at(80) });
    finish?.(reply("finish", "outdated"));
    await running;
    expect(t.first()).toMatchObject({ phase: "active", pinned: true, draft: "" });
    expect(t.complete).toHaveBeenCalledOnce();
    expect(t.channel.ofKind("text")).toHaveLength(0);
  });
  it("discards a stale team assessment and only shares the linked delivery", async () => {
    const t = await setup();
    const linked = t.team();
    let finish: ((s: string) => void) | undefined;
    t.complete.mockImplementationOnce(
      () =>
        new Promise<string>((resolve) => {
          finish = resolve;
        }),
    );
    t.create({ team: linked.id });
    const first = t.box.future.tick();
    linked.deliver();
    finish?.(reply("finish", "stale proposal"));
    await first;
    expect(t.first()).toMatchObject({ phase: "active", used: 1, draft: "" });
    await t.tick();
    expect(t.complete.mock.calls[1]?.[1]).toContain("checked 42 items");
    expect(t.channel.ofKind("text").some((i) => i.view.text.includes("stale proposal"))).toBe(
      false,
    );
    expect(t.first().phase).toBe("finished");
  });
  it("can wait for a configured model and recover on the mailbox clock without a manual tick", async () => {
    const t = await setup();
    t.available(false);
    t.create();
    await t.clock.advance(7 * 60000);
    expect(t.first().history.at(-1)?.reason).toContain("主管模型");
    expect(t.view().spent).toBe(0);
    expect(t.first().history.length).toBe(2);
    t.available(true);
    await t.clock.advance(61000);
    expect(t.first().phase).toBe("finished");
    expect(t.complete).toHaveBeenCalledOnce();
  });
  it("charges calls before inference, enforces both caps and never trusts tool-shaped output", async () => {
    const t = await setup();
    t.complete.mockResolvedValueOnce(
      JSON.stringify({
        action: "finish",
        text: "OK",
        reason: "ok",
        next: "",
        minutes: 0,
        tool: "launch",
      }),
    );
    t.create();
    await t.tick();
    expect(t.first().paused).toBe(true);
    expect(t.box.list()).toHaveLength(0);
    t.complete.mockResolvedValue(reply("advance", "partial"));
    for (let j = 0; j < 2; j++) {
      t.create({ goal: `draft ${j}`, limit: 6 });
      await t.tick();
      for (let i = 1; i < 6; i++) {
        t.change({ op: "now", ...t.target() });
        await t.tick();
      }
      if (j === 0) expect(t.first().phase).toBe("exhausted");
    }
    expect(t.view().spent).toBe(12);
    expect(t.complete).toHaveBeenCalledTimes(12);
    expect(t.first().decision.intent).toBe("cap");
    const afterCap = t.herd.treeView({ op: "reviewPreview", at: t.at(59), until: t.at(1300) })
      .reviewPreview?.advice;
    expect(afterCap?.issue).toBe("cap");
    expect(localTime(new Date(afterCap?.alternative ?? 0))).toBe(t.at(960));
    t.create({ goal: "Next day", until: t.at(1500), at: t.at(961) });
    await t.restart();
    await t.tick();
    expect(t.complete).toHaveBeenCalledTimes(12);
    t.complete.mockResolvedValue(reply("finish"));
    await t.advance(962);
    expect(t.view().spent).toBe(1);
    expect(t.first().phase).toBe("finished");
  });
  it("skips expired work and refuses duplicate, unbounded and missing team plans", async () => {
    const t = await setup();
    expect(() => t.create({ limit: 9 })).toThrow();
    expect(() => t.create({ team: "absent" })).toThrow();
    t.herd.treeView({ op: "pause" });
    t.create({ until: t.at(10) });
    expect(() => t.create()).toThrow();
    await t.advance(11);
    expect(t.first().phase).toBe("expired");
    expect(t.complete).not.toHaveBeenCalled();
  });
});
