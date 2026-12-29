import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FakeChannel } from "@agentherd/channel-fake";
import { afterEach, describe, expect, it, vi } from "vitest";
import { teamSignal } from "../src/future-policy.ts";
import { Herd } from "../src/herd.ts";
import { Store } from "../src/store.ts";
import { describeWork } from "../src/team-command.ts";
import type { TeamModel } from "../src/team-model.ts";
import type { WorkBoardAction, WorkBoardView } from "../src/work-board.ts";
import { createWorkPlan, type WorkPacket } from "../src/work-plan.ts";
import { recapWork } from "../src/work-recap.ts";
import { reviseWork } from "../src/work-revision.ts";

const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const f of cleanup.splice(0).reverse()) await f();
});
const step = (key: string, needs: string[] = []) => ({
  key,
  needs,
  mode: "text",
  task: key,
  deliverable: `Result of ${key}`,
});
function chosen(view: WorkBoardView) {
  if (!view.selected) throw Error("no team");
  return view.selected;
}
async function setup(complete: TeamModel["complete"]) {
  const home = mkdtempSync(join(tmpdir(), "noi-board-"));
  const store = Store.open(":memory:");
  const channel = new FakeChannel("owner");
  const model: TeamModel = { ref: "synthetic", complete };
  const herd = new Herd({
    home,
    userHome: home,
    store,
    channel,
    mode: "assist",
    profiles: [],
    binding: { channelId: "fake", ownerId: "owner", data: {} },
    teamModel: () => model,
  });
  await herd.start();
  cleanup.push(async () => {
    await herd.stop();
    store.close();
    rmSync(home, { recursive: true, force: true });
  });
  const submit = (action?: WorkBoardAction) => herd.workBoard(action);
  const inspect = async (id: string, key?: string) =>
    chosen(await submit({ op: "inspect", id, ...(key ? { key } : {}) }));
  const settled = async (id: string, key?: string) => {
    for (let i = 0; i < 30; i++) {
      const view = await inspect(id, key);
      if (!view.active && !view.job) return view;
      await new Promise<void>((done) => setImmediate(done));
    }
    throw Error("still running");
  };
  const start = async (id: string, through?: string) => {
    const { version } = await inspect(id);
    return chosen(await submit({ op: "run", id, version, ...(through ? { through } : {}) }));
  };
  return { submit, inspect, settled, start, store, channel, model };
}

