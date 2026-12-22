import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Store } from "../src/store.ts";
import { describeWork } from "../src/team-command.ts";
import type { TeamModel } from "../src/team-model.ts";
import {
  acceptDelivery,
  type EvidenceReader,
  evidenceReader,
  sourceRef,
} from "../src/work-context.ts";
import {
  createWorkPlan,
  type TextAssignment,
  type WorkPacket,
  type WorkRun,
  workPacket,
  workStatus,
} from "../src/work-plan.ts";
import { affectedSteps, reviseWork } from "../src/work-revision.ts";
import { recordOwnerDelivery, runWork } from "../src/work-team.ts";

const step = (key: string, needs: string[] = [], contextFrom: string[] = []) => ({
  key,
  task: `Handle ${key}`,
  deliverable: `Result for ${key}`,
  mode: "text" as const,
  needs,
  contextFrom,
});
const item = (r: WorkRun, key: string) => {
  const s = r.steps.find((s) => s.key === key);
  assert(s);
  return s;
};
type Request = TextAssignment;
const ready = JSON.stringify({ missing: "", source: "" });
const model = (answer: (p: Request, selecting: boolean) => string): TeamModel => ({
  ref: "fixture",
  complete: async (_system, user, _signal, format) =>
    answer(JSON.parse(user), format?.name === "noi_context_choice"),
});
const ask = (key: string, args: Record<string, unknown> = {}) =>
  JSON.stringify({ missing: "Detail needed", source: key, ...args });
let db: Store;
beforeEach(() => {
  db = Store.open(":memory:", { secrets: { SAMPLE_SECRET: "private-marker-value" } });
});
afterEach(() => db.close());

