import { randomUUID } from "node:crypto";
import type { Store } from "./store.ts";
import type { TeamModel } from "./team-model.ts";
import {
  acceptDelivery,
  type EvidenceReader,
  evidenceReader,
  prerequisites,
  savedEvidence,
} from "./work-context.ts";
import { checkWorkVersion, dispatchPlan, fingerprint, noteWork, scopeOf } from "./work-dispatch.ts";
import { observeFiles } from "./work-files.ts";
import {
  beginRound,
  checkLimits,
  finishRound,
  full,
  MAX_WORK_CALLS,
  metered,
  WorkLimit,
} from "./work-metrics.ts";
import {
  MissingWorkInput,
  runTextWork,
  type WorkItem,
  type WorkPacket,
  type WorkRun,
  workPacket,
  workStatus,
} from "./work-plan.ts";

export interface WorkRuntime {
  model?: TeamModel;
  profiles?: string[];
  canReadEvidence?: (profile: string) => boolean;
  agent?: (
    profile: string,
    dir: string | undefined,
    packet: WorkPacket,
    signal: AbortSignal,
    onChild: (id: string) => void,
    read: EvidenceReader,
  ) => Promise<string>;
}
export interface WorkLaunch {
  width?: number;
  maxCalls?: number;
  profile?: string;
  assignments?: Record<string, string>;
  dir?: string;
  retry?: string;
  /** Evaluate only the target and missing prerequisites. Text-only teams. */
  through?: string;
  expectedVersion?: string;
  signal?: AbortSignal;
}
const leaseMs = 90_000;
/** The owner can reconcile an interrupted external action without issuing it twice. */
export function recordOwnerDelivery(
  store: Store,
  id: string,
  key: string,
  output: string,
): WorkRun {
  const text = store.memory.redact(output.trim());
  if (!text || text.length > 12000)
    throw new Error("Supply a verified result of 1–12,000 characters.");
  const db = store.workTeams,
    token = randomUUID();
  if (!db.claim(id, token, Date.now(), leaseMs))
    throw new Error("Unknown team or active coordinator.");
  try {
    const r = db.get(id);
    if (!r) throw new Error("Unknown team.");
    const step = r.steps.find((s) => s.key === key);
    if (!step || (step.state !== "blocked" && step.state !== "running"))
      throw new Error("Only a blocked or interrupted step can be reconciled.");
    if (!prerequisites(step).every((k) => r.steps.some((s) => s.key === k && s.state === "done")))
      throw new Error("Finish the prerequisites before confirming this step.");
    if (step.requireReview) throw Error("A reviewed text step must be confirmed on the desktop.");
    if (step.files?.length && r.settings?.dir)
      step.receipts = observeFiles(r.settings.dir, step.files);
    acceptDelivery(step, r.revision ?? 0, text, true);
    step.completedByOwner = true;
    delete step.problem;
    delete step.questionId;
    noteWork(r, step, "record");
    db.save(r, token, Date.now(), leaseMs);
    return r;
  } finally {
    db.release(id, token);
  }
}
/** A lease is renewed even while a worker is waiting for an existing approval card. */
export async function runWork(
  store: Store,
  id: string,
  rt: WorkRuntime,
  opts: WorkLaunch = {},
): Promise<WorkRun> {
  const db = store.workTeams;
  const token = randomUUID();
  if (!db.claim(id, token, Date.now(), leaseMs))
    throw new Error("Unknown team or another coordinator is already running it.");
  const stop = new AbortController();
  const signal = opts.signal ? AbortSignal.any([stop.signal, opts.signal]) : stop.signal;
  const live = new Map<string, Promise<{ step: WorkItem; output?: string; error?: Error }>>();
  let timer: ReturnType<typeof setInterval> | undefined;
  try {
    const r = db.get(id);
    if (!r) throw new Error("Unknown team.");
    checkWorkVersion(r, opts.expectedVersion);
    if (
      opts.through !== undefined &&
      (opts.retry !== undefined || r.steps.some((s) => s.mode !== "text"))
    )
      throw new Error("Partial runs require a text-only team and no external retry.");
    const included = scopeOf(r, opts.through);
    if (
      workStatus(r) === "delivered" ||
      r.steps.find((s) => s.key === opts.through)?.state === "done"
    )
      return r;
    const stable = r.settings;
    const width = opts.width ?? stable?.width ?? r.limits?.width ?? 2,
      profile = opts.profile ?? stable?.profile,
      dir = opts.dir ?? stable?.dir;
    const limit = opts.maxCalls ?? stable?.maxCalls ?? r.limits?.maxCalls ?? MAX_WORK_CALLS;
    checkLimits(width, limit);
    if (opts.maxCalls !== undefined && r.steps.some((s) => s.mode !== "text"))
      throw Error("A model call limit applies only to text-only teams.");
    if (
      stable &&
      ((opts.profile && opts.profile !== stable.profile) || (opts.dir && opts.dir !== stable.dir))
    )
      throw new Error("A started team keeps its original worker and project.");
    const unfinished = r.steps.filter((s) => s.state !== "done" && included.has(s.key));
    const assignments = opts.assignments ?? stable?.assignments ?? {};
    for (const [key, name] of Object.entries(assignments)) {
      if (
        !r.steps.some((s) => s.key === key && s.mode !== "text") ||
        !/^[a-z0-9][\w.-]*$/i.test(name) ||
        name === "zcode"
      )
        throw new Error("Assign a normal worker to an existing tool step.");
    }
    if (
      stable &&
      opts.assignments &&
      (Object.keys(assignments).length !== Object.keys(stable.assignments ?? {}).length ||
        Object.entries(assignments).some(([key, name]) => stable.assignments?.[key] !== name))
    )
      throw new Error("A started team keeps its original step assignments.");
    const workerFor = (step: WorkItem) =>
      Object.hasOwn(assignments, step.key) ? assignments[step.key] : profile;
    if (profile === "zcode") throw new Error("Select a normal worker for a team.");
    if (unfinished.some((s) => s.mode === "text") && !rt.model)
      throw new Error("Configure a Herder model for the text steps.");
    if (stable?.model && rt.model && stable.model !== rt.model.ref)
      throw new Error("Restore the originally selected text model to continue.");
    if (
      unfinished.some(
        (s) => s.mode !== "text" && !(rt.agent && rt.profiles?.includes(workerFor(s) ?? "")),
      )
    )
      throw new Error(
        "Select an installed worker in owner chat with /team run ID --agent PROFILE.",
      );
    if (unfinished.some((s) => s.mode === "project") && !dir)
      throw new Error("Specify the project folder with --dir PATH in owner chat.");
    if (
      opts.retry &&
      !r.steps.some((s) => s.key === opts.retry && (s.state === "blocked" || s.state === "running"))
    )
      throw new Error("Retry needs a blocked or interrupted step key.");
    const modelRef =
      stable?.model ?? (unfinished.some((s) => s.mode === "text") ? rt.model?.ref : undefined);
    delete r.limits;
    r.settings = {
      width,
      ...(limit !== MAX_WORK_CALLS ? { maxCalls: limit } : {}),
      ...(Object.keys(assignments).length ? { assignments } : {}),
      ...(profile ? { profile } : {}),
      ...(dir ? { dir } : {}),
      ...(modelRef ? { model: modelRef } : {}),
    };
    const save = () => db.save(r, token, Date.now(), leaseMs);
    for (const s of unfinished) {
      if (s.state === "running") {
        s.state = "blocked";
        s.problem =
          "Interrupted before the delivery was saved. Inspect the child task before retrying an action.";
      }
      if (s.review) {
        if (s.key === opts.retry)
          throw Error("Review this draft on the desktop before continuing.");
        continue;
      }
      if (s.questionId && s.state === "blocked") {
        if (s.key === opts.retry)
          throw new Error(`Supply the missing input first: /team answer ${s.questionId} ANSWER`);
        continue;
      }
      if (s.state === "blocked" && (s.key === opts.retry || s.mode === "text")) {
        s.state = "pending";
        delete s.problem;
      }
    }
    const round = beginRound(r, included, width, limit, opts.through);
    const model = rt.model ? metered(rt.model, round, save) : undefined;
    let limited = false;
    save();
    timer = setInterval(() => {
      try {
        save();
      } catch {
        stop.abort();
      }
    }, leaseMs / 3);
    timer.unref();
    const { order, rank } = dispatchPlan(r.steps.filter((s) => included.has(s.key)));
    while (!signal.aborted) {
      const done = new Set(r.steps.filter((s) => s.state === "done").map((s) => s.key));
      let projectBusy = r.steps.some((s) => s.mode === "project" && live.has(s.key));
      for (const s of order) {
        if (live.size >= width) break;
        if (
          s.state !== "pending" ||
          !prerequisites(s).every((k) => done.has(k)) ||
          (s.mode === "project" && projectBusy)
        )
          continue;
        if (s.mode === "text" && s.askBefore && !s.answers?.length) {
          s.state = "blocked";
          s.questionId = `t${randomUUID().slice(0, 8)}`;
          s.problem = s.askBefore;
          noteWork(r, s, "missing");
          save();
          continue;
        }
        if (s.mode === "text" && full(round)) {
          limited = true;
          continue;
        }
        const worker = workerFor(s);
        const packet = workPacket(
          r,
          s,
          s.mode === "text" || !worker || rt.canReadEvidence?.(worker) !== false,
        );
        s.state = "running";
        s.attempts++;
        noteWork(r, s, "start", rank(s));
        delete s.child;
        round.peak = Math.max(round.peak, live.size + 1);
        round.startedSteps++;
        const prior = s.checkpoint?.packet === fingerprint(packet) ? s.checkpoint : undefined;
        if (!prior) delete s.reads;
        delete s.checkpoint;
        save();
        const work = async () => {
          const read = evidenceReader(r, s, packet, signal, () => {
            const last = s.reads?.at(-1);
            if (last) {
              round.reads++;
              round.chars += last.end - last.start;
            }
            save();
          });
          if (s.mode === "text" && model)
            return runTextWork(
              model,
              packet,
              signal,
              read,
              prior
                ? { ready: prior.ready, pages: savedEvidence(r, packet, s.reads ?? []) }
                : undefined,
            );
          if (!rt.agent || !worker) throw new Error("No worker available.");
          const output = await rt.agent(
            worker,
            s.mode === "project" ? dir : undefined,
            packet,
            signal,
            (child) => {
              signal.throwIfAborted();
              s.child = child;
              save();
            },
            read,
          );
          signal.throwIfAborted();
          if (s.mode === "project" && dir && s.files?.length)
            s.receipts = observeFiles(dir, s.files);
          return output;
        };
        if (s.mode === "project") projectBusy = true;
        live.set(
          s.key,
          work().then(
            (output) => ({ step: s, output }),
            (e) => ({ step: s, error: e instanceof Error ? e : new Error("Worker failed.") }),
          ),
        );
      }
      if (!live.size) break;
      const settled = await Promise.race(live.values());
      live.delete(settled.step.key);
      const output = store.memory.redact(settled.output ?? "").trim();
      try {
        if (signal.aborted) throw new Error("Interrupted.");
        if (settled.error) throw settled.error;
        const item = settled.step;
        acceptDelivery(item, r.revision ?? 0, output);
        delete item.problem;
        if (item.requireReview && item.output && item.handoff) {
          item.review = { id: randomUUID(), output: item.output, handoff: item.handoff };
          delete item.output;
          delete item.handoff;
          item.state = "blocked";
          item.problem = "请在桌面端核对草稿，确认后才能交付。";
          noteWork(r, item, "review");
        } else {
          round.delivered++;
          noteWork(r, item, "done");
        }
      } catch (error) {
        if (error instanceof WorkLimit && settled.step.mode === "text") {
          limited = true;
          settled.step.state = "pending";
          settled.step.checkpoint = {
            packet: fingerprint(workPacket(r, settled.step)),
            ready: error.ready,
          };
          noteWork(r, settled.step, "limit");
          save();
          continue;
        }
        settled.step.state = "blocked";
        if (error instanceof MissingWorkInput && settled.step.mode === "text")
          settled.step.questionId = `t${randomUUID().slice(0, 8)}`;
        settled.step.problem = store.memory
          .redact(error instanceof Error ? error.message : "Invalid delivery.")
          .slice(0, 900);
        noteWork(
          r,
          settled.step,
          signal.aborted ? "interrupt" : settled.step.questionId ? "missing" : "blocked",
        );
      }
      save();
    }
    if (signal.aborted) {
      for (const s of r.steps)
        if (s.state === "running") {
          s.state = "blocked";
          s.problem = "Interrupted. Check the linked child before retrying.";
          noteWork(r, s, "interrupt");
        }
    }
    finishRound(round, r, included, signal.aborted, limited);
    save();
    return r;
  } finally {
    if (timer) clearInterval(timer);
    stop.abort();
    await Promise.allSettled(live.values());
    db.release(id, token);
  }
}
