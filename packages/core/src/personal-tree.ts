import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { inspectRule, isQuiet, type Rule, type Rules, treeExamples } from "./attention-policy.ts";
import {
  type CalendarChange,
  type CalendarRecord,
  ATTENTION_KEY as KEY,
  recordCalendar,
} from "./calendar.ts";
import { checkPlan } from "./calendar-plan.ts";
import type { Timer } from "./clock.ts";
import type { HerdContext } from "./herd-context.ts";
import { workStatus } from "./work-plan.ts";

const MAX_RULES = 12;
export type TreeAction =
  | { op: "reviewPreview"; at: string; until: string; id?: string }
  | { op: "calendar"; change: CalendarChange }
  | { op: "pause" | "resume" }
  | { op: "quiet"; range: string }
  | { op: "remove"; id: string }
  | { op: "remind" | "every"; wait: string; note: string }
  | { op: "after"; team: string; note: string }
  | { op: "watch"; team: string; wait: string };

export type TreeView = ReturnType<PersonalTree["dashboard"]>;

/** Use the same command handler for both owner surfaces. Never accept a raw command over IPC. */
function commandFor(action: TreeAction) {
  const arg = (s: string) => {
    if (typeof s !== "string" || !/^\S{1,120}$/.test(s)) throw new Error("请检查时间或任务编号。");
    return s;
  };
  const note = (s: string) => {
    if (typeof s !== "string" || !s.trim() || s.length > 120)
      throw new Error("请填写 1 到 120 个字符的提醒内容。");
    return s.trim();
  };
  switch (action.op) {
    case "pause":
    case "resume":
      return action.op;
    case "quiet":
      return `quiet ${arg(action.range)}`;
    case "remove":
      return `remove ${arg(action.id)}`;
    case "remind":
    case "every":
      return [action.op, arg(action.wait), note(action.note)].join(" ");
    case "after":
      return ["after", arg(action.team), note(action.note)].join(" ");
    case "watch":
      return ["watch", arg(action.team), arg(action.wait)].join(" ");
    default:
      throw new Error("未知行为树操作。");
  }
}
const HELP = [
  "/team tree remind 30s 起来活动一下\n/team tree every 45m 休息一下\n/team tree watch 任务ID 20m（受阻或到期未交付时提醒一次）\n/team tree after 任务ID 交付后提醒我验收\n/team tree quiet 23:00-08:00 | off\n/team tree list · why · pause · resume · remove 规则ID",
  "/team tree remind 30s Take a break\n/team tree every 45m Stretch\n/team tree watch TEAM_ID 20m (alert once if blocked or overdue)\n/team tree after TEAM_ID Review the delivery\n/team tree quiet 23:00-08:00 | off\n/team tree list · why · pause · resume · remove RULE_ID",
] as const;

function duration(raw: string, repeat: boolean, en: boolean) {
  const match = /^([1-9]\d{0,7})(s|m|h|d)$/.exec(raw);
  const unit = match?.[2];
  const ms =
    Number(match?.[1]) *
    (unit === "d" ? 86400000 : unit === "h" ? 3600000 : unit === "m" ? 60000 : 1000);
  if (!Number.isFinite(ms) || ms < (repeat ? 60000 : 5000) || ms > 365 * 86400000)
    throw new Error(
      en
        ? "Use 5s to 365d. Repeats need at least 1m."
        : "请用 5s 到 365d 之间的时长，重复提醒最短为 1m。",
    );
  return ms;
}

function dueLabel(ms: number) {
  const d = new Date(ms);
  return `${d.getMonth() + 1}/${d.getDate()} ${d.toTimeString().slice(0, 8)}`;
}

function ruleLabel(rule: Rule, en: boolean) {
  if (rule.kind === "watch") return en ? "Watch" : "任务催办";
  if (rule.kind === "after") return en ? "After delivery" : "交付后提醒";
  if (!rule.repeat) return en ? "Once" : "单次提醒";
  for (const [unit, scale] of [
    ["d", 86400000],
    ["h", 3600000],
    ["m", 60000],
    ["s", 1000],
  ] as const) {
    if (rule.repeat % scale === 0) return `${en ? "Every " : "每 "}${rule.repeat / scale}${unit}`;
  }
  return en ? "Repeat" : "重复提醒";
}

/** Only a running owner host can edit the rules. The scheduler never calls a model. */
export class PersonalTree {
  private readonly ctx: HerdContext;
  private timer: Timer | undefined;
  private active = false;
  // A future reminder is a fresh notice, even when it was set by a QQ reply.
  private readonly detached = AsyncLocalStorage.snapshot();

