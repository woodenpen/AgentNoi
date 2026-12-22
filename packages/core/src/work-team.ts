import { randomUUID } from "node:crypto";
import type { Store } from "./store.ts";
import type { TeamModel } from "./team-model.ts";
import {
  acceptDelivery,
  type EvidenceReader,
  evidenceReader,
  prerequisites,
} from "./work-context.ts";
import { observeFiles } from "./work-files.ts";
import {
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
  profile?: string;
  assignments?: Record<string, string>;
  dir?: string;
  retry?: string;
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
    if (step.files?.length && r.settings?.dir)
      step.receipts = observeFiles(r.settings.dir, step.files);
    acceptDelivery(step, r.revision ?? 0, text, true);
    step.completedByOwner = true;
    delete step.problem;
    db.save(r, token, Date.now(), leaseMs);
    return r;
  } finally {
    db.release(id, token);
  }
}
/** Rank by longest remaining dependency chain. Declaration order breaks equal ranks. */
function dispatchOrder(steps: WorkItem[]): WorkItem[] {
  const ranks = new Map<string, number>();
  function rank(key: string): number {
    const cached = ranks.get(key);
    if (cached !== undefined) return cached;
    const next = steps.filter((s) => prerequisites(s).includes(key));
    const value = 1 + Math.max(0, ...next.map((s) => rank(s.key)));
    ranks.set(key, value);
    return value;
  }
  return [...steps].sort((a, b) => rank(b.key) - rank(a.key));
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
  const live = new Map<string, Promise<{ step: WorkItem; output?: string; error?: string }>>();
  let timer: ReturnType<typeof setInterval> | undefined;
  try {
    const r = db.get(id);
    if (!r) throw new Error("Unknown team.");
    if (workStatus(r) === "delivered") return r;
    const stable = r.settings;
    const width = opts.width ?? stable?.width ?? 2,
      profile = opts.profile ?? stable?.profile,
      dir = opts.dir ?? stable?.dir;
    if (!Number.isSafeInteger(width) || width < 1 || width > 4)
      throw new Error("Concurrency must be between 1 and 4.");
    if (
      stable &&
      ((opts.profile && opts.profile !== stable.profile) || (opts.dir && opts.dir !== stable.dir))
    )
      throw new Error("A started team keeps its original worker and project.");
    const unfinished = r.steps.filter((s) => s.state !== "done");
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
    r.settings = {
      width,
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
      if (s.state === "blocked" && (s.key === opts.retry || s.mode === "text")) {
        s.state = "pending";
        delete s.problem;
      }
    }
    save();
    timer = setInterval(() => {
      try {
        save();
      } catch {
        stop.abort();
      }
    }, leaseMs / 3);
    timer.unref();
    const order = dispatchOrder(r.steps);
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
        const worker = workerFor(s);
        const packet = workPacket(
          r,
          s,
          s.mode === "text" || !worker || rt.canReadEvidence?.(worker) !== false,
        );
        s.state = "running";
        s.attempts++;
        delete s.child;
        delete s.reads;
        save();
        const work = async () => {
          const read = evidenceReader(r, s, packet, signal, save);
          if (s.mode === "text" && rt.model) return runTextWork(rt.model, packet, signal, read);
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
            (e) => ({ step: s, error: e instanceof Error ? e.message : "Worker failed." }),
          ),
        );
      }
      if (!live.size) break;
      const settled = await Promise.race(live.values());
      live.delete(settled.step.key);
      const output = store.memory.redact(settled.output ?? "").trim();
      try {
        if (settled.error || signal.aborted) throw new Error(settled.error || "Interrupted.");
        acceptDelivery(settled.step, r.revision ?? 0, output);
        delete settled.step.problem;
      } catch (error) {
        settled.step.state = "blocked";
        settled.step.problem = store.memory
          .redact(error instanceof Error ? error.message : "Invalid delivery.")
          .slice(0, 900);
      }
      save();
    }
    if (signal.aborted) {
      for (const s of r.steps)
        if (s.state === "running") {
          s.state = "blocked";
          s.problem = "Interrupted. Check the linked child before retrying.";
        }
      save();
    }
    return r;
  } finally {
    if (timer) clearInterval(timer);
    stop.abort();
    await Promise.allSettled(live.values());
    db.release(id, token);
  }
}
