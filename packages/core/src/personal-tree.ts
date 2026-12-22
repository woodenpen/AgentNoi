import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { inspectRule, isQuiet, type Rule, type Rules } from "./attention-policy.ts";
import type { Timer } from "./clock.ts";
import type { HerdContext } from "./herd-context.ts";
import { workStatus } from "./work-plan.ts";

const KEY = "noi.attention.v1";
const MAX_RULES = 12;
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
      let changed = false;
      for (const rule of old.rules) {
        const result = inspectRule(store, old, rule, now, this.en);
        if (result.status !== "success") {
          retained.push(rule);
          continue;
        }
        changed = true;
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
      if (changed && !store.advanceWithNotice(KEY, old, next, store.memory.redact(text), now)) {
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
    if ((op === "list" || op === "why") && !arg) return this.describe(state, now, op === "why");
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
    this.arm(state);
    return this.describe(state, now, false);
  }
}