  constructor(ctx: HerdContext) {
    this.ctx = ctx;
  }
  private get en() {
    return this.ctx.opts.locale === "en";
  }
  private load(): Rules {
    return this.ctx.store.getState<Rules>(KEY) ?? { paused: false, rules: [] };
  }
  dashboard(action?: TreeAction) {
    if (!this.active) throw new Error("请在运行中的助手里管理行为树。");
    const mailbox = this.ctx.mailbox();
    if (action?.op === "reviewPreview") {
      if (!mailbox) throw new Error("请先启动本机信箱。");
      return this.snapshot({ advice: mailbox.future.preview(action.at, action.until, action.id) });
    }
    if (action?.op === "calendar") {
      if (!mailbox) throw new Error("请先启动本机信箱。");
      const change = action.change;
      if (change.op === "save" && change.fromPlan) checkPlan(this.snapshot(), change.items);
      mailbox.changeCalendar(change);
    } else if (action) this.command(commandFor(action));
    return this.snapshot();
  }
  private snapshot(preview?: { advice: import("./calendar-plan.ts").ReviewAdvice | undefined }) {
    const mailbox = this.ctx.mailbox();
    const { store, clock } = this.ctx;
    const state = this.load();
    const now = clock.now();
    const title = (goal: string) => store.memory.redact(goal).slice(0, 90);
    return {
      paused: state.paused,
      calendar: mailbox?.calendar(),
      ...(preview ? { reviewPreview: preview } : {}),
      quiet: state.quiet,
      muted: isQuiet(state.quiet, now),
      now: now.getTime(),
      limit: MAX_RULES,
      examples: treeExamples(this.en),
      rules: state.rules.map((rule) => {
        const { reason, effect, intent, trace } = inspectRule(store, state, rule, now, this.en);
        const target = rule.kind === "remind" ? undefined : store.workTeams.get(rule.team);
        return { ...rule, reason, effect, intent, trace, goal: target && title(target.goal) };
      }),
      teams: store.workTeams.recent().flatMap((run) => {
        const status = workStatus(run);
        return status === "delivered"
          ? []
          : [
              {
                id: run.id,
                goal: title(run.goal),
                status,
                steps: run.steps.map((s) => ({ key: s.key, task: title(s.task), state: s.state })),
              },
            ];
      }),
    };
  }
  start() {
    this.active = true;
    this.arm(this.load());
  }
  stop() {
    this.active = false;
    this.timer?.cancel();
    this.timer = undefined;
  }
  private arm(state: Rules) {
    this.timer?.cancel();
    this.timer = undefined;
    if (!this.active || state.paused || !state.rules.length) return;
    const now = this.ctx.clock.now();
    // Recheck team state while watched. A sleeping host catches up from wall time.
    const delay = isQuiet(state.quiet, now)
      ? 60000 - now.getSeconds() * 1000 - now.getMilliseconds()
      : Math.min(
          60000,
          ...state.rules.map((r) =>
            r.kind === "remind"
              ? r.due - now.getTime()
              : r.kind === "watch"
                ? Math.min(5000, r.due - now.getTime())
                : 5000,
          ),
        );
    this.timer = this.ctx.clock.after(Math.max(1, delay), () => this.detached(() => this.tick()));
  }

  private tick() {
    if (!this.active) return;
    const { store, clock, outbox, opts } = this.ctx;
    try {
      const old = this.load(),
        now = clock.now();
      const retained: Rule[] = [],
        notices: string[] = [];
      const history: CalendarRecord[] = [];
      for (const rule of old.rules) {
        const result = inspectRule(store, old, rule, now, this.en);
        if (result.status !== "success") {
          retained.push(rule);
          continue;
        }
        const title =
          rule.kind === "watch" ? (store.workTeams.get(rule.team)?.goal ?? rule.team) : rule.note;
        history.push({
          id: rule.id,
          title: store.memory.redact(title).slice(0, 90),
          scheduled: "due" in rule ? rule.due : now.getTime(),
          at: now.getTime(),
          outcome: result.notice ? "reminded" : "skipped",
          reason: result.reason,
        });
        if (result.notice) notices.push(result.notice);
        if (rule.kind === "remind" && rule.repeat) {
          const periods = Math.floor((now.getTime() - rule.due) / rule.repeat) + 1;
          retained.push({ ...rule, due: rule.due + periods * rule.repeat });
        }
      }
      const next = { ...old, rules: retained };
      const text = notices.length
        ? `${this.en ? "Reminder" : "提醒"} · ${notices.join("\n\n")}`
        : "";
      if (
        history.length &&
        !store.advanceWithNotice(KEY, old, next, store.memory.redact(text), now, () => {
          for (const item of history) recordCalendar(store, item);
        })
      ) {
        this.arm(this.load());
        return;
      }
      if (text) {
        outbox.wake();
        opts.herderTurnAdded?.();
      }
      this.arm(next);
    } catch {
      store.audit("tree.tick.error", {});
      this.timer = clock.after(30000, () => this.tick());
    }
  }

