import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Store } from "../src/store.ts";
import { describeWork, personalTeamCommand } from "../src/team-command.ts";
import type { TeamModel } from "../src/team-model.ts";
import { createWorkPlan, type WorkPacket, workStatus } from "../src/work-plan.ts";
import { answerWorkInput } from "../src/work-questions.ts";
import { reviseWork } from "../src/work-revision.ts";
import { recordOwnerDelivery, runWork } from "../src/work-team.ts";

const fixture = "synthetic-secret-long-8216";
const fakeCredential = "test-synthetic-credential";
let home: string | undefined;
let store: Store;
const start = (disk = false) => {
  if (disk) home ??= mkdtempSync(join(tmpdir(), "noi-questions-"));
  store = Store.open(home ? join(home, "test.db") : ":memory:", {
    secrets: { SAMPLE_SECRET: fixture },
  });
  return store;
};
afterEach(() => {
  store?.close();
  if (home) rmSync(home, { recursive: true, force: true });
  home = undefined;
});
const step = (key: string, needs: string[] = []) => ({
  key,
  task: key,
  deliverable: `Result for ${key}`,
  mode: "text",
  needs,
});
const create = () =>
  createWorkPlan(store, {
    goal: "Send the owner a draft agenda",
    steps: [step("time"), step("venue"), step("theme"), step("note", ["time", "venue", "theme"])],
  });
