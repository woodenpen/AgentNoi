import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import type { Rules } from "./attention-policy.ts";
import { ATTENTION_KEY, type describeEntry, localInstant, localTime } from "./calendar.ts";
import { planTimes, type ReviewAdvice, reviewAdvice } from "./calendar-plan.ts";
import {
  DAY_LIMIT,
  decideFuture,
  type FutureChange,
  type FuturePlan,
  MINUTE,
  openPlan,
  readReview,
  reviewFormat,
  reviewInput,
  reviewPrompt,
  type TeamSignal,
  teamSignal,
} from "./future-policy.ts";
import {
  changeTiming,
  type ReviewTiming,
  recordMove,
  reviewTiming,
  type TimingChange,
} from "./future-rhythm.ts";
import type { HerdContext } from "./herd-context.ts";
import type { TeamModel } from "./team-model.ts";

const KEY = "noi.future-plans.v1";
type State = { day: string; spent: number; plans: FuturePlan[]; timing?: ReviewTiming };
type Entry = FuturePlan["history"][number];
type Review = ReturnType<typeof readReview>;
type Event = ReturnType<typeof describeEntry>;
const closed = (p: FuturePlan, phase: FuturePlan["phase"]) => {
  p.phase = phase;
  p.nextAt = undefined;
  p.suggestedAt = undefined;
  p.next = "";
  p.question = undefined;
  p.questionId = undefined;
  p.lease = undefined;
  p.paused = false;
};
function stamp(p: FuturePlan, actor: Entry["actor"], reason: string, at: number) {
  p.version++;
  p.history = [
    ...p.history.slice(-19),
    { version: p.version, actor, reason, at, next: p.next || undefined, nextAt: p.nextAt },
  ];
}
// Use the plan ID for questions saved before per-question codes existed.
function answerCode(p: FuturePlan) {
  return p.questionId ?? p.id;
}
function superseded(p: FuturePlan, team: TeamSignal) {
  return p.trigger === "delivery" && !!p.observed && p.observed !== team?.stamp;
}
function invalidate(p: FuturePlan) {
  p.observed = undefined;
  p.phase = "active";
  p.question = undefined;
  p.questionId = undefined;
  p.deliveryAnswers = undefined;
  p.draft = "";
  p.suggestedAt = undefined;
  p.waitForChange = false;
  if (!p.pinned) p.nextAt = undefined;
  p.next = "收到新版本后重新跟进";
}
function local(at: number) {
  return localTime(new Date(at));
}

type Wake = { id: string; delivery: boolean; ownerVersion: number | undefined };

/** The mailbox clock and targeted save hints drive these plans. Only an owner operation can start a
 * plan. A review can change one next check, never an owner's timer or a team. */
export class FuturePlanner {
  private stopped = true;
  private unsubscribe?: (() => void) | undefined;
  private readonly watched = new Map<string, string[]>();
  private readonly wakes = new Map<string, Wake>();
  private wakeQueued = false;
  private current: { id: string; cancel: AbortController } | undefined;
  private pending: Promise<void> | undefined;
  private readonly detached = AsyncLocalStorage.snapshot();
  private readonly ctx: HerdContext;
  private readonly events: () => Event[];
  private readonly changed: () => void;
  constructor(ctx: HerdContext, events: () => Event[], changed: () => void) {
    this.ctx = ctx;
    this.events = events;
    this.changed = changed;
  }

  start() {
    this.stopped = false;
    this.watch(this.state());
    this.unsubscribe ??= this.ctx.store.workTeams.onSaved((id) => {
      for (const plan of this.watched.get(id) ?? []) this.wake(plan);
    });
    this.calendarChanged();
  }