  private describe(state: Rules, now: Date, explain: boolean) {
    const en = this.en;
    const rows = [state.paused ? (en ? "Paused" : "已暂停") : en ? "Active" : "已开启"];
    if (state.quiet) rows.push(`${en ? "Quiet hours" : "免打扰"} ${state.quiet}`);
    if (!state.rules.length) rows.push(en ? "No rules." : "暂无规则。");
    for (const r of state.rules) {
      const time = "due" in r ? ` · ${dueLabel(r.due)}` : "";
      const target =
        r.kind === "remind" ? r.note : `${r.team}${r.kind === "after" ? ` · ${r.note}` : ""}`;
      const reason = explain ? ` · ${inspectRule(this.ctx.store, state, r, now, en).reason}` : "";
      rows.push(`${r.id} · ${ruleLabel(r, en)}${time} · ${target}${reason}`);
    }
    return rows.join("\n");
  }

  command(input: string): string {
    const { store, clock } = this.ctx;
    const now = clock.now(),
      state = this.load(),
      en = this.en;
    const [op = "", arg = "", ...words] = input.trim().split(/\s+/);
    const rest = words.join(" ");
    const help = HELP[en ? 1 : 0];
    if ((!op || op === "help") && !arg) return help;
    if ((op === "list" || op === "why") && !arg) {
      const plans =
        this.ctx
          .mailbox()
          ?.future.view()
          .plans.filter((p) => p.phase === "active" || p.phase === "asking") ?? [];
      const rules = [
        this.describe(state, now, op === "why"),
        ...plans.map((p) =>
          [
            en ? "Plan" : "自主计划",
            p.id,
            p.goal.slice(0, 70),
            p.trigger
              ? [en ? "After delivery" : "交付后", p.team, p.step].filter(Boolean).join(" / ")
              : "",
            p.nextAt ? dueLabel(p.nextAt) : "—",
            p.question || p.next,
            op === "why" ? p.decision.reason : "",
          ]
            .filter(Boolean)
            .join(" · "),
        ),
      ].join("\n");
      const events = this.ctx.mailbox()?.calendar().events ?? [];
      if (!events.length) return rules;
      const rows = events
        .sort((a, b) => (a.next ?? 0) - (b.next ?? 0))
        .slice(0, 12)
        .map((e) =>
          [
            e.next ? dueLabel(e.next) : "—",
            e.title,
            e.mode === "remind" ? (en ? "Reminder" : "提醒") : en ? "Herder" : "主代理",
            e.paused ? (en ? "Paused" : "已暂停") : op === "why" ? e.decision.reason : "",
          ]
            .filter(Boolean)
            .join(" · "),
        );
      return [rules, en ? "Calendar (next 12)" : "日历（最近 12 项）", ...rows].join("\n");
    }
    if ((op === "pause" || op === "resume") && !arg) state.paused = op === "pause";
    else if (op === "quiet" && !rest) {
      if (arg === "off") delete state.quiet;
      else if (
        /^(?:[01]\d|2[0-3]):[0-5]\d-(?:[01]\d|2[0-3]):[0-5]\d$/.test(arg) &&
        arg.slice(0, 5) !== arg.slice(6)
      )
        state.quiet = arg;
      else throw new Error("/team tree quiet 23:00-08:00 | off");
    } else if (op === "remove" && arg && !rest) {
      const index = state.rules.findIndex((r) => r.id === arg);
      if (index < 0) throw new Error(en ? "Unknown rule." : "找不到这条规则。");
      state.rules.splice(index, 1);
    } else {
      if (!arg || !rest || !["remind", "every", "after", "watch"].includes(op))
        throw new Error(help);
      if (state.rules.length >= MAX_RULES)
        throw new Error(en ? "At most 12 rules." : "最多 12 条规则。");
      if (rest.length > 120)
        throw new Error(en ? "Keep the note within 120 characters." : "提醒内容最多 120 个字符。");
      const id = randomUUID().slice(0, 8);
      const note = store.memory.redact(rest);
      if (op === "remind" || op === "every") {
        const wait = duration(arg, op === "every", en);
        state.rules.push({
          id,
          kind: "remind",
          note,
          due: now.getTime() + wait,
          repeat: op === "every" ? wait : 0,
        });
      } else {
        const run = store.workTeams.get(arg);
        if (!run || workStatus(run) === "delivered")
          throw new Error(
            en
              ? "Choose an unfinished team from /team list."
              : "请从 /team list 选择未交付的任务。",
          );
        if (state.rules.some((r) => r.kind !== "remind" && r.kind === op && r.team === arg))
          throw new Error(en ? "Already watching this team." : "已为该任务设置同类规则。");
        state.rules.push(
          op === "watch"
            ? { id, kind: "watch", team: arg, due: now.getTime() + duration(rest, false, en) }
            : { id, kind: "after", team: arg, note },
        );
      }
    }
    store.setState(KEY, state, now);
    const planner = this.ctx.mailbox()?.future;
    if (op === "pause" || (op === "quiet" && isQuiet(state.quiet, now))) planner?.interrupt();
    planner?.calendarChanged();
    this.arm(state);
    return this.describe(state, now, false);
  }
}
