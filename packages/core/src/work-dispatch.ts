import { createHash } from "node:crypto";
import { prerequisites } from "./work-context.ts";
import type { WorkItem, WorkRun } from "./work-plan.ts";

/** A desktop action applies to the exact state the owner inspected, even if only a read changed. */
export function workVersion(run: WorkRun) {
  return fingerprint(run);
}
export function fingerprint(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 24);
}
export function checkWorkVersion(run: WorkRun, expected: string | undefined) {
  if (expected !== undefined && expected !== workVersion(run))
    throw new Error("团队进度已更新，请刷新后再操作。");
}

export interface WorkEvent {
  kind:
    | "start"
    | "done"
    | "missing"
    | "blocked"
    | "answer"
    | "revise"
    | "record"
    | "review"
    | "accept"
    | "correct"
    | "policy"
    | "interrupt"
    | "limit";
  step: string;
  attempt: number;
  revision: number;
  at: number;
  rank?: number;
}
export function noteWork(run: WorkRun, step: WorkItem, kind: WorkEvent["kind"], rank?: number) {
  const next: WorkEvent = {
    kind,
    step: step.key,
    attempt: step.attempts,
    revision: run.revision ?? 0,
    at: Date.now(),
  };
  if (rank !== undefined) next.rank = rank;
  run.events = [...(run.events ?? []).slice(-79), next];
}

/** Stop at the selected step. Completed predecessors already have a saved delivery.
 * Explicit evidence sources must finish before a consumer may inspect their catalog. */
export function scopeOf(run: WorkRun, through?: string) {
  if (through === undefined) return new Set(run.steps.map((s) => s.key));
  const selected = new Set([through]);
  for (const key of selected) {
    const step = run.steps.find((s) => s.key === key);
    if (!step) throw new Error("Unknown target step.");
    for (const k of prerequisites(step)) selected.add(k);
  }
  return selected;
}

/** Same deterministic graph projection for dispatch and the owner's diagram.
 * The longest path counts steps, not elapsed time. Declaration order breaks ties. */
export function dispatchPlan(steps: WorkItem[]) {
  const before = new Map(steps.map((s) => [s.key, prerequisites(s)]));
  const ranks = new Map<string, number>();
  const levels = new Map<string, number>();
  for (let pass = 0; pass < steps.length; pass++) {
    for (const s of steps) {
      if (levels.has(s.key)) continue;
      const parents = before.get(s.key) ?? [];
      if (parents.every((k) => levels.has(k)))
        levels.set(s.key, 1 + Math.max(0, ...parents.map((k) => levels.get(k) ?? 0)));
    }
    if (levels.size === steps.length) break;
  }
  if (levels.size !== steps.length) throw new Error("Invalid dependency graph.");
  const level = (s: WorkItem) => levels.get(s.key) ?? 1;
  for (const s of [...steps].sort((a, b) => level(b) - level(a))) {
    const children = steps.filter((t) => before.get(t.key)?.includes(s.key));
    ranks.set(s.key, 1 + Math.max(0, ...children.map((t) => ranks.get(t.key) ?? 0)));
  }
  const rank = (s: WorkItem) => ranks.get(s.key) ?? 1;
  return { level, rank, order: [...steps].sort((a, b) => rank(b) - rank(a)) };
}
