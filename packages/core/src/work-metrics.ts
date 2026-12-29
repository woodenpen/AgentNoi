import type { TeamModel } from "./team-model.ts";
import type { WorkRun } from "./work-plan.ts";

// A plan has at most 12 steps, each with at most 4 evidence decisions and one generation.
export const MAX_WORK_CALLS = 60;
export type WorkRound = {
  seq: number;
  started: number;
  ended?: number;
  through?: string;
  total: number;
  reused: number;
  startedSteps: number;
  delivered: number;
  peak: number;
  width: number;
  limit: number;
  decisions: number;
  generations: number;
  reads: number;
  chars: number;
  state: "running" | "done" | "partial" | "input" | "blocked" | "interrupted" | "limited";
};
export function checkLimits(width: number, limit: number) {
  if (!Number.isSafeInteger(width) || width < 1 || width > 4)
    throw Error("Concurrency must be between 1 and 4.");
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_WORK_CALLS)
    throw Error("Choose a model call limit between 1 and 60.");
}
export function beginRound(
  run: WorkRun,
  scope: Set<string>,
  width: number,
  limit: number,
  through?: string,
) {
  const history = run.rounds ?? [];
  const previous = history.at(-1);
  if (previous?.state === "running") previous.state = "interrupted";
  const row: WorkRound = {
    seq: (previous?.seq ?? 0) + 1,
    started: Date.now(),
    ...(through ? { through } : {}),
    total: scope.size,
    reused: run.steps.filter((s) => scope.has(s.key) && s.state === "done").length,
    startedSteps: 0,
    delivered: 0,
    peak: 0,
    width,
    limit,
    decisions: 0,
    generations: 0,
    reads: 0,
    chars: 0,
    state: "running",
  };
  run.rounds = [...history.slice(-11), row];
  return row;
}
export class WorkLimit extends Error {
  readonly ready: boolean;
  constructor(ready: boolean) {
    super("Team call limit reached.");
    this.ready = ready;
  }
}
export const full = (row: WorkRound) => row.decisions + row.generations >= row.limit;
/** Reserve synchronously before awaiting the provider. All concurrent workers use the
 * same counter, including failed requests. Store numbers, never request bodies. */
export function metered(model: TeamModel, row: WorkRound, save: () => void): TeamModel {
  return {
    ref: model.ref,
    workResponse: model.workResponse,
    complete: async (system, user, signal, format) => {
      signal.throwIfAborted();
      if (full(row)) throw new WorkLimit(format?.name !== "noi_context_choice");
      if (format?.name === "noi_context_choice") row.decisions++;
      else row.generations++;
      save();
      return model.complete(system, user, signal, format);
    },
  };
}
export function finishRound(
  row: WorkRound,
  run: WorkRun,
  scope: Set<string>,
  aborted: boolean,
  limited: boolean,
) {
  const left = run.steps.filter((s) => scope.has(s.key) && s.state !== "done");
  row.ended = Date.now();
  row.state = aborted
    ? "interrupted"
    : !left.length
      ? run.steps.every((s) => s.state === "done")
        ? "done"
        : "partial"
      : limited
        ? "limited"
        : left.some((s) => s.questionId || s.review)
          ? "input"
          : "blocked";
}
