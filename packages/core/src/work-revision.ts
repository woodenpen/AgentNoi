import { randomUUID } from "node:crypto";
import type { Store } from "./store.ts";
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

/** Amend the owner's plan without erasing unrelated work or replaying external actions. */
export function reviseWork(
  store: Store,
  id: string,
  key: string,
  change: WorkAmendment,
  expectedRevision?: number,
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
    for (const s of run.steps) {
      if (!affected.has(s.key)) continue;
      const checkExternal = s.mode !== "text" && s.attempts > 0;
      s.state = checkExternal ? "blocked" : "pending";
      delete s.output;
      delete s.handoff;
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
    db.save(run, token, Date.now(), ttl);
    return run;
  } finally {
    db.release(id, token);
  }
}
