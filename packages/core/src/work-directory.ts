import type { DatabaseSync } from "node:sqlite";
import { setImmediate } from "node:timers/promises";
import { RunStore } from "./run-store.ts";
import type { WorkRun } from "./work-plan.ts";

export type WorkSearch = {
  filter: "all" | "unfinished" | "attention" | "done" | "questions";
  query?: string;
  before?: number;
};
type PlanInput = { id: string; goal: string; question: string; until: number };
const size = 12;

// The same projection drives the recent selector, search results and selected team.
export function teamSummary(run: WorkRun, active: boolean) {
  const done = run.steps.filter((s) => s.state === "done").length;
  const reviews = run.steps.filter((s) => s.review).length;
  const waiting = run.steps.filter((s) => s.questionId).length + reviews;
  const phase = active
    ? ("working" as const)
    : done === run.steps.length
      ? ("done" as const)
      : waiting
        ? ("asking" as const)
        : run.steps.some((s) => s.state === "blocked" || s.state === "running")
          ? ("blocked" as const)
          : run.settings
            ? ("ready" as const)
            : ("planned" as const);
  return {
    id: run.id,
    title: run.goal.slice(0, 128),
    done,
    total: run.steps.length,
    waiting,
    reviews,
    active,
    phase,
    createdAt: run.createdAt,
  };
}

function entry(run: WorkRun, active: boolean, filter: WorkSearch["filter"]) {
  const head = teamSummary(run, active);
  if (filter === "done" && head.phase !== "done") return;
  if (filter === "unfinished" && head.phase === "done") return;
  if (filter === "attention" && !head.waiting && head.phase !== "blocked") return;
  const questions =
    filter === "questions"
      ? run.steps.flatMap((s) =>
          s.mode === "text" && s.state === "blocked" && s.review
            ? [{ key: s.key, text: `核对草稿 · ${s.task.slice(0, 120)}`, code: s.review.id }]
            : s.mode === "text" && s.state === "blocked" && s.questionId && s.problem
              ? [{ key: s.key, text: s.problem.slice(0, 320), code: s.questionId }]
              : [],
        )
      : [];
  if (filter === "questions" && !questions.length) return;
  return { ...head, questions };
}

const normalized = (text: string) => text.normalize("NFKC").toLowerCase();

/** Keyset paging by insertion order. A concurrent insert cannot displace a later page.
 * Release the SQLite statement between batches. A long search should not starve the mailbox.
 * Never serialize deliveries, model settings, user answers, or the search itself. */
async function workDirectory(
  db: DatabaseSync,
  search: WorkSearch,
  pending: () => PlanInput[],
  counts: ReadonlyMap<string, number>,
) {
  const { filter, query = "", before = Number.MAX_SAFE_INTEGER } = search;
  if (
    !["all", "unfinished", "attention", "done", "questions"].includes(filter) ||
    typeof query !== "string" ||
    query.length > 160 ||
    !Number.isSafeInteger(before) ||
    before < 1
  )
    throw Error("请检查筛选条件。");
  const term = normalized(query.trim());
  const matches = (row: { id: string; goal: string }) =>
    !term || normalized(row.id).includes(term) || normalized(row.goal).includes(term);
  const plans =
    filter === "questions" && search.before === undefined
      ? pending()
          .filter(matches)
          .sort((a, b) => a.until - b.until)
          .map((p) => ({
            id: p.id,
            title: p.goal.slice(0, 128),
            question: p.question.slice(0, 320),
            until: p.until,
          }))
      : [];
  const results: NonNullable<ReturnType<typeof entry>>[] = [];
  const ids = filter === "questions" ? JSON.stringify([...counts.keys()]) : undefined;
  const sql = db.prepare(`SELECT rowid, lease, lease_until, data_json FROM noi_work_teams
    WHERE rowid < ? ${ids === undefined ? "" : "AND id IN (SELECT value FROM json_each(?))"}
    ORDER BY rowid DESC LIMIT 16`);
  let cursor = before;
  let last: number | undefined;
  for (;;) {
    const rows = ids === undefined ? sql.all(cursor) : sql.all(cursor, ids);
    for (const row of rows) {
      cursor = Number(row.rowid);
      const run = JSON.parse(String(row.data_json)) as WorkRun;
      if (!matches(run)) continue;
      const item = entry(run, row.lease !== null && Number(row.lease_until) > Date.now(), filter);
      if (!item) continue;
      if (results.length === size) return { results, plans, next: last };
      results.push(item);
      last = cursor;
    }
    if (rows.length < 16) return { results, plans, next: undefined };
    await setImmediate();
  }
}
export type WorkDirectory = Awaited<ReturnType<typeof workDirectory>>;

/** Only ids and counts for teams with unfinished owner input. Internal writes
 * maintain the map. PRAGMA data_version detects commits by CLI or other processes. */
export class WorkTeamStore extends RunStore<WorkRun> {
  private readonly pending = new Map<string, number>();
  private epoch = -1;
  constructor(db: DatabaseSync) {
    super(db, "noi_work_teams");
  }
  private update(run: WorkRun) {
    const n = run.steps.filter(
      (step) =>
        step.mode === "text" &&
        step.state === "blocked" &&
        (step.review || (step.questionId && step.problem)),
    ).length;
    if (n) this.pending.set(run.id, n);
    else this.pending.delete(run.id);
  }
  private refresh() {
    const version = Number(this.db.prepare("PRAGMA data_version").get()?.data_version);
    if (this.epoch === version) return;
    this.pending.clear();
    const rows = this.db.prepare(`SELECT data_json FROM noi_work_teams
      WHERE instr(data_json,'"questionId":')>0 OR instr(data_json,'"review":')>0`);
    for (const row of rows.iterate()) this.update(JSON.parse(String(row.data_json)) as WorkRun);
    this.epoch = version;
  }
  override create(run: WorkRun) {
    super.create(run);
    this.update(run);
  }
  override save(run: WorkRun, token: string, now: number, ttl: number) {
    super.save(run, token, now, ttl);
    this.update(run);
  }
  override forget(id: string, now: number) {
    const removed = super.forget(id, now);
    if (removed) this.pending.delete(id);
    return removed;
  }
  waitingCount() {
    this.refresh();
    let n = 0;
    for (const count of this.pending.values()) n += count;
    return n;
  }
  search(search: WorkSearch, plans: () => PlanInput[]) {
    if (search.filter === "questions") this.refresh();
    return workDirectory(this.db, search, plans, this.pending);
  }
}