  /** Keep one hint per plan. Re-read committed state only after the previous
   * review returns. Neither a team write nor a direct request runs a different plan. */
  private wake(id: string, ownerVersion?: number) {
    if (this.stopped) return;
    const prior = this.wakes.get(id);
    this.wakes.set(id, {
      id,
      ownerVersion: ownerVersion ?? prior?.ownerVersion,
      delivery: ownerVersion === undefined || !!prior?.delivery,
    });
    this.drain();
  }
  private drain() {
    if (this.stopped || this.wakeQueued || !this.wakes.size) return;
    this.wakeQueued = true;
    this.detached(
      () =>
        void Promise.resolve(this.pending).then(() => {
          this.wakeQueued = false;
          if (this.stopped) return;
          if (this.pending) {
            this.drain();
            return;
          }
          const hint = this.wakes.values().next().value;
          if (!hint) return;
          this.wakes.delete(hint.id);
          void this.pass(hint).then(() => this.drain());
        }),
    );
  }
  async stop() {
    this.stopped = true;
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    this.wakes.clear();
    this.watched.clear();
    this.interrupt();
    await this.pending;
  }
  interrupt(id?: string) {
    if (this.current && (!id || id === this.current.id)) this.current.cancel.abort();
  }
  private state(): State {
    const day = localTime(this.ctx.clock.now()).slice(0, 10);
    const saved = this.ctx.store.getState<State>(KEY) ?? { day, spent: 0, plans: [] };
    if (saved.day < day) {
      saved.day = day;
      saved.spent = 0;
    }
    return saved;
  }
  private rules(): Rules {
    return this.ctx.store.getState<Rules>(ATTENTION_KEY) ?? { paused: false, rules: [] };
  }
  private watch(state: State) {
    this.watched.clear();
    for (const p of state.plans) {
      if (p.team && p.trigger === "delivery" && openPlan(p)) {
        this.watched.set(p.team, [...(this.watched.get(p.team) ?? []), p.id]);
      }
    }
  }
  private save(state: State, notice?: string) {
    const { store, clock } = this.ctx;
    const at = clock.now();
    if (state.timing)
      state.timing.moves = state.timing.moves.filter((m) => m.at > +at - 30 * 86400000);
    store.commitCalendar(
      () => store.setState(KEY, state, at),
      notice ? { at, text: store.memory.redact(notice) } : undefined,
    );
    this.watch(state);
    if (notice) {
      this.ctx.outbox.wake();
      this.ctx.opts.herderTurnAdded?.();
    }
    this.changed();
  }
  /** Move only automatic reviews. Rebuild the candidate set in deadline order.
   * A new appointment can displace several checks, but never a pinned one. */
  private reflow(state: State, timingEdit = false) {
    const now = +this.ctx.clock.now();
    const flexible = state.plans
      .filter(
        (p) =>
          p.phase === "active" &&
          !p.paused &&
          !p.pinned &&
          !p.lease &&
          p.until > now &&
          p.suggestedAt !== undefined &&
          (p.nextAt === undefined || p.nextAt > now),
      )
      .sort(
        (a, b) =>
          a.until - b.until ||
          (a.suggestedAt ?? 0) - (b.suggestedAt ?? 0) ||
          a.id.localeCompare(b.id),
      );
    if (!flexible.length) return false;
    const rules = this.rules();
    const reserved = state.plans.filter((p) => !flexible.includes(p));
    const events = this.events();
    let changed = false;
    for (const p of flexible) {
      const earliest = Math.max(p.suggestedAt ?? 0, Math.ceil((now + 1) / MINUTE) * MINUTE);
      const next = this.findSlot(
        now,
        rules,
        events,
        reserved,
        earliest,
        p.until,
        state.timing?.hour,
      );
      reserved.push(p);
      if (next === p.nextAt) continue;
      p.nextAt = next;
      stamp(
        p,
        "host",
        next === undefined
          ? "日程已满，空出时间后会自动重排"
          : timingEdit
            ? "已按新的复盘偏好调整时间"
            : state.timing?.hour === new Date(next).getHours() && next !== p.suggestedAt
              ? "日程变化，优先安排在你偏好的时段"
              : next === p.suggestedAt
                ? "日程空出，恢复原定复盘时间"
                : "日程变化，复盘已移至可用时段",
        now,
      );
      changed = true;
    }
    return changed;
  }
  private findSlot(
    now: number,
    rules: Rules,
    events: Event[],
    plans: FuturePlan[],
    start: number,
    end: number,
    preferredHour?: number,
  ) {
    try {
      return planTimes(
        {
          now,
          rules: rules.rules,
          quiet: rules.quiet,
          preferredHour,
          calendar: { events, future: { plans } },
        },
        start,
        end,
        1,
      )[0];
    } catch {
      return undefined;
    }
  }
  timing(change: TimingChange) {
    if (this.stopped) throw Error("请先启动助手。");
    const state = this.state();
    const prior = state.timing?.hour;
    state.timing = changeTiming(state.timing, change, +this.ctx.clock.now());
    if (prior !== state.timing.hour) this.reflow(state, true);
    this.save(state);
  }
  calendarChanged() {
    if (this.stopped) return;
    const state = this.state();
    if (this.reflow(state)) this.save(state);
  }
  private decision(p: FuturePlan, state: State, team: TeamSignal) {
    return decideFuture({
      p,
      team,
      now: this.ctx.clock.now(),
      rules: this.rules(),
      spent: state.spent,
    });
  }
  /** Only the owner's local calendar supplies constraints. A candidate is not a reservation. */
  private checkSlot(
    state: State,
    start: number,
    until: number,
    id?: string,
    events = this.events(),
  ) {
    const rules = this.rules();
    return reviewAdvice(
      {
        now: +this.ctx.clock.now(),
        rules: rules.rules,
        quiet: rules.quiet,
        calendar: { events, future: { plans: state.plans.filter((row) => row.id !== id) } },
      },
      start,
      until,
      state.spent >= DAY_LIMIT,
    );
  }
  preview(at: string, until: string, id?: string) {
    const state = this.state();
    const start = +localInstant(at),
      end = +localInstant(until),
      now = +this.ctx.clock.now();
    if (start <= now || start >= end || end > now + 31 * 86400000)
      throw Error("请选择未来 31 天内的时间，复盘须早于截止时间。");
    if (id !== undefined && !state.plans.some((p) => p.id === id && openPlan(p)))
      throw Error("计划已变化或结束，请刷新后再操作。");
    return this.checkSlot(state, start, end, id);
  }
  private advice(state: State, p: FuturePlan, events?: Event[]): ReviewAdvice | undefined {
    const now = +this.ctx.clock.now();
    if (
      p.phase !== "active" ||
      p.paused ||
      p.until <= now ||
      p.used >= p.limit ||
      (p.lease ?? 0) > now
    )
      return undefined;
    if (!p.pinned && p.suggestedAt !== undefined && p.nextAt === undefined)
      return { issue: "noSlot" };
    if (!p.pinned || p.nextAt === undefined) return undefined;
    // Once due, never propose moving a runnable review just because another timer is near it.
    const due = p.nextAt <= now;
    const at = due ? Math.floor(now / MINUTE) * MINUTE : p.nextAt;
    const advice = this.checkSlot(state, at, p.until, p.id, events);
    if (due && advice?.issue !== "quiet" && advice?.issue !== "cap") return undefined;
    return advice;
  }
  view(events?: Event[]) {
    const state = this.state();
    return {
      spent: state.spent,
      limit: DAY_LIMIT,
      timing: reviewTiming(state.timing, +this.ctx.clock.now()),
      plans: state.plans.map((p) => {
        const team = teamSignal(this.ctx.store, p);
        const outdated = superseded(p, team);
        // The caller receives a detached snapshot. Only a tick persists this transition.
        if (outdated && openPlan(p)) invalidate(p);
        return {
          outdated,
          ...p,
          observed: undefined,
          advice:
            !outdated && team?.status !== "missing" ? this.advice(state, p, events) : undefined,
          decision: this.decision(p, state, team),
          teamStatus: team?.status,
          teamTitle: team?.title,
        };
      }),
    };
  }
  describe(id?: string) {
    const { plans, spent, limit } = this.view();
    const selected = id ? plans.filter((p) => p.id === id) : plans.filter(openPlan);
    return JSON.stringify({
      now: localTime(this.ctx.clock.now()),
      spent,
      limit,
      plans: selected.map((p) => ({
        id: p.id,
        version: p.version,
        goal: p.goal,
        phase: p.phase,
        paused: p.paused,
        team: p.team,
        step: p.step,
        trigger: p.trigger,
        outdated: p.outdated,
        teamStatus: p.teamStatus,
        next: p.next,
        at: p.nextAt === undefined ? undefined : local(p.nextAt),
        until: local(p.until),
        checksLeft: p.limit - p.used,
        question: p.question,
        reason: p.decision.reason,
        latest: p.history.at(-1)?.reason,
        ...(id ? { draft: p.draft, feedback: p.feedback } : {}),
      })),
    });
  }
  private pendingInputs() {
    const { store, clock } = this.ctx;
    return this.state().plans.filter((p): p is FuturePlan & { question: string } => {
      if (p.phase !== "asking" || !p.question || p.until <= +clock.now()) return false;
      if (!p.team) return true;
      const team = teamSignal(store, p);
      return team?.status !== "missing" && !superseded(p, team);
    });
  }
  openInputs() {
    return this.pendingInputs().map(({ id, goal, question, until }) => ({
      id,
      goal,
      question,
      until,
    }));
  }