describe("E2E-NOI-DIRECTORY", () => {
  it("finds only titles and ids, keeps a page stable across inserts, and omits private content", async () => {
    const worker = vi.fn(async () => "delivery-only-marker");
    const t = await setup(worker);
    const old = createWorkPlan(t.store, {
      goal: "年度 Summary 100%_ | 起草",
      context: "team-context-marker",
      steps: [{ ...step("send"), mode: "text" }],
    });
    await t.start(old.id);
    await t.settled(old.id);
    const add = (i: number) =>
      createWorkPlan(t.store, { goal: `Team ${i}`, steps: [{ ...step("letter"), mode: "text" }] });
    const newer = Array.from({ length: 27 }, (_, i) => add(i)).reverse();
    const current = await t.submit();
    expect(current.runs).toHaveLength(20);
    expect(current.runs.some((row) => row.id === old.id)).toBe(false);
    const browse = (query = "", before?: number) =>
      t.submit({ op: "browse", query, filter: "all", ...(before === undefined ? {} : { before }) });
    const first = await browse();
    expect(first.runs).toEqual([]);
    expect(first.selected).toBeUndefined();
    expect(first.directory?.results).toHaveLength(12);
    add(100);
    const second = await browse("", first.directory?.next);
    const last = await browse("", second.directory?.next);
    expect(last.directory?.next).toBeUndefined();
    expect(
      [first, second, last].flatMap((page) => page.directory?.results.map((item) => item.id)),
    ).toEqual([...newer, old].map((row) => row.id));
    for (const q of ["年度", "ＳｕＭＭａｒｙ", "100%_", old.id.toUpperCase()]) {
      const result = await browse(q);
      expect(result.directory?.results.map((row) => row.id)).toEqual([old.id]);
      expect(JSON.stringify(result)).not.toMatch(/delivery-only-marker|team-context-marker/);
      expect(result.directory?.results[0]?.phase).toBe((await t.inspect(old.id)).phase);
    }
    for (const query of ["delivery-only-marker", "team-context-marker", "‘ OR 1=1 --"]) {
      expect((await browse(query)).directory?.results).toEqual([]);
    }
    expect(
      (await t.submit({ op: "browse", filter: "done" })).directory?.results.map((x) => x.id),
    ).toEqual([old.id]);
    expect(
      (await t.submit({ op: "browse", filter: "unfinished", query: "年度" })).directory?.results,
    ).toEqual([]);
    await expect(browse("w".repeat(161))).rejects.toThrow();
    await expect(browse("", -99)).rejects.toThrow();
    await expect(
      t.submit({ op: "browse", filter: "bad" } as unknown as WorkBoardAction),
    ).rejects.toThrow();
    expect(worker).toHaveBeenCalledOnce();
  });

  it("shows each unanswered branch of an older team once and retires only the answered input", async () => {
    const worker = vi.fn(async () => "nothing");
    const t = await setup(worker);
    const ask = (key: string) => ({
      ...step(key),
      mode: "text" as const,
      askBefore: `Which ${key}?`,
    });
    const old = createWorkPlan(t.store, {
      goal: "Weekend plans",
      steps: [ask("room"), ask("group")],
    });
    await t.start(old.id);
    const team = await t.settled(old.id);
    for (let i = 0; i < 25; i++)
      createWorkPlan(t.store, { goal: `Other ${i}`, steps: [ask("topic")] });
    const inbox = async () => (await t.submit({ op: "browse", filter: "questions" })).directory;
    const one = await inbox();
    expect(one?.results.map((row) => row.id)).toEqual([old.id]);
    const questions = one?.results[0]?.questions;
    expect(questions?.map((q) => q.key)).toEqual(["room", "group"]);
    expect((await t.submit({ op: "browse", filter: "attention" })).directory?.results).toHaveLength(
      1,
    );
    expect(
      (await t.submit({ op: "browse", filter: "attention" })).directory?.results[0]?.questions,
    ).toEqual([]);
    const code = questions?.[1]?.code;
    if (!code) throw Error("missing input");
    const action = {
      op: "answer" as const,
      id: old.id,
      key: "group",
      version: team.version,
      code,
      note: "answer-only-marker",
    };
    await expect(t.submit({ ...action, key: "room" })).rejects.toThrow();
    await t.submit(action);
    const two = await inbox();
    expect(two?.results[0]?.questions.map((q) => q.key)).toEqual(["room"]);
    expect(JSON.stringify(two)).not.toContain("answer-only-marker");
    await expect(t.submit(action)).rejects.toThrow();
    t.store.workTeams.forget(old.id, Date.now());
    expect((await inbox())?.results).toEqual([]);
    expect(worker).not.toHaveBeenCalled();
  });
});

