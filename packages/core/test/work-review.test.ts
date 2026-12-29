import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FakeChannel } from "@agentherd/channel-fake";
import { afterEach, describe, expect, it, vi } from "vitest";
import { localTime } from "../src/calendar.ts";
import { FakeClock } from "../src/clock.ts";
import { Herd } from "../src/herd.ts";
import { Store } from "../src/store.ts";
import { describeWork } from "../src/team-command.ts";
import type { TeamModel } from "../src/team-model.ts";
import type { WorkBoardAction } from "../src/work-board.ts";
import { createWorkPlan, type WorkPacket } from "../src/work-plan.ts";
import { recordOwnerDelivery, runWork } from "../src/work-team.ts";

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});
const text = (key: string, needs: string[] = [], requireReview = false) => ({
  key,
  task: key,
  deliverable: `Result for ${key}`,
  mode: "text" as const,
  needs,
  requireReview,
});
const draft = "Unconfirmed draft A";
const make = async () => {
  const home = mkdtempSync(join(tmpdir(), "noi-draft-"));
  const clock = new FakeClock(new Date(2026, 8, 10, 10).toISOString());
  const channel = new FakeChannel("owner");
  const complete = vi.fn<TeamModel["complete"]>(async (_rules, body, _signal, format) => {
    if (format?.name === "future_review")
      return JSON.stringify({
        action: "finish",
        reason: "Owner acceptance",
        text: "Done",
        next: "",
        minutes: 0,
      });
    const p = JSON.parse(body) as WorkPacket;
    if (format?.name === "noi_context_choice")
      return JSON.stringify(
        p.step.key === "reader"
          ? { missing: "Check venue", source: "source" }
          : { missing: "", source: "" },
      );
    return p.step.key === "source" ? draft : `Text for ${p.step.key}`;
  });
  const model = { ref: "demo", complete };
  async function boot() {
    const store = Store.open(join(home, "fake.db"), {
      secrets: { TEST_KEY: "private-value-for-local-redaction" },
    });
    const herd = new Herd({
      home,
      userHome: home,
      store,
      channel,
      clock,
      mode: "assist",
      profiles: [],
      binding: { channelId: "fake", ownerId: "owner", data: {} },
      teamModel: () => model,
      mailbox: { check: async () => ({ letters: [] }) },
    });
    await herd.start();
    return { store, herd };
  }
  let t = await boot();
  const shutdown = async () => {
    await t.herd.stop();
    t.store.close();
  };
  cleanups.push(async () => {
    await shutdown();
    rmSync(home, { recursive: true, force: true });
  });
  const submit = (a: WorkBoardAction) => t.herd.workBoard(a);
  async function inspect(id: string, key = "source") {
    const v = await submit({ op: "inspect", id, key });
    if (!v.selected) throw Error("no selection");
    return v.selected;
  }
  return {
    home,
    submit,
    complete,
    model,
    inspect,
    get herd() {
      return t.herd;
    },
    get store() {
      return t.store;
    },
    restart: async () => {
      await shutdown();
      t = await boot();
    },
    run: (id: string) => runWork(t.store, id, { model }),
  };
};
describe("E2E-NOI-REVIEW", () => {
  it("updates a bounded badge when another connection answers or removes an old task", async () => {
    const t = await make(),
      teams = t.store.workTeams;
    const other = Store.open(join(t.home, "fake.db"));
    try {
      expect(other.workTeams.waitingCount()).toBe(0);
      const id = createWorkPlan(t.store, {
        goal: "Check an item",
        steps: [text("source", [], true), { ...text("target"), askBefore: "Which?" }],
      }).id;
      await t.run(id);
      expect(other.workTeams.waitingCount()).toBe(2);
      expect(teams.waitingCount()).toBe(2);
      const detail = await t.inspect(id, "target");
      await t.submit({
        op: "answer",
        id,
        key: "target",
        note: "A",
        version: detail.version,
        code: detail.detail.questionId ?? "",
      });
      expect(teams.waitingCount()).toBe(1);
      expect(other.workTeams.waitingCount()).toBe(1);
      expect(other.workTeams.forget(id, Date.now())).toBe(true);
      expect(teams.waitingCount()).toBe(0);
      expect(other.workTeams.waitingCount()).toBe(0);
      expect((await t.submit({ op: "browse", filter: "questions" })).directory?.results).toEqual(
        [],
      );
    } finally {
      other.close();
    }
  });
  it("keeps an unaccepted draft out of handoffs and follow-ups across restart", async () => {
    const t = await make();
    const id = createWorkPlan(t.store, {
      goal: "Prepare notes",
      steps: [text("source", [], true), text("parallel"), text("summary", ["source"])],
    }).id;
    t.herd.treeView({
      op: "calendar",
      change: {
        op: "future",
        change: {
          op: "create",
          team: id,
          trigger: "delivery",
          step: "source",
          goal: "Extract venue",
          until: localTime(new Date(2026, 8, 10, 11)),
        },
      },
    });
    const run = await t.run(id);
    expect(run.steps.map((s) => s.state)).toEqual(["blocked", "done", "pending"]);
    expect(run.steps[0]?.output).toBeUndefined();
    expect(run.steps[0]?.handoff).toBeUndefined();
    expect(describeWork(run, "en")).not.toContain(draft);
    expect(run.rounds?.[0]).toMatchObject({ state: "input", delivered: 1, generations: 2 });
    expect(t.store.openWorkInputs()).toHaveLength(0);
    await t.restart();
    const source = await t.inspect(id);
    expect(source.reviews).toBe(1);
    const proof = source.detail.draft;
    if (!proof) throw Error("missing draft");
    expect(proof.text).toBe(draft);
    const waiting = await t.submit({ op: "browse", filter: "questions" });
    expect(waiting.directory?.results[0]?.questions[0]?.code).toBe(proof.id);
    expect(JSON.stringify(waiting)).not.toContain(draft);
    expect(JSON.stringify(await t.inspect(id, "summary"))).not.toContain(draft);
    const key = "source",
      version = source.version;
    await expect(t.submit({ op: "run", id, version })).rejects.toThrow();
    await expect(
      t.submit({ op: "answer", id, version, key, note: "OK", code: proof.id }),
    ).rejects.toThrow();
    await expect(
      t.submit({ op: "setReview", id, key, version, required: false }),
    ).rejects.toThrow();
    await expect(runWork(t.store, id, { model: t.model }, { retry: key })).rejects.toThrow();
    expect(() => recordOwnerDelivery(t.store, id, key, "Other")).toThrow();
    expect(t.complete).toHaveBeenCalledTimes(2);
    const accept = {
      op: "accept" as const,
      id,
      key,
      version,
      draft: proof.id,
      text: "Confirmed venue B",
    };
    await expect(t.submit({ ...accept, draft: "wrong" })).rejects.toThrow();
    await expect(t.submit({ ...accept, text: "   " })).rejects.toThrow();
    await t.submit(accept);
    await expect(t.submit(accept)).rejects.toThrow();
    await vi.waitFor(() => expect(t.complete).toHaveBeenCalledTimes(3));
    const follow = t.complete.mock.calls[2];
    expect(follow?.[3]?.name).toBe("future_review");
    expect(follow?.[1]).toContain("Confirmed venue B");
    expect(follow?.[1]).not.toContain(draft);
    const approved = await t.inspect(id);
    expect(approved.detail).toMatchObject({
      manual: true,
      output: "Confirmed venue B",
      facts: ["Confirmed venue B"],
    });
    expect(approved.done).toBe(2);
    const done = await t.run(id);
    expect(done.steps.map((s) => s.attempts)).toEqual([1, 1, 1]);
    const next = JSON.parse(t.complete.mock.calls[3]?.[1] ?? "{}") as WorkPacket;
    expect(next.inputs[0]).toMatchObject({ verifiedBy: "owner", output: "Confirmed venue B" });
    expect(JSON.stringify(done)).not.toContain(draft);
  });

  it("corrects a delivery, invalidates actual readers, direct inputs and joins, and keeps unread siblings", async () => {
    const t = await make();
    const id = createWorkPlan(t.store, {
      goal: "Share venue details",
      steps: [
        text("source"),
        { ...text("reader"), contextFrom: ["source"] },
        { ...text("no-read"), contextFrom: ["source"] },
        text("direct", ["source"], true),
        text("join", ["reader"]),
      ],
    }).id;
    await t.run(id);
    const current = await t.inspect(id);
    expect(current.done).toBe(4);
    expect(current.detail.affected.toSorted()).toEqual(["direct", "join", "reader", "source"]);
    const oldDraft = (await t.inspect(id, "direct")).detail.draft;
    expect(oldDraft).toBeDefined();
    const correct = {
      op: "correct" as const,
      id,
      key: "source",
      version: current.version,
      text: draft,
    };
    await t.submit(correct);
    expect((await t.inspect(id)).version).toBe(current.version);
    await t.submit({ ...correct, text: "Now at C7. private-value-for-local-redaction" });
    const revised = await t.inspect(id);
    expect(revised.steps.map((s) => s.state)).toEqual([
      "done",
      "pending",
      "done",
      "pending",
      "pending",
    ]);
    expect(revised.detail.output).toContain("Now at C7.");
    expect(JSON.stringify(revised)).not.toContain("private-value-for-local-redaction");
    expect(revised.detail.facts.join(" ")).not.toContain(draft);
    expect(revised.reviews).toBe(0);
    expect((await t.inspect(id, "reader")).detail.reads[0]).toMatchObject({ valid: false });
    expect((await t.inspect(id, "reader")).detail.reads[0]?.text).toBeUndefined();
    await expect(t.submit({ ...correct, text: "stale" })).rejects.toThrow();
    const next = await t.run(id);
    expect(next.steps.map((s) => s.attempts)).toEqual([1, 2, 1, 2, 2]);
    expect(next.steps[3]?.review?.id).not.toBe(oldDraft?.id);
    await expect(
      t.submit({
        op: "accept",
        id,
        key: "direct",
        version: (await t.inspect(id)).version,
        draft: oldDraft?.id ?? "",
        text: "stale",
      }),
    ).rejects.toThrow();
    expect((await t.inspect(id, "reader")).detail.reads[0]?.text).toContain("Now at C7.");
  });

  it("lets the owner enable review before first dispatch, return a draft, and accept a later version with exact quotes", async () => {
    const t = await make();
    const id = createWorkPlan(t.store, { goal: "Agenda", steps: [text("source")] }).id;
    const key = "source";
    const option = {
      op: "setReview" as const,
      key,
      id,
      version: (await t.inspect(id)).version,
      required: true,
    };
    await t.submit(option);
    await expect(t.submit({ ...option, required: false })).rejects.toThrow();
    await t.run(id);
    const old = await t.inspect(id);
    await t.submit({ op: "revise", key, id, version: old.version, note: "Include the time" });
    const revision = await t.inspect(id);
    expect(revision.detail.draft).toBeUndefined();
    expect(revision.steps[0]?.requireReview).toBe(true);
    t.complete.mockResolvedValueOnce(
      'NOI_STATE {"facts":["14:00"],"open":["Room?"]}\nAgenda at 14:00. Room?',
    );
    await t.run(id);
    const second = await t.inspect(id);
    const v = second.detail.draft;
    if (!v) throw Error("missing draft");
    expect(v.id).not.toBe(old.detail.draft?.id);
    await t.submit({ op: "accept", id, key, version: second.version, draft: v.id, text: v.text });
    const confirmed = await t.inspect(id);
    expect(confirmed.phase).toBe("done");
    expect(confirmed.detail.facts).toEqual(["14:00"]);
    expect(confirmed.detail.open).toEqual(["Room?"]);
    expect(confirmed.events.map((e) => e.kind)).toEqual([
      "policy",
      "start",
      "review",
      "revise",
      "start",
      "review",
      "accept",
    ]);
  });

  it("rejects a mixed team, an invalid switch and attempts to review a tool step", async () => {
    const t = await make();
    const tool = { ...text("tools"), mode: "agent" };
    expect(() =>
      createWorkPlan(t.store, { goal: "Mixed", steps: [tool, text("source", [], true)] }),
    ).toThrow();
    expect(() =>
      createWorkPlan(t.store, {
        goal: "Bad",
        steps: [{ ...text("source"), requireReview: "yes" }],
      }),
    ).toThrow();
    const id = createWorkPlan(t.store, { goal: "Mixed", steps: [tool, text("source")] }).id;
    const version = (await t.inspect(id)).version;
    await expect(
      t.submit({ op: "setReview", id, version, key: "source", required: true }),
    ).rejects.toThrow();
    await expect(
      t.submit({ op: "correct", id, version, key: "tools", text: "unsafe" }),
    ).rejects.toThrow();
    expect(t.complete).not.toHaveBeenCalled();
  });
});