  /** Owner commands go straight to one persisted question, even after a restart. */
  questions(code?: string, answer?: string): string {
    const en = this.ctx.opts.locale === "en";
    const pending = this.pendingInputs();
    if (code === undefined) {
      if (!pending.length) return "";
      return pending
        .map((p) =>
          [
            `${p.goal.slice(0, 80)} · ${local(p.until)}`,
            p.question?.slice(0, 320),
            `/team answer ${answerCode(p)} ${en ? "YOUR_ANSWER" : "你的回答"}`,
          ].join("\n"),
        )
        .join("\n\n");
    }
    if (!code || !answer?.trim())
      throw new Error(en ? "/team answer CODE YOUR_ANSWER" : "/team answer 问题码 你的回答");
    const matches = pending.filter((p) => answerCode(p) === code.toLowerCase());
    const p = matches[0];
    if (!p || matches.length !== 1)
      throw new Error(
        en
          ? "No matching open question. Check /team pending."
          : "问题码已失效或不匹配，请用 /team pending 查看。",
      );
    this.change({ op: "revise", id: p.id, version: p.version, note: answer });
    const paused = p.paused || this.rules().paused;
    return [
      en ? "Answer saved" : "已记录回答",
      p.goal.slice(0, 80),
      paused ? (en ? "Still paused" : "保持暂停") : "",
    ]
      .filter(Boolean)
      .join(" · ");
  }