describe("E2E-NOI-BOARD", () => {
  it("cancels only the requested plan, ignores a late provider and leaves the next plan intact", async () => {
    const late: ((text: string) => void)[] = [];
    const t = await setup(() => new Promise<string>((resolve) => late.push(resolve)));
    const one = "request-00000001",
      two = "request-00000002";
    const dispatch = (job: string) => t.submit({ op: "draft", goal: "Prepare notes", job });
    const cancel = (job: string) => t.submit({ op: "cancelDraft", job });
    const first = dispatch(one);
    await expect(cancel(two)).rejects.toThrow();
    expect((await t.submit()).planning).toBe(true);
    await cancel(one);
    expect(await first).toMatchObject({ stopped: true });
    expect((await t.submit()).planning).toBe(false);
    const second = dispatch(two);
    await expect(cancel(one)).rejects.toThrow();
    const reply = (task: string) =>
      JSON.stringify({ steps: [{ mode: "text", task, needs: [], deliverable: "Plan" }] });
    late[0]?.(reply("old draft"));
    await new Promise<void>((r) => setImmediate(r));
    expect((await t.submit()).runs).toEqual([]);
    late[1]?.(reply("current draft"));
    const view = await second;
    expect(view.selected?.steps.map((s) => s.task)).toEqual(["current draft"]);
    expect(view.runs).toHaveLength(1);
    await expect(cancel(two)).rejects.toThrow();
  });
  it("creates a fresh text-only team from owner-defined instructions without copying permissions or history", async () => {
    const model = vi.fn(async () => "verified");
    const t = await setup(model);
    const { mode: _, ...first } = step("time");
    const start = { ...first, contextFrom: [] };
    const next = { ...start, key: "draft", contextFrom: ["time"] };
    const plan = { op: "design" as const, goal: "Draft reminder", steps: [start, next] };
    const one = chosen(await t.submit(plan));
    expect(one.phase).toBe("planned");
    expect(one.steps[1]?.extra).toEqual(["time"]);
    expect(model).not.toHaveBeenCalled();
    const bad = {
      ...start,
      mode: "project",
      files: ["out.txt"],
      child: "old",
      output: "do not reuse",
    };
    await expect(t.submit({ ...plan, steps: [bad] })).rejects.toThrow();
    await expect(
      t.submit({ ...plan, steps: [{ ...start, needs: ["draft"] }, next] }),
    ).rejects.toThrow();
    await expect(
      t.submit({ ...plan, steps: [start, { ...next, needs: ["time"] }] }),
    ).rejects.toThrow();
    expect(t.store.workTeams.recent()).toHaveLength(1);
    await t.start(one.id, "time");
    const executed = await t.settled(one.id);
    const two = chosen(await t.submit({ ...plan, goal: "New reminder" }));
    expect(two.id).not.toBe(one.id);
    expect(two.done).toBe(0);
    expect(two.events).toEqual([]);
    expect(two.steps.every((s) => s.attempts === 0 && s.mode === "text")).toBe(true);
    expect((await t.inspect(one.id)).version).toBe(executed.version);
    expect(model).toHaveBeenCalledOnce();
  });
  it("gates a declared input without paying for a worker and asks again after invalidation", async () => {
    const worker = vi.fn(async (_sys: string, body: string) => {
      const p = JSON.parse(body) as WorkPacket;
      return JSON.stringify({ kind: "deliver", text: p.ownerAnswers?.[0]?.answer ?? "Other task" });
    });
    const t = await setup(worker);
    t.model.workResponse = "structured";
    const shape = {
      key: "room",
      task: "Verify",
      deliverable: "Room",
      askBefore: "Where?",
      needs: [],
      contextFrom: [],
    };
    const plan = chosen(
      await t.submit({
        op: "design",
        goal: "Gather inputs",
        steps: [shape, { ...shape, key: "note", askBefore: "Who?" }],
      }),
    );
    await t.start(plan.id);
    const { detail, version, steps } = await t.settled(plan.id, "room");
    expect(worker).not.toHaveBeenCalled();
    expect(steps.map((s) => s.attempts)).toEqual([0, 0]);
    if (!detail.questionId) throw Error("missing question");
    await t.submit({
      op: "answer",
      id: plan.id,
      version,
      key: "room",
      code: detail.questionId,
      note: "B307",
    });
    await t.start(plan.id, "room");
    const finished = await t.settled(plan.id, "room");
    expect(finished.detail.output).toBe("B307");
    expect(worker).toHaveBeenCalledOnce();
    await t.submit({
      op: "revise",
      id: plan.id,
      version: finished.version,
      key: "room",
      note: "Verify again",
    });
    await t.start(plan.id, "room");
    const after = await t.settled(plan.id, "room");
    expect(after.detail.questionId).toBeTruthy();
    expect(after.detail.questionId).not.toBe(detail.questionId);
    expect(after.detail.answerCount).toBe(0);
    expect(worker).toHaveBeenCalledOnce();
  });
  it("saves limits without binding a model and enforces them when the graph starts", async () => {
    const complete = vi.fn(async () => "Done");
    const t = await setup(complete);
    const { id } = createWorkPlan(t.store, {
      goal: "Two briefs",
      steps: [step("one"), step("two")],
    });
    const { version } = await t.inspect(id);
    const limits = { op: "limits" as const, id, version, width: 2, maxCalls: 1 };
    const configured = chosen(await t.submit(limits));
    expect(configured).toMatchObject({ phase: "planned", maxCalls: 1, width: 2 });
    expect(complete).not.toHaveBeenCalled();
    await expect(t.submit(limits)).rejects.toThrow();
    await expect(
      t.submit({ ...limits, version: configured.version, maxCalls: 0 }),
    ).rejects.toThrow();
    await t.start(id);
    const first = await t.settled(id);
    expect(first.phase).toBe("ready");
    expect(first.rounds.at(-1)).toMatchObject({ limit: 1, state: "limited" });
    expect(complete).toHaveBeenCalledOnce();
    await t.start(id);
    expect((await t.settled(id)).rounds.at(-1)).toMatchObject({
      limit: 1,
      state: "done",
      reused: 1,
    });
    expect(complete).toHaveBeenCalledTimes(2);
  });
  it("plans text without executing, evaluates only prerequisites, then joins without repeating work", async () => {
    const keys: string[] = [];
    const t = await setup(async (_system, body, _signal, format) => {
      if (format?.name === "noi_context_choice") return JSON.stringify({ missing: "", source: "" });
      if (format?.name === "noi_work_plan")
        return JSON.stringify({
          steps: [
            { task: "check the facts", deliverable: "facts", mode: "text", needs: [] },
            { task: "side note", deliverable: "note", mode: "text", needs: [] },
            { task: "write draft", deliverable: "draft", mode: "text", needs: [1] },
            { task: "join", deliverable: "final", mode: "text", needs: [2, 3] },
          ],
        });
      const p = JSON.parse(body) as WorkPacket;
      keys.push(p.step.key);
      return `result for ${p.step.key}`;
    });
    const plan = chosen(await t.submit({ op: "draft", goal: "Prepare agenda and notes" }));
    expect(plan.phase).toBe("planned");
    expect(plan.steps.map((s) => s.rank)).toEqual([3, 2, 2, 1]);
    expect(plan.steps.map((s) => s.level)).toEqual([1, 1, 2, 3]);
    expect(keys).toEqual([]);
    const id = plan.id;
    const partial = await t.inspect(id, "step-3");
    expect(partial.detail.remaining).toEqual(["step-1", "step-3"]);
    await t.start(id, "step-3");
    const stopped = await t.settled(id, "step-3");
    expect(stopped.phase).toBe("ready");
    expect(keys).toEqual(["step-1", "step-3"]);
    expect(stopped.detail.output).toBe("result for step-3");
    expect(JSON.stringify(stopped)).not.toContain("result for step-1");
    await expect(
      t.submit({ op: "revise", id, version: plan.version, key: "step-2", note: "old" }),
    ).rejects.toThrow(/更新/);
    await t.start(id);
    const final = await t.settled(id);
    expect(final.phase).toBe("done");
    expect(keys).toEqual(["step-1", "step-3", "step-2", "step-4"]);
    expect(final.events.filter((e) => e.kind === "start").map((e) => e.step)).toEqual(keys);
    expect(final.detail.key).toBe("step-4");
    const corrected = chosen(
      await t.submit({
        op: "revise",
        id,
        key: "step-1",
        version: final.version,
        note: "Use the latest count",
      }),
    );
    expect(corrected.detail.affected).toEqual(["step-1", "step-3", "step-4"]);
    expect(corrected.steps[1]?.state).toBe("done");
    await t.start(id, "step-4");
    expect((await t.settled(id)).steps.map((s) => s.attempts)).toEqual([2, 1, 2, 2]);
    expect(t.channel.ofKind("text")).toHaveLength(0);
  });

  it("distinguishes actually read optional evidence from unused sources, including after replacement", async () => {
    const t = await setup(async (_s, body, _signal, format) => {
      const p = JSON.parse(body) as WorkPacket;
      if (format?.name === "noi_context_choice")
        return JSON.stringify({ missing: "room", source: "source" });
      if (p.step.key === "source") return "Private text belonging to source";
      return "rendered";
    });
    const { id } = createWorkPlan(t.store, {
      goal: "Compare",
      steps: [
        step("source"),
        step("other"),
        { ...step("consumer"), contextFrom: ["source"] },
        step("final", ["consumer"]),
      ],
    });
    await t.start(id);
    const before = await t.settled(id, "consumer");
    expect(before.detail.reads[0]).toMatchObject({
      key: "source",
      valid: true,
      text: "Private text belonging to source",
    });
    expect((await t.inspect(id, "source")).detail.affected).toEqual([
      "source",
      "consumer",
      "final",
    ]);
    expect((await t.inspect(id, "other")).detail.affected).toEqual(["other"]);
    reviseWork(t.store, id, "source", { text: "New room" });
    const after = await t.inspect(id, "consumer");
    expect(after.detail.reads[0]).toMatchObject({ valid: false });
    expect(JSON.stringify(after)).not.toContain("Private text belonging to source");
  });

  it("keeps optional sources out of final deliveries, the owner recap and scoped follow-ups", async () => {
    const t = await setup(async (_s, body, _signal, format) => {
      const p = JSON.parse(body) as WorkPacket;
      if (format?.name === "noi_context_choice") return JSON.stringify({ missing: "", source: "" });
      return p.step.key === "notice" ? "Intermediate content" : "Final message";
    });
    const { id } = createWorkPlan(t.store, {
      goal: "Prepare a message",
      steps: [step("notice"), { ...step("invite"), contextFrom: ["notice"] }],
    });
    await t.start(id);
    const team = await t.settled(id);
    expect(team.detail.key).toBe("invite");
    expect(team.steps.map((s) => s.terminal)).toEqual([false, true]);
    const run = t.store.workTeams.get(id);
    if (!run) throw Error("missing team");
    expect(describeWork(run, "en")).not.toContain("Intermediate content");
    expect(describeWork(run, "en", "notice")).toContain("Intermediate content");
    const recap = await recapWork(t.store, id, "en");
    expect(recap).not.toContain("Intermediate content");
    expect(recap).toContain("Final message");
    expect(teamSignal(t.store, { team: id, trigger: "delivery" })?.steps.map((s) => s.key)).toEqual(
      ["invite"],
    );
  });
  it("binds a question to one step and keeps saving separate from execution", async () => {
    const t = await setup(async (_s, body) => {
      const p = JSON.parse(body) as WorkPacket;
      return p.ownerAnswers?.length ? "Ready" : "NEEDS_INPUT Which time?";
    });
    const { id } = createWorkPlan(t.store, { goal: "Choose", steps: [step("a"), step("b")] });
    await t.start(id);
    const q = await t.settled(id, "a");
    expect(q.phase).toBe("asking");
    const code = q.detail.questionId;
    if (!code) throw Error("no question");
    await expect(
      t.submit({ op: "answer", key: "b", id, code, note: "Tomorrow", version: q.version }),
    ).rejects.toThrow();
    const saved = chosen(
      await t.submit({ op: "answer", key: "a", id, code, note: "Tomorrow", version: q.version }),
    );
    expect(saved.detail.answerCount).toBe(1);
    expect(saved.active).toBe(false);
    await t.start(id, "a");
    expect((await t.settled(id, "a")).detail.output).toBe("Ready");
    await expect(t.start(id)).rejects.toThrow(/先回答/);
  });

  it("cancels only its own text run and drops a provider response that arrives late", async () => {
    let resolve: ((value: string) => void) | undefined;
    const t = await setup(
      async () =>
        new Promise<string>((r) => {
          resolve = r;
        }),
    );
    const { id } = createWorkPlan(t.store, { goal: "Draft", steps: [step("a")] });
    const before = await t.start(id);
    if (!before.job) throw Error("no job");
    await expect(t.submit({ op: "pause", id, job: "stale" })).rejects.toThrow();
    const paused = chosen(await t.submit({ op: "pause", id, job: before.job }));
    expect(paused.phase).toBe("blocked");
    resolve?.("late reply");
    expect((await t.inspect(id)).detail.output).toBeUndefined();
    t.model.complete = async () => "fresh";
    await t.start(id);
    expect((await t.settled(id)).detail.output).toBe("fresh");
  });

  it("cannot use a text action to run an ACP branch or mutate a team held by another coordinator", async () => {
    const complete = vi.fn(async () => "unused");
    const t = await setup(complete);
    const { id } = createWorkPlan(t.store, {
      goal: "File",
      steps: [step("a"), { ...step("b", ["a"]), mode: "project", files: ["note.md"] }],
    });
    await expect(t.start(id, "a")).rejects.toThrow(/纯文本/);
    const { version } = await t.inspect(id);
    expect(t.store.workTeams.claim(id, "remote", Date.now(), 60000)).toBe(true);
    await expect(t.submit({ op: "revise", key: "a", id, note: "new", version })).rejects.toThrow(
      /执行/,
    );
    t.store.workTeams.release(id, "remote");
    expect(complete).not.toHaveBeenCalled();
  });
});