const worker = (seen: WorkPacket[]): TeamModel => ({
  ref: "test",
  complete: async (_system, body) => {
    const p = JSON.parse(body) as WorkPacket;
    seen.push(p);
    const key = p.step.key;
    if (key === "theme") return "Book club";
    if (key === "note") return p.inputs.map((i) => i.output).join(" / ");
    if (p.ownerAnswers?.length) return key === "time" ? "Monday" : "Room 7";
    return `NEEDS_INPUT Which ${key}?`;
  },
});
function codeFor(key: string) {
  const code = store.openWorkInputs().find((r) => r.step === key)?.code;
  if (!code) throw Error("missing question");
  return code;
}
describe("E2E-NOI-QUESTIONS", () => {
  it.each(["NEEDS_INPUT：", "NEEDS_INPUT", "**NEEDS_INPUT** ", "[NEEDS_INPUT] "])(
    "accepts a leading %s marker from a Chinese worker",
    async (prefix) => {
      start();
      const { id } = createWorkPlan(store, { goal: "Confirm venue", steps: [step("venue")] });
      const run = await runWork(store, id, {
        model: { ref: "test", complete: async () => `${prefix}在哪个房间？` },
      });
      expect(run.steps[0]?.problem).toBe("在哪个房间？");
      expect(codeFor("venue")).toMatch(/^t[0-9a-f]{8}$/);
      expect(run.steps[0]?.output).toBeUndefined();
    },
  );
  it("validates structured text replies and never promotes a missing fact or malformed object to delivery", async () => {
    start();
    const replies = [
      '{"kind":"ask","text":"房间号是什么？"}',
      '{"kind":"deliver","text":"Room 7"}',
      '{"kind":"ask","text":"ok","sideEffect":true}',
      "Which room?",
      '{"kind":"deploy","text":"done"}',
      '{"kind":"deliver","text":""}',
    ];
    const model: TeamModel = {
      ref: "json",
      workResponse: "structured",
      complete: async (_s, _p, _sig, fmt) => {
        expect(fmt?.name).toBe("noi_step_reply");
        return replies.shift() ?? "";
      },
    };
    const { id } = createWorkPlan(store, { goal: "Confirm venue", steps: [step("venue")] });
    const blocked = await runWork(store, id, { model });
    expect(blocked.steps[0]?.problem).toBe("房间号是什么？");
    answerWorkInput(store, codeFor("venue"), "Room 7");
    expect((await runWork(store, id, { model })).steps[0]?.output).toBe("Room 7");
    for (let i = 0; i < 4; i++) {
      const bad = createWorkPlan(store, { goal: "Test invalid", steps: [step("venue")] });
      const run = await runWork(store, bad.id, { model });
      expect(run.steps[0]?.state).toBe("blocked");
      expect(run.steps[0]?.output).toBeUndefined();
      expect(run.steps[0]?.questionId).toBeUndefined();
    }
  });
  it("keeps control words inside user-facing prose as ordinary text", async () => {
    start();
    const { id } = createWorkPlan(store, { goal: "Explain a protocol", steps: [step("explain")] });
    const text = "The protocol uses NEEDS_INPUT：when facts are missing.";
    const run = await runWork(store, id, { model: { ref: "test", complete: async () => text } });
    expect(run.steps[0]?.output).toBe(text);
    expect(store.openWorkInputs()).toEqual([]);
  });
  it("lets siblings deliver, persists questions, and resumes only the answered branch and its join", async () => {
    start(true);
    const seen: WorkPacket[] = [];
    const model = worker(seen);
    const { id } = create();
    const blocked = await runWork(store, id, { model });
    expect(blocked.steps.map((s) => s.state)).toEqual(["blocked", "blocked", "done", "pending"]);
    const when = codeFor("time"),
      where = codeFor("venue");
    expect(describeWork(blocked, "zh-CN")).toContain(`/team answer ${where}`);
    store.close();
    start(true);
    const pending = await personalTeamCommand(store, "pending", "en");
    expect(pending.text).toContain(when);
    expect(pending.text).toContain(where);
    await runWork(store, id, { model });
    expect(seen.length).toBe(3);
    await expect(runWork(store, id, { model }, { retry: "time" })).rejects.toThrow(/answer/);
    const saved = await personalTeamCommand(
      store,
      `answer ${where} Private note: West side ${fixture} API_KEY=${fakeCredential}`,
      "en",
    );
    expect(saved.text).toContain(`/team resume ${id}`);
    expect(saved.text).not.toContain(fixture);
    expect(JSON.stringify(store.workTeams.get(id))).not.toContain(fixture);
    expect(JSON.stringify(store.workTeams.get(id))).not.toContain(fakeCredential);
    expect(seen).toHaveLength(3);
    expect(() => answerWorkInput(store, where, "replay")).toThrow();
    const part = await runWork(store, id, { model });
    expect(part.steps.map((s) => s.attempts)).toEqual([1, 2, 1, 0]);
    expect(seen.at(-1)?.ownerAnswers?.[0]?.answer).toContain("West side");
    answerWorkInput(store, when.toUpperCase(), "Monday");
    const done = await runWork(store, id, { model });
    expect(workStatus(done)).toBe("delivered");
    expect(done.steps.at(-1)?.output).toBe("Monday / Room 7 / Book club");
    expect(done.steps.map((s) => s.attempts)).toEqual([2, 2, 1, 1]);
    expect(JSON.stringify(seen.filter((p) => p.step.key !== "venue"))).not.toContain("West side");
    expect(store.openWorkInputs()).toHaveLength(0);
  });
  it("retires codes on amendment, manual delivery, or deletion, even outside the recent list", async () => {
    start();
    const { id } = create();
    await runWork(store, id, { model: worker([]) });
    const when = codeFor("time"),
      where = codeFor("venue");
    for (let i = 0; i < 24; i++) create();
    expect(store.workTeams.recent().some((r) => r.id === id)).toBe(false);
    expect(store.openWorkInputs(when)[0]?.id).toBe(id);
    reviseWork(store, id, "time", { text: "Use Thursday" });
    expect(() => answerWorkInput(store, when, "Monday")).toThrow();
    recordOwnerDelivery(store, id, "venue", "Room 5");
    expect(() => answerWorkInput(store, where, "Room 6")).toThrow();
    const other = create();
    await runWork(store, other.id, { model: worker([]) });
    const next = codeFor("time");
    expect(store.workTeams.forget(other.id, Date.now())).toBe(true);
    expect(() => answerWorkInput(store, next, "Monday")).toThrow();
  });
  it("does not turn a transport error into a question or let an answer launch an external step", async () => {
    start();
    const { id } = createWorkPlan(store, {
      goal: "Prepare handout",
      steps: [step("time"), { ...step("write", ["time"]), mode: "agent" }],
    });
    const model: TeamModel = {
      ref: "test",
      complete: vi
        .fn()
        .mockRejectedValueOnce(new Error("NEEDS_INPUT fake exception"))
        .mockResolvedValue("NEEDS_INPUT Which time?"),
    };
    const agent = vi.fn(async () => "file");
    const runtime = { model, agent, profiles: ["demo"] };
    await runWork(store, id, runtime, { profile: "demo" });
    expect(store.openWorkInputs()).toEqual([]);
    await runWork(store, id, runtime);
    const code = codeFor("time");
    expect(store.workTeams.claim(id, "occupied", Date.now(), 30000)).toBe(true);
    expect(() => answerWorkInput(store, code, "Friday")).toThrow();
    store.workTeams.release(id, "occupied");
    expect(() => answerWorkInput(store, code, "  ")).toThrow();
    expect(() => answerWorkInput(store, code, "a".repeat(1201))).toThrow();
    answerWorkInput(store, code, "Friday");
    expect(agent).not.toHaveBeenCalled();
    expect(store.workTeams.get(id)?.steps.map((s) => s.state)).toEqual(["pending", "pending"]);
  });
});