  change(change: FutureChange, source: "desktop" | "chat" = "chat"): string {
    if (this.stopped) throw Error("请先启动助手。");
    const state = this.state(),
      now = +this.ctx.clock.now();
    const clean = (s: string) => {
      if (typeof s !== "string" || !s.trim() || s.length > 1200)
        throw Error("请填写 1 到 1200 字的目标或补充信息。");
      return this.ctx.store.memory.redact(s.trim());
    };
    const time = (at: string, until: number) => {
      const value = +localInstant(at);
      if (value <= now || value >= until) throw Error("请选择截止前的未来时间。");
      if (
        (change.op === "create" || change.op === "revise") &&
        change.requireFree &&
        this.checkSlot(state, value, until, change.op === "revise" ? change.id : undefined)
      )
        throw Error("所选空档已变化，请重新检查时间。");
      return value;
    };
    let p: FuturePlan, reason: string;
    if (change.op === "create") {
      const goal = clean(change.goal),
        until = +localInstant(change.until),
        limit = change.limit ?? 4;
      if (!Number.isInteger(limit) || limit < 1 || limit > 8)
        throw Error("请选择 1 到 8 次自主复盘。");
      if (until <= now + MINUTE || until > now + 31 * 86400000)
        throw Error("截止时间应在未来 1 分钟至 31 天内。");
      if (
        change.team !== undefined &&
        (!change.team ||
          typeof change.team !== "string" ||
          !this.ctx.store.workTeams.get(change.team))
      )
        throw Error("请选择现有团队任务。");
      if (change.trigger !== undefined && (change.trigger !== "delivery" || !change.team))
        throw Error("交付后跟进需要关联团队任务。");
      if (
        change.step !== undefined &&
        (change.trigger !== "delivery" ||
          !change.team ||
          !this.ctx.store.workTeams.get(change.team)?.steps.some((s) => s.key === change.step))
      )
        throw Error("请选择这个团队中要等待的步骤。");
      if (state.plans.filter(openPlan).length >= 8) throw Error("最多同时跟进 8 个目标。");
      if (
        state.plans.some(
          (item) =>
            openPlan(item) &&
            item.goal === goal &&
            item.team === change.team &&
            item.step === change.step,
        )
      )
        throw Error("这个目标已有计划，请调整原计划。");
      p = {
        id: randomUUID().slice(0, 12),
        version: 0,
        phase: "active",
        goal,
        team: change.team,
        trigger: change.trigger,
        step: change.step,
        until,
        limit,
        used: 0,
        paused: false,
        pinned: !!change.at,
        nextAt: change.at ? time(change.at, until) : change.trigger ? undefined : now,
        next: change.trigger
          ? "收到指定交付后，按你的要求跟进"
          : "检查现有信息，推进目标并确定下一步",
        draft: "",
        history: [],
        feedback: [],
      };
      let kept = 0;
      state.plans = [p, ...state.plans.filter((row) => openPlan(row) || ++kept <= 24)];
      reason = change.trigger
        ? `已约定在${p.step ? `步骤 ${p.step}` : "整个团队"}交付后跟进`
        : "已委托 Noi 持续跟进";
    } else {
      const target = state.plans.find((plan) => plan.id === change.id);
      if (!target || target.version !== change.version || !openPlan(target))
        throw Error("计划已变化或结束，请刷新后再操作。");
      p = target;
      if (change.op === "repair" || change.op === "extend") {
        if (source !== "desktop") throw Error("请在桌面自主计划中确认。");
        if (
          p.phase !== "active" ||
          p.used >= p.limit ||
          p.until <= now ||
          (p.lease ?? 0) > now ||
          superseded(p, teamSignal(this.ctx.store, p))
        )
          throw Error("计划已变化或正在执行，请刷新后再操作。");
        if (change.op === "extend") {
          const until = +localInstant(change.until);
          if (until <= p.until || until > now + 31 * 86400000)
            throw Error("请选择比原截止时间更晚、且在未来 31 天内的时间。");
          p.until = until;
          reason = `你将截止时间延至 ${local(until)}，复盘次数不变`;
        } else {
          const suggested = this.advice(state, p)?.alternative;
          if (suggested === undefined || change.alternative !== suggested || suggested <= now)
            throw Error("可用时间已变化，请刷新后再选择。");
          p.nextAt = suggested;
          reason = "你已采纳避开冲突的时间，保留其他要求";
        }
      } else if (change.op === "stop") {
        closed(p, "stopped");
        reason = "你已终止跟进";
      } else if (change.op === "pause" || change.op === "resume") {
        p.paused = change.op === "pause";
        reason = p.paused ? "你已暂停" : "你已恢复跟进";
      } else if (change.op === "revise" || change.op === "now") {
        const team = teamSignal(this.ctx.store, p);
        if (superseded(p, team)) throw Error("交付版本已变化，请刷新后再操作。");
        if (change.op === "now" && p.trigger && team?.status !== "delivered")
          throw Error("指定交付还未完成，请先在团队协作中查看进度。");
        if (!change.note && !change.at && change.op === "revise")
          throw Error("请补充信息或指定新的时间。");
        if (p.phase === "asking" && !change.note) throw Error("请先补充信息再继续。");
        if (p.used >= p.limit || now >= p.until) throw Error("计划已达到上限，请重新委托。");
        if (change.note) {
          const update = clean(change.note);
          const answer = p.question ? `Noi 提问「${p.question}」\n用户补充「${update}」` : update;
          if (p.trigger && p.question)
            p.deliveryAnswers = [...(p.deliveryAnswers ?? []).slice(-5), answer];
          else p.feedback = [...p.feedback.slice(-5), answer];
          p.next = "依照最新补充继续工作";
        }
        // Adding information alone must not override an explicit appointment.
        if (change.at || change.op === "now" || !p.pinned || (p.nextAt ?? 0) <= now) {
          const from = p.nextAt;
          p.nextAt = change.at
            ? time(change.at, p.until)
            : p.trigger && team?.status !== "delivered"
              ? undefined
              : now;
          p.pinned = !!change.at;
          // Only a physical edit in the owner's calendar is a preference signal.
          if (
            source === "desktop" &&
            change.op === "revise" &&
            !change.requireFree &&
            change.at &&
            from !== undefined &&
            p.nextAt !== undefined
          ) {
            state.timing = recordMove(state.timing, p.id, now, from, p.nextAt);
          }
        }
        p.waitForChange = false;
        p.suggestedAt = undefined;
        p.phase = "active";
        p.question = undefined;
        p.questionId = undefined;
        reason = change.at
          ? "你已指定新的复盘时间"
          : change.note
            ? "你已补充信息"
            : "你要求立即复盘";
        if (change.note) reason += ` · ${clean(change.note)}`;
      } else throw Error("未知计划操作。");
      p.lease = undefined;
      this.interrupt(p.id);
    }
    stamp(p, "owner", reason, now);
    this.reflow(state);
    this.save(state);
    if (
      change.op !== "extend" &&
      !p.paused &&
      openPlan(p) &&
      ((p.nextAt !== undefined && p.nextAt <= now) || (p.trigger && !p.pinned))
    )
      this.wake(p.id, p.version);
    return this.describe(p.id);
  }

