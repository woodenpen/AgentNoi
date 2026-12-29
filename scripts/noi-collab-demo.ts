/** End-to-end, no network. Only the language model and owner channel are scripted. */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setImmediate as nextTurn } from "node:timers/promises";
import { FakeChannel } from "../packages/channel-fake/src/index.ts";
import { localTime } from "../packages/core/src/calendar.ts";
import { FakeClock } from "../packages/core/src/clock.ts";
import { Herd } from "../packages/core/src/herd.ts";
import { Store } from "../packages/core/src/store.ts";
import type { TeamModel } from "../packages/core/src/team-model.ts";
import { createWorkPlan, type TextAssignment } from "../packages/core/src/work-plan.ts";

const json = process.argv.includes("--json");
const log = (text: string) => {
  if (!json) console.log(text);
};
const home = mkdtempSync(join(tmpdir(), "noi-collab-"));
const clock = new FakeClock(new Date(2026, 3, 16, 8, 0).toISOString());
const db = join(home, "run.db");
const oldRoom = "Room A";
const newRoom = "Room B";
let reviews = 0;
let selectors = 0;
const executed: string[] = [];
const model: TeamModel = {
  ref: "scripted/collaboration",
  complete: async (_rules, raw, signal, format) => {
    signal.throwIfAborted();
    if (format?.name === "future_review") {
      reviews++;
      const request = JSON.parse(raw) as { team: { steps: { key: string; result: string }[] } };
      assert.deepEqual(
        request.team.steps.map((s) => s.key),
        ["invite"],
      );
      const message = request.team.steps[0]?.result;
      assert(message?.includes(oldRoom));
      assert(!raw.includes("blue poster"));
      return JSON.stringify({
        action: "finish",
        text: `Reminder draft: ${message}`,
        reason: "Invitation received",
        next: "",
        minutes: 0,
      });
    }
    const task = JSON.parse(raw) as TextAssignment;
    const key = task.step.key;
    if (format?.name === "noi_context_choice") {
      selectors++;
      return JSON.stringify(
        key === "invite" && !task.evidence?.length
          ? { source: "venue", missing: "room" }
          : { source: "", missing: "" },
      );
    }
    executed.push(key);
    const prior = task.inputs.map((i) => i.output).join(" / ");
    switch (key) {
      case "time":
        return "Saturday at 14:00";
      case "venue": {
        const room =
          task.amendments?.at(-1)?.text ?? task.ownerAnswers?.at(-1)?.answer ?? task.context;
        return room ? `Location: ${room}` : "NEEDS_INPUT Which room was booked?";
      }
      case "poster":
        return "blue poster";
      case "invite": {
        const original = task.evidence?.find((s) => s.key === "venue")?.text;
        assert(original);
        return `Join us ${prior}. ${original}`;
      }
      case "pack":
        return `Final package: ${prior}`;
      default:
        throw Error("Unexpected step");
    }
  },
};
async function open() {
  const store = Store.open(db);
  const herd = new Herd({
    home,
    userHome: home,
    store,
    clock,
    channel: new FakeChannel("owner"),
    mode: "assist",
    profiles: [],
    binding: { channelId: "fake", ownerId: "owner", data: {} },
    teamModel: () => model,
    mailbox: { check: async () => ({ letters: [] }) },
  });
  await herd.start();
  return { store, herd };
}
let runtime = await open();
async function close() {
  await runtime.herd.stop();
  runtime.store.close();
}
function define(context = "") {
  const step = (key: string, task: string, needs: string[] = []) => ({
    key,
    task,
    needs,
    mode: "text" as const,
    deliverable: task,
  });
  return createWorkPlan(runtime.store, {
    goal: "Prepare an invitation and a poster for a book club.",
    context,
    steps: [
      step("time", "Confirm time"),
      step("venue", "Check the venue"),
      step("poster", "Design the poster"),
      {
        ...step("invite", "Write an invitation with the room and time", ["time"]),
        contextFrom: ["venue"],
      },
      step("pack", "Combine the invitation and poster", ["invite", "poster"]),
    ],
  }).id;
}
async function inspect(id: string, key?: string) {
  const { selected } = await runtime.herd.workBoard({ op: "inspect", id, ...(key ? { key } : {}) });
  assert(selected);
  return selected;
}
async function run(id: string, through?: string) {
  const { version } = await inspect(id);
  await runtime.herd.workBoard({ op: "run", id, version, ...(through ? { through } : {}) });
  for (let n = 0; n < 60; n++) {
    await nextTurn();
    const team = await inspect(id, through);
    if (!team.job && !team.active) return team;
  }
  throw Error("Team did not settle");
}
try {
  log("Scripted model and owner. Real team scheduler, delivery records and local clock.");
  const id = define();
  runtime.herd.treeView({
    op: "calendar",
    change: {
      op: "future",
      change: {
        op: "create",
        team: id,
        trigger: "delivery",
        step: "invite",
        goal: "Draft a short reminder from the invitation.",
        until: localTime(new Date(+clock.now() + 4 * 3600_000)),
        limit: 2,
      },
    },
  });
  const stopped = await run(id, "invite");
  assert.equal(stopped.phase, "asking");
  const waiting = await inspect(id, "venue");
  const code = waiting.detail.questionId;
  assert(code);
  assert(!executed.includes("poster"));
  await clock.advance(20 * 60_000);
  assert.equal(reviews, 0);
  const whileWaiting = reviews;
  log(
    "1. The invitation needs a room. The poster has not started. No follow-up calls in 20 simulated minutes.",
  );
  await close();
  runtime = await open();
  const still = await inspect(id, "venue");
  assert.equal(still.detail.questionId, code);
  await runtime.herd.workBoard({
    op: "answer",
    id,
    key: "venue",
    code,
    version: still.version,
    note: oldRoom,
  });
  assert.equal(reviews, 0);
  log("2. Reopened the saved profile and answered one question. No implicit team execution.");
  const invite = await run(id, "invite");
  assert.equal(invite.done, 3);
  assert.equal(invite.detail.reads[0]?.key, "venue");
  assert.equal(invite.detail.reads[0]?.valid, true);
  await nextTurn();
  assert.equal(reviews, 1);
  assert.equal(runtime.herd.treeView().calendar?.future.plans[0]?.phase, "finished");
  log("3. Invitation delivered. A single scoped follow-up ran without waiting for the poster.");
  const first = await run(id);
  assert.equal(first.phase, "done");
  const venue = await inspect(id, "venue");
  assert.deepEqual(venue.detail.affected, ["venue", "invite", "pack"]);
  assert.equal(first.detail.key, "pack");
  assert(first.detail.output?.includes(oldRoom));
  await runtime.herd.workBoard({
    op: "revise",
    id,
    version: venue.version,
    key: "venue",
    note: newRoom,
  });
  const stale = await inspect(id, "invite");
  assert.equal(stale.detail.reads[0]?.valid, false);
  assert.equal(stale.detail.reads[0]?.text, undefined);
  const start = executed.length;
  const updated = await run(id);
  const revised = executed.slice(start);
  assert.deepEqual(revised, ["venue", "invite", "pack"]);
  assert.equal(updated.phase, "done");
  assert.equal(updated.detail.key, "pack");
  assert(
    updated.detail.output?.includes("blue poster") &&
      updated.detail.output.includes("Saturday at 14:00"),
  );
  assert(updated.detail.output?.includes(newRoom) && !updated.detail.output?.includes(oldRoom));
  assert.equal(reviews, 1);
  log(`4. Venue changed. Reran ${revised.join(" → ")}. Reused time and poster.`);
  const coldStart = executed.length;
  const rebuilt = await run(define(newRoom));
  const cold = executed.length - coldStart;
  assert.equal(cold, 5);
  assert.equal(updated.detail.output, rebuilt.detail.output);
  log(
    "5. The final text matches a fresh run. Counts are worker executions, not latency or token savings.",
  );
  console.log(
    JSON.stringify({
      ok: true,
      mode: "scripted",
      steps: cold,
      recomputed: revised.length,
      reused: cold - revised.length,
      whileWaiting,
      followUps: reviews,
      selectorCallsAcrossRuns: selectors,
      sameOutput: updated.detail.output === rebuilt.detail.output,
      delivery: updated.detail.output,
    }),
  );
} finally {
  await close();
  rmSync(home, { recursive: true, force: true });
}
