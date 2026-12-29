import { randomUUID } from "node:crypto";
import type { HerdContext } from "./herd-context.ts";
import type { Store } from "./store.ts";
import type { TeamModel } from "./team-model.ts";
import { finalSteps, prerequisites, sourceRef } from "./work-context.ts";
import { teamSummary, type WorkDirectory, type WorkSearch } from "./work-directory.ts";
import { checkWorkVersion, dispatchPlan, scopeOf, workVersion } from "./work-dispatch.ts";
import { checkLimits, MAX_WORK_CALLS } from "./work-metrics.ts";
import { createWorkPlan, proposeWork, type WorkRun } from "./work-plan.ts";
import { answerWorkInput } from "./work-questions.ts";
import { affectedSteps, changeText, reviseWork, type TextChange } from "./work-revision.ts";
import { runWork } from "./work-team.ts";

type Target = { id: string; version: string };
type DraftStep = {
  key: string;
  task: string;
  deliverable: string;
  needs: string[];
  contextFrom: string[];
  askBefore?: string;
  requireReview?: boolean;
};
type Design = { op: "design"; goal: string; steps: DraftStep[] };
/** Copy instructions and graph edges only. Never import answers, state or tool permissions. */
function design(store: Store, request: Design) {
  if (!Array.isArray(request.steps) || request.steps.length < 1 || request.steps.length > 12)
    throw Error("请安排 1 至 12 个步骤。");
  const fields = new Set([
    "key",
    "task",
    "deliverable",
    "needs",
    "contextFrom",
    "askBefore",
    "requireReview",
  ]);
  if (
    request.steps.some(
      (s) => !s || typeof s !== "object" || Object.keys(s).some((k) => !fields.has(k)),
    )
  )
    throw Error("只能设置文本任务、交付要求和分工关系。");
  try {
    return createWorkPlan(store, {
      goal: request.goal,
      steps: request.steps.map((s) => ({
        key: s.key,
        mode: "text",
        task: s.task,
        deliverable: s.deliverable,
        needs: s.needs,
        contextFrom: s.contextFrom,
        askBefore: s.askBefore,
        requireReview: s.requireReview,
      })),
    });
  } catch {
    throw Error("无法保存分工。请检查步骤内容、重复引用或循环依赖。");
  }
}
export type WorkBoardAction =
  | Design
  | (TextChange & Target & { key: string })
  | ({ op: "browse" } & WorkSearch)
  | { op: "inspect"; id?: string; key?: string }
  | { op: "draft"; goal: string; job?: string }
  | { op: "cancelDraft"; job: string }
  | ({ op: "run"; through?: string; width?: number; maxCalls?: number } & Target)
  | ({ op: "limits"; width: number; maxCalls: number } & Target)
  | ({ op: "revise"; key: string; note: string } & Target)
  | ({ op: "answer"; key: string; code: string; note: string } & Target)
  | { op: "pause"; id: string; job: string };

function summary(store: Store, run: WorkRun) {
  return teamSummary(run, store.workTeams.active(run.id));
}

/** The renderer gets one selected result. Old read ranges never point into replacement text. */
function project(store: Store, r: WorkRun, key?: string) {
  const head = summary(store, r);
  const graph = dispatchPlan(r.steps);
  const finals = finalSteps(r);
  const done = new Set(r.steps.filter((s) => s.state === "done").map((s) => s.key));
  const steps = r.steps.map((s) => {
    const missing = prerequisites(s).filter((k) => !done.has(k));
    const rank = graph.rank(s);
    return {
      key: s.key,
      task: s.task,
      deliverable: s.deliverable,
      needs: s.needs,
      extra: s.contextFrom ?? [],
      readKeys: [...new Set(s.reads?.map((x) => x.key))],
      state: s.state,
      mode: s.mode,
      attempts: s.attempts,
      ...(s.checkpoint ? { saved: true } : {}),
      question: !!s.questionId,
      ...(s.requireReview ? { requireReview: true } : {}),
      ...(s.review ? { reviewing: true } : {}),
      ...(s.askBefore ? { askBefore: s.askBefore } : {}),
      level: graph.level(s),
      rank,
      missing,
      terminal: finals.includes(s),
      worker:
        s.mode === "text" ? "text" : (r.settings?.assignments?.[s.key] ?? r.settings?.profile),
    };
  });
  const selected =
    r.steps.find((s) => s.key === key) ??
    r.steps.find((s) => s.questionId || s.review) ??
    r.steps.find((s) => s.state === "blocked" || s.state === "running") ??
    graph.order.find((s) => s.state === "pending" && prerequisites(s).every((k) => done.has(k))) ??
    finals[0] ??
    r.steps[0];
  if (!selected) throw new Error("找不到可查看的步骤。");
  const scope = scopeOf(r, selected.key);
  const affected = affectedSteps(r, selected.key);
  const detail = {
    key: selected.key,
    output: selected.output,
    facts: selected.handoff?.facts ?? [],
    open: selected.handoff?.open ?? [],
    problem: selected.problem,
    questionId: selected.questionId,
    draft: selected.review ? { id: selected.review.id, text: selected.review.output } : undefined,
    answerCount: selected.answers?.length ?? 0,
    amendments: selected.amendments ?? [],
    files: selected.receipts ?? [],
    manual: !!selected.completedByOwner,
    child: selected.child,
    // No host paths, environment, transcripts or memory stores enter this view.
    reads: (selected.reads ?? []).map((read, order) => {
      const source = r.steps.find((s) => s.key === read.key);
      const valid =
        source?.state === "done" &&
        source.output !== undefined &&
        sourceRef(r, source) === read.ref;
      return {
        ...read,
        sequence: order + 1,
        valid,
        text: valid ? source.output?.slice(read.start, read.end) : undefined,
      };
    }),
    affected: [...affected],
    review: r.steps
      .filter((s) => affected.has(s.key) && s.mode !== "text" && s.attempts > 0)
      .map((s) => s.key),
    remaining: r.steps.filter((s) => scope.has(s.key) && s.state !== "done").map((s) => s.key),
  };
  return {
    ...head,
    goal: r.goal,
    revision: r.revision ?? 0,
    version: workVersion(r),
    steps,
    detail,
    events: r.events ?? [],
    rounds: r.rounds ?? [],
    maxCalls: r.settings?.maxCalls ?? r.limits?.maxCalls ?? MAX_WORK_CALLS,
    textOnly: r.steps.every((s) => s.mode === "text"),
    width: r.settings?.width ?? r.limits?.width ?? 2,
    model: r.settings?.model ? store.memory.redact(r.settings.model) : undefined,
  };
}

