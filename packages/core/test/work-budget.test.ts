import { afterEach, describe, expect, it, vi } from "vitest";
import { Store } from "../src/store.ts";
import { personalTeamCommand } from "../src/team-command.ts";
import type { TeamModel } from "../src/team-model.ts";
import { createWorkPlan, type TextAssignment } from "../src/work-plan.ts";
import { reviseWork } from "../src/work-revision.ts";
import { runWork } from "../src/work-team.ts";

let db: Store;
const step = (key: string) => ({
  key,
  task: key,
  deliverable: `Do ${key}`,
  mode: "text",
  needs: [],
});
function team() {
  db = Store.open(":memory:");
  return createWorkPlan(db, {
    goal: "Verify address",
    steps: [step("original"), { ...step("draft"), contextFrom: ["original"] }],
  }).id;
}
function adapter() {
  const calls: string[] = [];
  const model: TeamModel = {
    ref: "test",
    complete: async (_s, raw, _sig, format) => {
      const input = JSON.parse(raw) as TextAssignment;
      if (format?.name === "noi_context_choice") {
        calls.push("check");
        return JSON.stringify({ source: "original", missing: "location" });
      }
      const key = input.step.key;
      calls.push(key);
      if (key === "original") return input.amendments?.at(-1)?.text ?? "Room A";
      return `Meet in ${input.evidence?.[0]?.text}`;
    },
  };
  return { model, calls };
}
afterEach(() => db?.close());

describe("E2E-NOI-BUDGET", () => {
  it("makes forward progress under a one-call limit across evidence selection and generation", async () => {
    const id = team(),
      { model, calls } = adapter();
    const first = await runWork(db, id, { model }, { maxCalls: 1 });
    expect(calls).toEqual(["original"]);
    expect(first.rounds?.[0]).toMatchObject({
      state: "limited",
      generations: 1,
      decisions: 0,
      reused: 0,
      delivered: 1,
    });
    const second = await runWork(db, id, { model });
    expect(second.steps[1]?.checkpoint?.ready).toBe(true);
    expect(second.rounds?.[1]).toMatchObject({
      state: "limited",
      limit: 1,
      generations: 0,
      decisions: 1,
      reads: 1,
      chars: 6,
    });
    expect(JSON.stringify(second.rounds)).not.toMatch(/Room A|Verify address/);
    const third = await runWork(db, id, { model });
    expect(calls).toEqual(["original", "check", "draft"]);
    expect(third.steps[1]?.output).toBe("Meet in Room A");
    expect(third.steps[1]?.reads).toHaveLength(1);
    expect(third.rounds?.[2]).toMatchObject({
      state: "done",
      generations: 1,
      decisions: 0,
      reused: 1,
      reads: 0,
    });
  });
  it("throws away a saved input when its source changes", async () => {
    const id = team(),
      { model, calls } = adapter();
    await runWork(db, id, { model }, { maxCalls: 2 });
    expect(db.workTeams.get(id)?.steps[1]?.checkpoint?.ready).toBe(true);
    const updated = reviseWork(db, id, "original", { text: "Room B" });
    expect(updated.steps[1]?.checkpoint).toBeUndefined();
    const done = await runWork(db, id, { model }, { maxCalls: 3 });
    expect(done.steps[1]?.output).toBe("Meet in Room B");
    expect(calls).toEqual(["original", "check", "original", "check", "draft"]);
  });
  it("caps concurrent dispatch before I/O and counts unsuccessful requests", async () => {
    db = Store.open(":memory:");
    const id = createWorkPlan(db, { goal: "Generate", steps: ["a", "b", "c", "d"].map(step) }).id;
    const complete = vi
      .fn(async () => {
        await Promise.resolve();
        return "OK";
      })
      .mockRejectedValueOnce(Error("offline"));
    const runtime = { model: { ref: "demo", complete } };
    await expect(runWork(db, id, runtime, { maxCalls: 0 })).rejects.toThrow();
    await expect(runWork(db, id, runtime, { maxCalls: 61 })).rejects.toThrow();
    const first = await runWork(db, id, runtime, { width: 4, maxCalls: 2 });
    expect(first.rounds?.[0]).toMatchObject({
      peak: 2,
      generations: 2,
      state: "limited",
      delivered: 1,
    });
    expect(complete).toHaveBeenCalledTimes(2);
    const final = await runWork(db, id, runtime, { width: 1, maxCalls: 3 });
    expect(final.rounds?.at(-1)).toMatchObject({ peak: 1, state: "done", reused: 1, delivered: 3 });
    expect(complete).toHaveBeenCalledTimes(5);
  });
  it("reports the logical call budget in chat and preserves it between launches", async () => {
    const id = team(),
      { model } = adapter();
    const start = await personalTeamCommand(db, `run ${id} --calls 2 --width 1`, "en", {
      model: () => model,
    });
    expect(start.text).toContain("2/2 model calls");
    expect(start.text).toContain(`/team resume ${id}`);
    const final = await personalTeamCommand(db, `resume ${id}`, "en", { model: () => model });
    expect(final.ok).toBe(true);
    expect(final.text).toContain("1/2 model calls");
    expect(final.text).toContain("Meet in Room A");
  });
});