  /** A slow review must never block other timers or the owner's inbox. */
  tick(): Promise<void> {
    return this.pass();
  }
  private pass(hint?: Wake): Promise<void> {
    if (this.stopped) return Promise.resolve();
    if (!this.pending)
      this.pending = this.run(hint)
        .catch(() => {
          this.ctx.store.audit("future.review-error", {});
        })
        .finally(() => {
          this.pending = undefined;
        });
    return this.pending;
  }
  private async run(hint?: Wake) {
    const state = this.state(),
      now = +this.ctx.clock.now();
    const active = state.plans
      .filter((p) => openPlan(p) && (!hint || hint.id === p.id))
      .sort((a, b) => (a.nextAt ?? Infinity) - (b.nextAt ?? Infinity) || a.until - b.until);
    for (const p of active) {
      const fromOwner = hint?.ownerVersion === p.version;
      if (hint && !fromOwner && (!hint.delivery || p.trigger !== "delivery")) continue;
      const team = teamSignal(this.ctx.store, p);
      if (superseded(p, team) && (p.lease ?? 0) <= now) {
        invalidate(p);
        stamp(p, "host", "原交付已变化，撤回旧问题和草稿，保留你的通用要求", now);
        this.save(state);
      }
      const { intent, reason } = this.decision(p, state, team);
      if (intent === "expired" || intent === "missing" || intent === "exhausted") {
        closed(p, intent === "missing" ? "stopped" : intent);
        stamp(p, "host", reason, now);
        this.save(state);
        continue;
      }
      if (intent === "still") {
        // No new slot to reserve. The next team transition wakes this plan.
        p.nextAt = undefined;
        stamp(p, "host", reason, now);
        this.save(state);
        continue;
      }
      if (intent !== "review" && intent !== "changed" && intent !== "ready") continue;
      // A sibling save cannot accelerate an ordinary follow-up on a version already seen.
      if (hint && !fromOwner && p.observed !== undefined) continue;
      const model = this.ctx.opts.teamModel?.();
      if (!model) {
        if (p.history.at(-1)?.reason !== "等待可用的主管模型") {
          stamp(p, "host", "等待可用的主管模型", now);
          this.save(state);
        }
        continue;
      }
      // Charge the attempt before model I/O. A lost process leaves a short lease, not
      // an unlimited retry loop. Only one plan starts per mailbox pass.
      p.lease = now + 2 * MINUTE;
      p.used++;
      p.version++;
      state.spent++;
      this.save(state);
      await this.review(p, team, model, intent);
      return;
    }
  }