type Job = { id: string; controller: AbortController; done: Promise<void> };

/** Stop awaiting a slow provider on shutdown. A later reply cannot update the team. */
function cancellable(model: TeamModel, chosen: () => string | undefined): TeamModel {
  return {
    ref: model.ref,
    workResponse: model.workResponse,
    complete: async (system, body, signal, format) => {
      signal.throwIfAborted();
      if (chosen() !== model.ref) throw new Error("主管模型已切换，请检查原模型后再继续。");
      let stop = () => {};
      const abort = new Promise<never>((_, reject) => {
        stop = () => reject(new Error("本次协作已中止。"));
        signal.addEventListener("abort", stop, { once: true });
      });
      try {
        const result = await Promise.race([model.complete(system, body, signal, format), abort]);
        signal.throwIfAborted();
        if (chosen() !== model.ref) throw new Error("主管模型已切换，已忽略原模型的回复。");
        return result;
      } finally {
        signal.removeEventListener("abort", stop);
      }
    },
  };
}

export class WorkBoard {
  private readonly jobs = new Map<string, Job>();
  private readonly errors = new Map<string, string>();
  private readonly ctx: HerdContext;
  private planning?: Job | undefined;
  constructor(ctx: HerdContext) {
    this.ctx = ctx;
  }

  private get model() {
    const get = this.ctx.opts.teamModel;
    const model = get?.();
    if (!model) throw new Error("请先选择可用的主管模型。");
    return cancellable(model, () => get?.()?.ref);
  }
  private view(id?: string, key?: string) {
    const store = this.ctx.store;
    const recent = store.workTeams.recent();
    const selected = id ? store.workTeams.get(id) : recent[0];
    if (id && !selected) throw new Error("该团队任务已删除。");
    if (selected && !recent.some((r) => r.id === selected.id)) recent.unshift(selected);
    return {
      runs: recent.map((r) => summary(store, r)),
      selected: selected
        ? {
            ...project(store, selected, key),
            job: this.jobs.get(selected.id)?.id,
            error: this.errors.get(selected.id),
          }
        : undefined,
      planning: !!this.planning,
      directory: undefined as WorkDirectory | undefined,
    };
  }
  async stop() {
    const jobs = [...this.jobs.values(), ...(this.planning ? [this.planning] : [])];
    for (const j of jobs) j.controller.abort();
    await Promise.allSettled(jobs.map((j) => j.done));
    this.errors.clear();
  }

