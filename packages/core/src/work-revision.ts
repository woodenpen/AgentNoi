import { randomUUID } from "node:crypto";
import type { Store } from "./store.ts";
import { acceptDelivery, prerequisites } from "./work-context.ts";
import { checkWorkVersion, noteWork } from "./work-dispatch.ts";
import type { WorkAmendment, WorkRun } from "./work-plan.ts";

/** Includes the changed step and all consumers, including joins and forward references. */
export function affectedSteps(run: WorkRun, start: string): Set<string> {
  if (!run.steps.some((s) => s.key === start)) throw new Error("Unknown step.");
  const affected = new Set([start]);
  for (const current of affected) {
    for (const step of run.steps)
      if (step.needs.includes(current) || step.reads?.some((r) => r.key === current))
        affected.add(step.key);
  }
  return affected;
}

function invalidateSteps(run: WorkRun, affected: Set<string>) {
  for (const s of run.steps) {
    if (!affected.has(s.key)) continue;
    const checkExternal = s.mode !== "text" && s.attempts > 0;
    s.state = checkExternal ? "blocked" : "pending";
    delete s.output;
    delete s.handoff;
    delete s.questionId;
    delete s.review;
    delete s.answers;
    delete s.checkpoint;
    delete s.receipts;
    delete s.completedByOwner;
    if (checkExternal) {
      s.problem =
        "This branch was revised. Inspect the previous child before retrying or confirming a new result.";
    } else {
      delete s.problem;
      delete s.child;
    }
  }
}

export type TextChange =
  | { op: "setReview"; required: boolean }
  | { op: "accept"; draft: string; text: string }
  | { op: "correct"; text: string };

/** Run the owner's decision under the same lease as the scheduler. A draft never
 * authorizes tools. Editing a delivery creates a new source for affected consumers. */
export function changeText(
  store: Store,
  id: string,
  key: string,
  version: string,
  change: TextChange,
) {
  const db = store.workTeams,
    token = randomUUID(),
    ttl = 15000;
  if (!db.claim(id, token, Date.now(), ttl)) throw Error("团队正在运行，请稍后再试。");
  try {
    const run = db.get(id);
    if (!run || typeof version !== "string") throw Error("请刷新团队进度。");
    checkWorkVersion(run, version);
    const step = run.steps.find((s) => s.key === key);
    if (!step || run.steps.some((s) => s.mode !== "text"))
      throw Error("只能核对纯文本团队的交付。");
    if (change.op === "setReview") {
      if (
        typeof change.required !== "boolean" ||
        step.state !== "pending" ||
        step.attempts ||
        step.review
      )
        throw Error("只能在此步骤首次执行之前设置核对。");
      if (!!step.requireReview === change.required) return run;
      if (change.required) step.requireReview = true;
      else delete step.requireReview;
      noteWork(run, step, "policy");
    } else {
      const draft = step.review;
      if (change.op === "accept") {
        if (
          !step.requireReview ||
          !draft ||
          draft.id !== change.draft ||
          step.state !== "blocked" ||
          step.questionId
        )
          throw Error("草稿已更新，请重新核对。");
      } else if (change.op !== "correct" || step.state !== "done" || !step.output || draft) {
        throw Error("只能更正已交付的文字。");
      }
      if (
        !prerequisites(step).every((k) => run.steps.some((d) => d.key === k && d.state === "done"))
      )
        throw Error("上游任务正在等待新的交付，请先检查相关步骤。");
      if (typeof change.text !== "string" || !change.text.trim() || change.text.length > 12000)
        throw Error("交付正文需要 1 至 12000 字。");
      const text = store.memory.redact(change.text.replace(/\r\n?/g, "\n").trim());
      if (change.op === "correct" && text === step.output) return run;
      run.revision = (run.revision ?? 0) + 1;
      if (draft && text === draft.output) {
        step.state = "done";
        step.output = draft.output;
        step.handoff = { ...draft.handoff, revision: run.revision };
      } else {
        // An edited delivery cannot retain excerpts from the old text.
        acceptDelivery(step, run.revision, text, true);
      }
      step.completedByOwner = true;
      delete step.problem;
      delete step.review;
      if (change.op === "correct") {
        const downstream = affectedSteps(run, key);
        downstream.delete(key);
        invalidateSteps(run, downstream);
      }
      noteWork(run, step, change.op);
    }
    db.save(run, token, Date.now(), ttl);
    return run;
  } finally {
    db.release(id, token);
  }
}

/** Amend the owner's plan without erasing unrelated work or replaying external actions. */
export function reviseWork(
  store: Store,
  id: string,
  key: string,
  change: WorkAmendment,
  expectedRevision?: number,
  expectedVersion?: string,
): WorkRun {
  const db = store.workTeams,
    token = randomUUID(),
    ttl = 90_000;
  const text = store.memory.redact(change.text.trim());
  if (!text || text.length > 1500) throw new Error("Supply a change of 1–1,500 characters.");
  if (!db.claim(id, token, Date.now(), ttl))
    throw new Error("Unknown team or active coordinator. Try again when its run settles.");
  try {
    const run = db.get(id);
    if (!run) throw new Error("Unknown team.");
    checkWorkVersion(run, expectedVersion);
    if (expectedRevision !== undefined && (run.revision ?? 0) !== expectedRevision)
      throw new Error("The plan has changed since this suggestion.");
    const affected = affectedSteps(run, key);
    const root = run.steps.find((s) => s.key === key);
    if (!root) throw new Error("Unknown step.");
    const changes = root.amendments ?? [];
    const last = changes.at(-1);
    if (last?.text === text && last.letter === change.letter) return run;
    if (changes.reduce((n, c) => n + c.text.length, 0) + text.length > 6000)
      throw new Error("This step's change history exceeds 6,000 characters. Start a fresh plan.");
    run.revision = (run.revision ?? 0) + 1;
    root.amendments = [
      ...changes,
      {
        text,
        revision: run.revision,
        ...(change.letter === undefined ? {} : { letter: change.letter }),
      },
    ];
    invalidateSteps(run, affected);
    noteWork(run, root, "revise");
    db.save(run, token, Date.now(), ttl);
    return run;
  } finally {
    db.release(id, token);
  }
}
