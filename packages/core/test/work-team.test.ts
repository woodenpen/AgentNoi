import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, expect, it } from "vitest";
import { Store } from "../src/store.ts";
import { describeWork, personalTeamCommand } from "../src/team-command.ts";
import type { TeamModel } from "../src/team-model.ts";
import {
  createWorkPlan,
  proposeWork,
  type WorkDefinition,
  type WorkPacket,
  workStatus,
} from "../src/work-plan.ts";
import { recordOwnerDelivery, runWork } from "../src/work-team.ts";

const dbs: Store[] = [];
const store = () => {
  const db = Store.open(":memory:");
  dbs.push(db);
  return db;
};
afterEach(() => {
  while (dbs.length) dbs.pop()?.close();
});
const step = (
  key: string,
  needs: string[] = [],
  mode: WorkDefinition["steps"][number]["mode"] = "text",
) => ({ key, task: `Perform ${key}`, deliverable: `Output for ${key}`, needs, mode });
const definition = (...steps: WorkDefinition["steps"]): WorkDefinition => ({
  goal: "Prepare the launch",
  context: "Owner constraints",
  steps,
});
it("checks the declared project artifact on disk even when a worker says it wrote the file", async () => {
  const db = store(),
    dir = mkdtempSync(join(tmpdir(), "noi-file-check-"));
  try {
    const final = { ...step("generate", [], "project"), files: ["summary.md"] };
    expect(() => createWorkPlan(db, definition({ ...final, files: ["../outside.md"] }))).toThrow(
      /relative/,
    );
    const job = createWorkPlan(db, definition(final, step("hand", ["generate"])));
    const opts = {
      profiles: ["fixture"],
      agent: async () => "I saved the report.",
      model: text((p) => JSON.stringify(p.inputs[0]?.files)),
    };
    const blocked = await runWork(db, job.id, opts, { profile: "fixture", dir });
    expect(workStatus(blocked)).toBe("blocked");
    expect(blocked.steps[1]?.attempts).toBe(0);
    expect(() => recordOwnerDelivery(db, job.id, "generate", "done")).toThrow(/verify/);
    writeFileSync(join(dir, "summary.md"), "abc");
    recordOwnerDelivery(db, job.id, "generate", "owner checked");
    const completed = await runWork(db, job.id, opts);
    expect(completed.steps[1]?.output).toBe('[{"path":"summary.md","bytes":3}]');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
it("requires an action for a declared file even if the planner proposes text only", async () => {
  const db = store();
  const model: TeamModel = {
    ref: "simple",
    complete: async () =>
      JSON.stringify({
        steps: [{ task: "Prepare content", deliverable: "Draft", mode: "text", needs: [] }],
      }),
  };
  const planned = await personalTeamCommand(db, "do --file final.md -- Write a brief", "en", {
    model: () => model,
  });
  expect(planned.ok).toBe(true);
  const r = db.workTeams.recent()[0];
  expect(r?.settings).toBeUndefined();
  expect(r?.steps.at(-1)).toMatchObject({
    mode: "project",
    files: ["final.md"],
    needs: ["step-1"],
  });
});
const text = (fn: (p: WorkPacket) => string | Promise<string>): TeamModel => ({
  ref: "test/model",
  complete: async (_sys, raw, _signal, format) =>
    format?.name === "noi_context_choice"
      ? '{"missing":"","source":""}'
      : fn(JSON.parse(raw) as WorkPacket),
});
it("rejects an invalid graph before saving; accepts forward references, multiple terminals and single-step goals", () => {
  const db = store();
  for (const s of [
    [step("a", ["b"]), step("b", ["a"])],
    [step("a", ["missing"])],
    [step("a"), step("a")],
    [step("a", ["a"])],
    [step("a"), step("b", ["a", "a"])],
  ])
    expect(() => createWorkPlan(db, definition(...s))).toThrow();
  expect(db.workTeams.recent()).toEqual([]);
  for (const list of [[step("end", ["start"]), step("unrelated"), step("start")], [step("solo")]])
    expect(createWorkPlan(db, definition(...list)).steps).toHaveLength(list.length);
});
it("uses owner facts before there are upstream inputs and stops on a real gap", async () => {
  const db = store();
  const plan = (context: string) =>
    createWorkPlan(db, {
      goal: "The event needs 18 cups. Find the shortfall and draft a note.",
      context,
      steps: [step("count"), step("note", ["count"])],
    });
  const prompts: string[] = [];
  const model: TeamModel = {
    ref: "local",
    complete: async (system, body) => {
      const packet = JSON.parse(body) as WorkPacket;
      prompts.push(system);
      if (packet.step.key === "count") {
        expect(packet.inputs).toEqual([]);
        expect(packet.goal).toContain("18 cups");
        if (!packet.context) return "NEEDS_INPUT How many cups are available?";
        return "7 cups";
      }
      return `Buy ${packet.inputs[0]?.output}.`;
    },
  };
  const run = await runWork(db, plan("11 available").id, { model }, {});
  expect(prompts[0]).toContain("goal and context");
  expect(prompts[0]).not.toContain("inputs[].output");
  expect(prompts[1]).toContain("inputs[].output");
  expect(run.steps[1]?.output).toBe("Buy 7 cups.");
  const blocked = await runWork(db, plan("").id, { model }, {});
  expect(blocked.steps[0]).toMatchObject({
    state: "blocked",
    problem: "How many cups are available?",
  });
  expect(blocked.steps[1]?.attempts).toBe(0);
});

it("prefers the longest ready chain, backfills a slot and passes only declared predecessor outputs", async () => {
  const db = store(),
    seen: WorkPacket[] = [];
  let free = () => {};
  const waiting = new Promise<void>((resolve) => {
    free = resolve;
  });
  const run = createWorkPlan(
    db,
    definition(
      step("spare"),
      step("slow"),
      step("root"),
      step("mid", ["root"]),
      step("finish", ["mid"]),
    ),
  );
  const model = text(async (packet) => {
    seen.push(packet);
    if (packet.step.key === "root") await waiting;
    if (packet.step.key === "slow") free();
    return `private-${packet.step.key}`;
  });
  const done = await runWork(db, run.id, { model }, { width: 2 });
  expect(seen[0]?.step.key).toBe("root");
  expect(seen.find((p) => p.step.key === "mid")?.inputs).toEqual([
    { key: "root", output: "private-root" },
  ]);
  expect(seen.find((p) => p.step.key === "finish")?.inputs).toEqual([
    { key: "mid", output: "private-mid" },
  ]);
  expect(seen.every((p) => p.context === "Owner constraints")).toBe(true);
  expect(workStatus(done)).toBe("delivered");
  const count = seen.length;
  await runWork(db, run.id, { model });
  expect(seen).toHaveLength(count);
});
it("serializes project workers in one folder while independent scratch workers can overlap", async () => {
  const db = store();
  const r = createWorkPlan(
    db,
    definition(
      step("editone", [], "project"),
      step("edittwo", [], "project"),
      step("scratch", [], "agent"),
    ),
  );
  let concurrent = 0,
    overlap = false,
    project = 0,
    peakProject = 0;
  const done = await runWork(
    db,
    r.id,
    {
      profiles: ["pi"],
      agent: async (_p, dir, p, _signal, child) => {
        child(p.step.key);
        concurrent++;
        if (concurrent > 1) overlap = true;
        if (dir) {
          project++;
          peakProject = Math.max(peakProject, project);
        }
        await new Promise((res) => setTimeout(res, 15));
        concurrent--;
        if (dir) project--;
        return p.step.key;
      },
    },
    { profile: "pi", dir: "example", width: 3 },
  );
  expect(overlap).toBe(true);
  expect(peakProject).toBe(1);
  expect(workStatus(done)).toBe("delivered");
  expect(done.steps.map((s) => s.child)).toEqual(["editone", "edittwo", "scratch"]);
});
it("refuses a duplicate coordinator and resumes after the owner verifies an uncertain side effect", async () => {
  const db = store(),
    r = createWorkPlan(
      db,
      definition(step("writefile", [], "agent"), step("check", ["writefile"])),
    );
  let launches = 0,
    release = () => {},
    entered = () => {};
  const arrived = new Promise<void>((r) => {
    entered = r;
  });
  const gate = new Promise<void>((r) => {
    release = r;
  });
  const rt = {
    model: text((p) => p.inputs[0]?.output ?? ""),
    profiles: ["worker"],
    agent: async () => {
      launches++;
      entered();
      await gate;
      throw new Error("disconnected after write");
    },
  };
  const pending = runWork(db, r.id, rt, { profile: "worker" });
  await arrived;
  await expect(runWork(db, r.id, rt)).rejects.toThrow(/coordinator/);
  expect(() => recordOwnerDelivery(db, r.id, "writefile", "x")).toThrow(/active/);
  release();
  expect(workStatus(await pending)).toBe("blocked");
  await runWork(db, r.id, rt);
  expect(launches).toBe(1);
  const delivery = await personalTeamCommand(
    db,
    `resolve ${r.id} writefile verified from disk`,
    "en",
  );
  expect(delivery.ok).toBe(true);
  const done = await runWork(db, r.id, { model: rt.model });
  expect(done.steps[1]?.output).toBe("verified from disk");
  expect(launches).toBe(1);
  expect(describeWork(done, "en", "writefile")).toContain("supplied by the owner");
});
it("keeps completed work across reopen and retries an explicitly selected failed ACP step exactly once", async () => {
  const dir = mkdtempSync(join(tmpdir(), "noi-work-store-"));
  const file = join(dir, "herd.db");
  let db = Store.open(file);
  try {
    db.close();
    const raw = new DatabaseSync(file);
    raw.exec("DROP TABLE noi_work_teams; UPDATE schema_version SET version=21");
    raw.close();
    db = Store.open(file);
    const r = createWorkPlan(db, definition(step("first"), step("action", ["first"], "agent")));
    let first = 0,
      tries = 0;
    const model = text(() => String(++first));
    const rt = {
      model,
      profiles: ["worker"],
      agent: async () => {
        if (++tries === 1) throw new Error("worker failed");
        return "done";
      },
    };
    expect(workStatus(await runWork(db, r.id, rt, { profile: "worker" }))).toBe("blocked");
    db.close();
    db = Store.open(file);
    const out = await runWork(db, r.id, rt, { retry: "action" });
    expect(out.steps.map((s) => s.attempts)).toEqual([1, 2]);
    expect(first).toBe(1);
    expect(workStatus(out)).toBe("delivered");
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
it("plans arbitrary owner goals and can recover from invalid dependency pointers using ordered phases", async () => {
  const db = store();
  const goal = "Arrange childcare and grocery delivery";
  const names: string[] = [];
  const m: TeamModel = {
    ref: "planner",
    complete: async (_s, input, _signal, format) => {
      assert(format);
      names.push(format.name);
      if (format.name === "noi_goal_scope")
        return JSON.stringify({ needsAction: false, needsFolder: false });
      expect(JSON.parse(input).goal).toBe(goal);
      const fields = { task: "Find availability", mode: "text", deliverable: "Options" };
      return JSON.stringify(
        format.name === "noi_work_plan"
          ? { steps: [{ ...fields, needs: [1] }] }
          : {
              phases: [
                { steps: [fields, fields] },
                { steps: [{ ...fields, task: "Prepare the schedule" }] },
              ],
            },
      );
    },
  };
  const plan = await proposeWork(db, goal, m, new AbortController().signal, {
    agent: false,
    project: false,
  });
  expect(names).toEqual(["noi_goal_scope", "noi_work_plan", "noi_work_phases"]);
  expect(plan.steps.map((s) => s.needs)).toEqual([[], [], ["step-1", "step-2"]]);
  expect(db.workTeams.recent()).toHaveLength(1);
  const noTools = createWorkPlan(db, definition(step("file", [], "project")));
  expect((await personalTeamCommand(db, `run ${noTools.id}`, "en")).ok).toBe(false);
  expect(db.workTeams.get(noTools.id)?.steps[0]?.attempts).toBe(0);
});
