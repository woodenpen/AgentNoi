import { expect, it } from "vitest";
import {
  connect,
  copySteps,
  descendants,
  emptyStep,
  exampleDraft,
  inspectDraft,
  without,
} from "../src/renderer/src/components/workDraft";
import type { Step } from "../src/renderer/src/components/workLayout";

it("allows one relationship per pair, catches indirect cycles, and cleans up deletions", () => {
  const d = exampleDraft.steps;
  const invite = d.find((s) => s.key === "invite");
  if (!invite) throw Error("example missing");
  expect(inspectDraft(d)).toMatchObject({
    invalid: false,
    unresolved: [],
    layers: [["time", "venue"], ["invite"]],
    final: ["invite"],
  });
  const step = connect(invite, "time", "contextFrom");
  expect(step.needs).toEqual([]);
  expect(step.contextFrom).toEqual(["venue", "time"]);
  const edit = d.map((s) => (s.key === "time" ? connect(s, "invite", "needs") : s));
  expect(inspectDraft(edit).invalid).toBe(true);
  const join = { ...emptyStep(d), task: "Join", needs: ["invite"] };
  expect([...descendants([...d, join], "time")]).toEqual(["invite", join.key]);
  const remaining = without(d, "venue");
  expect(remaining[1]?.contextFrom).toEqual([]);
  expect(inspectDraft(remaining).invalid).toBe(false);
  expect(emptyStep([...d, join]).key).not.toBe(join.key);
});
it("copies only instructions and topology into a draft", () => {
  const step: Step = {
    key: "abc",
    task: "Prepare",
    deliverable: "Summary",
    needs: ["s1"],
    extra: ["s2"],
    readKeys: ["s2"],
    state: "done",
    mode: "text",
    attempts: 2,
    question: false,
    level: 2,
    rank: 1,
    worker: "local",
    missing: [],
    terminal: true,
  };
  expect(copySteps([{ ...step, requireReview: true, reviewing: true }])[0]).toEqual({
    key: "abc",
    task: "Prepare",
    deliverable: "Summary",
    needs: ["s1"],
    contextFrom: ["s2"],
    requireReview: true,
  });
  const copy = copySteps([step]);
  expect(copy).toEqual([
    { key: "abc", task: "Prepare", deliverable: "Summary", needs: ["s1"], contextFrom: ["s2"] },
  ]);
  copy[0]?.needs.push("s3");
  expect(step.needs).toEqual(["s1"]);
});