  private async review(
    claim: FuturePlan,
    team: TeamSignal,
    model: TeamModel,
    intent: "review" | "changed" | "ready",
  ) {
    const cancel = new AbortController();
    this.current = { id: claim.id, cancel };
    const signal = AbortSignal.any([cancel.signal, AbortSignal.timeout(45000)]);
    let result: Review | undefined;
    try {
      const reply = await Promise.race([
        model.complete(
          reviewPrompt,
          reviewInput(claim, this.ctx.clock.now(), team),
          signal,
          reviewFormat,
        ),
        new Promise<never>((_, reject) =>
          signal.addEventListener("abort", () => reject(Error("aborted")), { once: true }),
        ),
      ]);
      signal.throwIfAborted();
      result = readReview(reply, this.ctx.store);
    } catch {
      // Never publish raw transport errors or unvalidated model content.
    } finally {
      this.current = undefined;
    }
    const state = this.state(),
      now = +this.ctx.clock.now();
    const p = state.plans.find((row) => row.id === claim.id);
    if (!p || p.version !== claim.version || !openPlan(p)) return;
    p.lease = undefined;
    const actual = teamSignal(this.ctx.store, p);
    const decision = this.decision(p, { ...state, spent: 0 }, actual);
    if (now >= p.until || actual?.status === "missing") {
      closed(p, now >= p.until ? "expired" : "stopped");
      stamp(p, "host", "计划已过期或任务已移除，丢弃过时结果", now);
      this.save(state);
      return;
    }
    if (
      cancel.signal.aborted ||
      this.stopped ||
      ["paused", "quiet"].includes(decision.intent) ||
      team?.stamp !== actual?.stamp ||
      this.ctx.opts.teamModel?.()?.ref !== model.ref
    ) {
      stamp(p, "host", "计划、团队或模型状态已变化，未采用旧结果", now);
      this.save(state);
      return;
    }
    p.pinned = false;
    p.suggestedAt = undefined;
    if (!p.trigger || (result && result.action !== "wait")) p.observed = actual?.stamp;
    let notice: string | undefined;
    if (!result || (result.action === "wait" && (!actual || actual.status === "delivered"))) {
      if (p.used >= p.limit) {
        closed(p, "exhausted");
        notice = "复盘未得到有效结果，次数已用完。";
      } else {
        p.paused = true;
        notice = "复盘未得到有效结果，已暂停。可在自主计划中恢复。";
      }
      stamp(p, "host", notice, now);
    } else {
      const { action, text, reason, next, minutes } = result;
      let why =
        intent === "changed"
          ? `团队进度变化，提前复盘。${reason}`
          : intent === "ready"
            ? `收到指定交付。${reason}`
            : reason;
      if (action === "finish") {
        p.draft = text;
        closed(p, "finished");
        notice = text;
      } else {
        if (action === "advance") p.draft = text;
        p.waitForChange = false;
        if (p.used >= p.limit) {
          closed(p, "exhausted");
          notice = ["本轮跟进次数已用完。", action === "ask" ? text : p.draft || reason].join("\n");
          why += " · 已到次数上限";
        } else if (action === "ask") {
          p.phase = "asking";
          p.nextAt = undefined;
          p.question = text;
          p.next = "等待你的补充";
          notice = text;
        } else {
          p.next = next;
          p.waitForChange = action === "wait";
          const earliest = Math.ceil((now + Math.max(10, minutes) * MINUTE) / MINUTE) * MINUTE;
          const rules = this.rules();
          // The model proposes a delay. Only the host sees actual calendar entries.
          const slot = this.findSlot(
            now,
            rules,
            this.events(),
            state.plans.filter((row) => row.id !== p.id),
            earliest,
            p.until,
            action === "advance" ? state.timing?.hour : undefined,
          );
          if (slot !== undefined) {
            p.nextAt = slot;
            if (action === "advance") p.suggestedAt = earliest;
            if (slot !== earliest)
              why +=
                action === "advance" && state.timing?.hour === new Date(slot).getHours()
                  ? " · 优先安排在你偏好的复盘时段"
                  : " · 已避开其他日程或免打扰";
          } else {
            if (action === "wait") {
              p.nextAt = undefined;
              why += " · 截止前仅等团队进展";
            } else {
              // Keep the draft and its earliest review. Calendar edits can now recover
              // even the very first unsuccessful search, without a fake question.
              p.suggestedAt = earliest;
              p.nextAt = undefined;
              notice = "截止前暂无复盘空档。日程空出后会自动重排，也可以在自主计划中延长截止时间。";
              why += " · 可用时间不足";
            }
          }
        }
      }
      stamp(p, "noi", why, now);
    }
    if (p.phase === "asking" && notice && p.question) {
      let code = randomUUID().slice(0, 8);
      while (state.plans.some((row) => row.questionId === code)) code = randomUUID().slice(0, 8);
      p.questionId = code;
      const hint = this.ctx.opts.locale === "en" ? "Reply with" : "回复";
      const answer = this.ctx.opts.locale === "en" ? "YOUR_ANSWER" : "你的回答";
      notice = `${notice}\n\n${hint} /team answer ${code} ${answer}`;
    }
    const label =
      p.phase === "finished" ? "跟进结果" : p.phase === "asking" ? "需要你补充" : "跟进状态";
    this.save(state, notice ? `${label} · ${p.goal.slice(0, 90)}\n${notice}` : undefined);
  }
}