describe("E2E-NOI-CONTEXT", () => {
  it("recovers a fact omitted by an intermediate worker without broadcasting the delivery", async () => {
    const plan = createWorkPlan(db, {
      goal: "Draft the invitation.",
      steps: [step("notice"), step("time", ["notice"]), step("invite", ["time"]), step("other")],
    });
    const packets: Request[] = [];
    const result = await runWork(db, plan.id, {
      model: model((p, selecting) => {
        if (selecting && (p.step.key !== "invite" || p.evidence)) return ready;
        packets.push(p);
        if (p.step.key === "notice")
          return (
            'NOI_STATE {"facts":["Friday 15:00"],"open":["Host pending."]}\nFriday 15:00. Host pending. private-marker-value ' +
            "x".repeat(4000) +
            " Meeting format: online only. private-marker-value"
          );
        if (p.step.key === "other") return "Unrelated branch.";
        if (p.step.key === "time") return "Friday 15:00";
        if (selecting) return ask("notice", { query: "Meeting format", offset: 0 });
        return p.evidence?.[0]?.text.includes("online only")
          ? "Friday 15:00 online"
          : "NEEDS_INPUT Format?";
      }),
    });
    expect(workStatus(result)).toBe("delivered");
    expect(JSON.stringify(result)).not.toContain("private-marker-value");
    expect(item(result, "notice").output).toContain("online only");
    expect(item(result, "notice").output).not.toContain("NOI_STATE");
    expect(packets.find((p) => p.step.key === "time")?.inputs).toEqual([
      { key: "notice", output: "Friday 15:00", open: ["Host pending."], partial: true },
    ]);
    const invites = packets.filter((p) => p.step.key === "invite");
    expect(invites).toHaveLength(2);
    expect(invites[0]?.inputs).toEqual([{ key: "time", output: "Friday 15:00" }]);
    expect(invites[0]?.sources).toEqual([{ key: "notice", subject: "Result for notice" }]);
    expect(invites[1]?.sources).toBeUndefined();
    expect(JSON.stringify(invites[0])).not.toContain("online only");
    expect(invites[1]?.evidence?.[0]?.text).toContain("online only");
    expect(invites[1]?.evidence?.[0]?.text).toContain("«redacted»");
    expect(JSON.stringify(packets)).not.toContain("private-marker-value");
    const invite = item(result, "invite");
    expect(invite).toMatchObject({ attempts: 1, output: "Friday 15:00 online" });
    expect(invite.reads).toHaveLength(1);
    const read = invite.reads?.[0];
    assert(read);
    expect(read.start).toBeGreaterThan(3000);
    expect(describeWork(result, "en", "invite")).toContain(
      `${read.ref} [${read.start}, ${read.end})`,
    );
    expect(db.workTeams.get(plan.id)?.steps[2]?.reads).toEqual(invite.reads);
    expect(JSON.stringify(invite.reads)).not.toContain("Meeting format");
  });

  it("persists actual side reads across restarts, invalidates their consumers and keeps unread branches", async () => {
    const dir = mkdtempSync(join(tmpdir(), "noi-context-"));
    const path = join(dir, "state.db");
    let store = Store.open(path);
    try {
      const plan = createWorkPlan(store, {
        goal: "Prepare the handover",
        steps: [
          step("use", [], ["rates"]),
          step("keep", [], ["rates"]),
          step("final", ["use"]),
          step("rates"),
        ],
      });
      let read = true;
      const rt = {
        model: model((p, selecting) => {
          if (selecting) return p.step.key === "use" && read ? ask("rates") : ready;
          if (p.step.key === "use" && read) return p.evidence?.[0]?.text ?? "";
          if (p.step.key === "rates") return "Flat rate";
          return "OK";
        }),
      };
      const first = await runWork(store, plan.id, rt);
      expect(workStatus(first)).toBe("delivered");
      const old = sourceRef(first, item(first, "rates"));
      store.close();
      store = Store.open(path);
      const changed = reviseWork(store, plan.id, "rates", { text: "Confirm the price." });
      expect(changed.steps.map((s) => s.state)).toEqual(["pending", "done", "pending", "pending"]);
      expect(item(changed, "use").handoff).toBeUndefined();
      expect(item(changed, "use").output).toBeUndefined();
      read = false;
      const again = await runWork(store, plan.id, rt);
      expect(again.steps.map((s) => s.attempts)).toEqual([2, 1, 2, 2]);
      expect(sourceRef(again, item(again, "rates"))).not.toEqual(old);
      expect([...affectedSteps(again, "rates")]).toEqual(["rates"]);
      const use = item(again, "use");
      use.state = "running";
      const lookup = evidenceReader(
        again,
        use,
        workPacket(again, use),
        new AbortController().signal,
        () => {},
      );
      expect(() => lookup({ ref: old })).toThrow(/outdated/);
    } finally {
      store.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("a failed search also depends on that revision and does not invent a match", async () => {
    const plan = createWorkPlan(db, { goal: "Check", steps: [step("a"), step("b", [], ["a"])] });
    const result = await runWork(db, plan.id, {
      model: model((p, selecting) => {
        if (p.step.key === "a") return "No venue".repeat(500);
        if (selecting) return p.evidence ? ready : ask("a", { query: "Room 1", offset: 0 });
        assert(p.evidence);
        return p.evidence[0]?.text ? "Found" : "NEEDS_INPUT Missing room";
      }),
    });
    expect(item(result, "b")).toMatchObject({
      state: "blocked",
      problem: "Missing room",
      reads: [{ key: "a", start: 0, end: 0 }],
    });
    expect([...affectedSteps(result, "a")]).toEqual(["a", "b"]);
  });

  it("resolves each selected source on the host and retires a fully paged source", async () => {
    const plan = createWorkPlan(db, {
      goal: "Check availability",
      steps: [step("venue"), step("hours"), step("check", ["venue"], ["hours"])],
    });
    const offers: string[][] = [];
    const body = "a".repeat(3600);
    const run = await runWork(db, plan.id, {
      model: model((p, selecting) => {
        if (p.step.key === "venue") return body;
        if (p.step.key === "hours") return "Open Friday";
        if (!selecting) return p.evidence?.map((page) => page.text).join("") ?? "";
        offers.push((p.sources ?? []).map((s) => s.key));
        if (!p.evidence) return ask("venue", { query: "", offset: 0 });
        const next = p.evidence.at(-1)?.next;
        if (next !== undefined) return ask("venue", { query: "", offset: next });
        return ask("hours");
      }),
    });
    expect(offers).toEqual([["venue", "hours"], ["venue", "hours"], ["hours"]]);
    expect(item(run, "check").output).toBe(`${body}Open Friday`);
    expect(item(run, "check").reads?.map((r) => [r.key, r.start, r.end])).toEqual([
      ["venue", 0, 3200],
      ["venue", 3200, 3600],
      ["hours", 0, 11],
    ]);
  });

  it("rejects forged choices without materializing an invalid request or delivery", async () => {
    for (const reply of [
      "{bad payload",
      ask("unlisted"),
      ask("left", { path: "hidden.txt" }),
      ask("left", { missing: "" }),
      JSON.stringify({ source: "", missing: "No address" }),
    ]) {
      const plan = createWorkPlan(db, {
        goal: "Check",
        steps: [step("left"), step("unlisted"), step("use", [], ["left"])],
      });
      const run = await runWork(db, plan.id, {
        model: model((_p, selecting) => (selecting ? reply : "Source")),
      });
      const use = item(run, "use");
      expect(use.state).toBe("blocked");
      expect(use.reads).toBeUndefined();
      expect(use.output).toBeUndefined();
      expect(use.problem).not.toContain("bad payload");
    }
  });

  it("skips selection when short direct inputs are already complete", async () => {
    const plan = createWorkPlan(db, { goal: "test", steps: [step("a"), step("b", ["a"])] });
    const calls: string[] = [];
    const done = await runWork(db, plan.id, {
      model: model((p, selecting) => {
        calls.push(selecting ? "select" : p.step.key);
        return "Done";
      }),
    });
    expect(workStatus(done)).toBe("delivered");
    expect(calls).toEqual(["a", "b"]);
    expect(item(done, "b").reads).toBeUndefined();
  });

  it("rejects missing, duplicate and cyclic context sources before dispatch", () => {
    for (const steps of [
      [step("a", [], ["missing"])],
      [step("a", [], ["a"])],
      [step("a", [], ["b"]), step("b", ["a"])],
      [step("a", ["b"], ["b"]), step("b")],
      [step("a", [], ["b", "b"]), step("b")],
    ])
      expect(() => createWorkPlan(db, { goal: "test", steps })).toThrow();
  });

  it("blocks fabricated handoff quotes and never accepts a control message as a delivery", async () => {
    for (const reply of [
      'NOI_STATE {"facts":["approved"]}\nWaiting for review.',
      'NOI_STATE {"facts":["waiting"],"open":["invented"]}\nStill waiting.',
      'NOI_STATE {"facts":["Help"]}\nNEEDS_INPUT Help',
      "NEEDS_CONTEXT invalid",
      "NEEDS_CONTEXT null",
    ]) {
      const plan = createWorkPlan(db, { goal: "test", steps: [step("a"), step("b", ["a"])] });
      const result = await runWork(db, plan.id, { model: model(() => reply) });
      expect(result.steps.map((s) => s.state)).toEqual(["blocked", "pending"]);
      expect(result.steps[0]?.output).toBeUndefined();
    }
  });

  it("limits repeated model requests even when they never result in a final answer", async () => {
    for (const duplicate of [true, false]) {
      let count = 0;
      const plan = createWorkPlan(db, { goal: "test", steps: [step("a"), step("b", ["a"])] });
      const result = await runWork(db, plan.id, {
        model: model((_p, selecting) => {
          if (_p.step.key === "a") return "source material".repeat(400);
          if (!selecting) return "NEEDS_INPUT Reached the budget";
          count++;
          return ask("a", { query: "", offset: duplicate ? 0 : count });
        }),
      });
      expect(count).toBe(duplicate ? 2 : 4);
      expect(item(result, "b").problem).toMatch(duplicate ? /Duplicate/ : /budget/);
      expect(item(result, "b").reads).toHaveLength(duplicate ? 1 : 4);
    }
  });
});

function active() {
  const run = createWorkPlan(db, {
    goal: "test",
    steps: [step("private"), step("first", [], ["private"]), step("second", ["first"])],
  });
  const source = item(run, "first");
  acceptDelivery(item(run, "private"), 0, "private");
  acceptDelivery(source, 0, `${"a".repeat(3199)}🚲${"b".repeat(3600)}`);
  const consumer = item(run, "second");
  consumer.state = "running";
  const packet = workPacket(run, consumer);
  const stop = new AbortController();
  const reader = (save = () => {}) => evidenceReader(run, consumer, packet, stop.signal, save);
  return { run, reader, source, consumer, ref: sourceRef(run, source), stop };
}

it("keeps surrogate pairs intact and can page through older plans without a handoff", () => {
  const { run, reader, source, consumer, ref } = active();
  delete source.handoff;
  const packet = workPacket(run, consumer);
  expect(packet.inputs[0]?.output.length).toBeLessThanOrEqual(640);
  expect(packet.inputs[0]?.partial).toBe(true);
  const read = reader();
  const first = read({ ref });
  expect(first.next).toBe(3199);
  const second = read({ ref, offset: first.next });
  expect(second.text.startsWith("🚲")).toBe(true);
  const third = read({ ref, offset: second.next });
  expect(first.text + second.text + third.text).toEqual(source.output);
  expect(third.next).toBeUndefined();
  expect(() => read({ ref, offset: 3200 })).toThrow(/offset/);
});

it("denies unrelated sources, indirect side access, invalid requests and closed attempts", () => {
  const { run, reader, source, consumer, ref, stop } = active();
  const foreign = sourceRef({ ...run, id: "different-team" }, source);
  const hidden = sourceRef(run, item(run, "private"));
  for (const request of [
    { ref: foreign },
    { ref: hidden },
    { ref, path: "file" },
    { ref, offset: -1 },
    { ref, query: " " },
    { ref, query: "x".repeat(121) },
  ])
    expect(() => reader()(request)).toThrow();
  const read = reader();
  consumer.attempts++;
  expect(() => read({ ref })).toThrow(/expired/);
  expect(() =>
    reader(() => {
      throw new Error("Lost lease");
    })({ ref }),
  ).toThrow(/lease/);
  source.output = "different";
  expect(() => reader()({ ref })).toThrow(/outdated/);
  stop.abort();
  expect(() => reader()({ ref })).toThrow();
});

it("returns the saved file receipt without trying to read the project file", () => {
  const { run, reader, source } = active();
  source.receipts = [{ path: "notice.txt", bytes: 42 }];
  const consumer = item(run, "second");
  const read = evidenceReader(
    run,
    consumer,
    workPacket(run, consumer),
    new AbortController().signal,
    () => {},
  );
  expect(read({ ref: sourceRef(run, source) }).files).toEqual(source.receipts);
  expect(() => reader()({ ref: sourceRef(run, source) })).toThrow(/outdated/);
});

it("passes owner provenance through lookup and never auto-replays a revised action", async () => {
  const plan = createWorkPlan(db, {
    goal: "test",
    steps: [
      { ...step("check"), mode: "agent" },
      { ...step("use", [], ["check"]), mode: "agent" },
    ],
  });
  let attempts = 0;
  let saved: ReturnType<EvidenceReader> | undefined;
  const rt = {
    profiles: ["mock"],
    agent: async (
      _profile: string,
      _dir: string | undefined,
      p: WorkPacket,
      _signal: AbortSignal,
      _onChild: (id: string) => void,
      read: EvidenceReader,
    ) => {
      attempts++;
      if (p.step.key === "check") throw Error("Interrupted");
      saved = read({ ref: p.sources?.[0]?.ref });
      return "Done";
    },
  };
  await runWork(db, plan.id, rt, { profile: "mock" });
  recordOwnerDelivery(db, plan.id, "check", "Confirmed result");
  const result = await runWork(db, plan.id, rt);
  expect(workStatus(result)).toBe("delivered");
  expect(saved).toMatchObject({ verifiedBy: "owner", text: "Confirmed result" });
  reviseWork(db, plan.id, "check", { text: "Check again" });
  expect((await runWork(db, plan.id, rt)).steps.map((s) => s.state)).toEqual([
    "blocked",
    "blocked",
  ]);
  expect(attempts).toBe(2);
  expect(() => recordOwnerDelivery(db, plan.id, "use", "updated")).toThrow(/prerequisites/);
});

it("keeps full direct inputs when a worker lacks a gateway, with no extra sources", async () => {
  const plan = createWorkPlan(db, {
    goal: "test",
    steps: [step("a"), step("b"), { ...step("use", ["a"], ["b"]), mode: "agent" }],
  });
  let seen: WorkPacket | undefined;
  const body = "long result ".repeat(200);
  const r = await runWork(
    db,
    plan.id,
    {
      model: model(() => body),
      profiles: ["fixture"],
      canReadEvidence: () => false,
      agent: async (_profile, _dir, packet) => {
        seen = packet;
        return "ok";
      },
    },
    { profile: "fixture" },
  );
  expect(workStatus(r)).toBe("delivered");
  expect(seen?.inputs).toEqual([{ key: "a", output: body.trim() }]);
  expect(seen?.sources).toBeUndefined();
});