  async handle(request: WorkBoardAction = { op: "inspect" }) {
    const store = this.ctx.store;
    if (request.op === "browse") {
      const directory = await store.workTeams.search(
        request,
        () => this.ctx.mailbox()?.future.openInputs() ?? [],
      );
      return { runs: [], selected: undefined, planning: !!this.planning, directory };
    }
    if (request.op === "inspect") return this.view(request.id, request.key);
    if (request.op === "design") return this.view(design(store, request).id);
    if (request.op === "cancelDraft") {
      const job = this.planning;
      if (!job || job.id !== request.job) throw Error("该次拆解已经结束。");
      job.controller.abort();
      await job.done;
      return this.view();
    }
    if (request.op === "draft") {
      if (
        request.job !== undefined &&
        (typeof request.job !== "string" || !/^[a-zA-Z0-9_-]{16,64}$/.test(request.job))
      )
        throw Error("拆解请求无效。");
      if (this.planning) throw new Error("正在拆解另一个目标。");
      if (typeof request.goal !== "string" || !request.goal.trim() || request.goal.length > 4000)
        throw new Error("请提供 1 至 4000 字的目标。");
      const controller = new AbortController();
      const pending = proposeWork(
        store,
        request.goal,
        this.model,
        controller.signal,
        { project: false, agent: false },
        undefined,
        true,
      );
      this.planning = {
        id: request.job ?? randomUUID(),
        controller,
        done: pending.then(
          () => {},
          () => {},
        ),
      };
      let run: WorkRun;
      try {
        run = await pending;
      } catch {
        if (controller.signal.aborted) return { ...this.view(), stopped: true as const };
        throw new Error("未生成可用的任务图，请检查模型或补充更明确的交付要求。");
      } finally {
        this.planning = undefined;
      }
      return this.view(run.id);
    }
    if (typeof request.id !== "string" || !request.id) throw new Error("请选择团队任务。");
    const run = store.workTeams.get(request.id);
    if (!run) throw new Error("找不到这项团队任务。");
    if (request.op === "pause") {
      const job = this.jobs.get(run.id);
      if (!job || job.id !== request.job) throw new Error("这轮任务已结束或已更新。");
      job.controller.abort();
      await job.done;
      return this.view(run.id);
    }
    if (typeof request.version !== "string") throw new Error("请刷新团队进度。");
    checkWorkVersion(run, request.version);
    if (this.jobs.has(run.id) || store.workTeams.active(run.id))
      throw new Error("团队仍在执行，请等本轮结束。");
    this.errors.delete(run.id);
    if (request.op === "limits") {
      const { width, maxCalls } = request;
      checkLimits(width, maxCalls);
      if (run.steps.some((s) => s.mode !== "text")) throw Error("只能对纯文本团队设置调用上限。");
      const token = randomUUID(),
        db = store.workTeams;
      if (!db.claim(run.id, token, Date.now(), 15000)) throw Error("团队正在运行，请稍后重试。");
      try {
        const current = db.get(run.id);
        if (!current) throw Error("请刷新团队进度。");
        checkWorkVersion(current, request.version);
        if (current.settings) Object.assign(current.settings, { width, maxCalls });
        else current.limits = { width, maxCalls };
        db.save(current, token, Date.now(), 15000);
      } finally {
        db.release(run.id, token);
      }
      return this.view(run.id);
    }
    if (request.op === "accept" || request.op === "correct" || request.op === "setReview") {
      changeText(store, run.id, request.key, request.version, request);
      return this.view(run.id, request.key);
    }
    if (request.op === "revise") {
      if (typeof request.note !== "string" || typeof request.key !== "string")
        throw new Error("请填写修改要求。");
      reviseWork(
        store,
        run.id,
        request.key,
        { text: request.note },
        run.revision ?? 0,
        request.version,
      );
      return this.view(run.id, request.key);
    }
    if (request.op === "answer") {
      const step = run.steps.find((s) => s.key === request.key);
      if (!step?.questionId || step.questionId !== request.code)
        throw new Error("这个问题已更新，请重新核对。");
      answerWorkInput(store, request.code, request.note, false, request.version);
      return this.view(run.id, request.key);
    }
    if (request.op !== "run" || run.steps.some((s) => s.mode !== "text"))
      throw new Error("协作页只能启动纯文本任务。请在对话中确认需要工具的任务。");
    checkLimits(
      request.width ?? run.settings?.width ?? 2,
      request.maxCalls ?? run.settings?.maxCalls ?? MAX_WORK_CALLS,
    );
    const included = scopeOf(run, request.through);
    const pending = run.steps.filter((s) => included.has(s.key) && s.state !== "done");
    if (!pending.length) throw new Error("选中的步骤已交付。");
    if (
      !pending.some(
        (s) =>
          !s.questionId &&
          !s.review &&
          prerequisites(s).every((k) => run.steps.find((d) => d.key === k)?.state === "done"),
      )
    )
      throw new Error(
        pending.some((s) => s.review) ? "请先核对待交付的草稿。" : "请先回答待补充的问题。",
      );
    const model = this.model;
    if (run.settings?.model && model.ref !== run.settings.model)
      throw new Error("请切回此团队原先使用的模型。");
    const controller = new AbortController();
    const done = runWork(
      store,
      run.id,
      { model },
      {
        signal: controller.signal,
        expectedVersion: request.version,
        ...(request.width !== undefined ? { width: request.width } : {}),
        ...(request.maxCalls !== undefined ? { maxCalls: request.maxCalls } : {}),
        ...(request.through !== undefined ? { through: request.through } : {}),
      },
    )
      .then(
        () => {},
        () => {
          if (this.errors.size >= 20) this.errors.clear();
          this.errors.set(run.id, "本轮协作已中断。请刷新进度后再试。");
        },
      )
      .finally(() => this.jobs.delete(run.id));
    this.jobs.set(run.id, { id: randomUUID(), controller, done });
    return this.view(run.id, request.through);
  }
}
export type WorkBoardView = Awaited<ReturnType<WorkBoard["handle"]>>;
