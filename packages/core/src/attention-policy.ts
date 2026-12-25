import { behaviors } from "./behavior-tree.ts";
import type { Store } from "./store.ts";
import { workStatus } from "./work-plan.ts";

export type Rule = { id: string } & (
  | { kind: "remind"; note: string; due: number; repeat: number }
  | { kind: "watch"; team: string; due: number }
  | { kind: "after"; team: string; note: string }
);
export interface Rules {
  paused: boolean;
  quiet?: string;
  rules: Rule[];
}
type Facts = {
  rule: Rule;
  team: ReturnType<typeof workStatus> | "missing" | undefined;
  trace?: { name: string; pass: boolean }[];
  paused: boolean;
  quiet: boolean;
  due: boolean;
};
const labels = {
  removed: ["任务已删除，取消跟进", "Team removed, retire"],
  finished: ["已交付，取消催办", "Delivered, cancel check"],
  paused: ["已暂停", "Paused"],
  quiet: ["免打扰时段", "Quiet hours"],
  blocked: ["任务受阻", "Team blocked"],
  overdue: ["到期仍未交付", "Delivery overdue"],
  delivered: ["任务已交付", "Team delivered"],
  remind: ["提醒时间已到", "Reminder due"],
  waiting: ["等待交付", "Waiting for delivery"],
  watching: ["关注阻塞或到期", "Watching for a block or deadline"],
  later: ["还没到提醒时间", "Waiting for the reminder time"],
} as const;
type Intent = keyof typeof labels;
const { selector, sequence, condition, action } = behaviors<Facts, Intent>();

function gate(name: string, predicate: (f: Facts) => boolean) {
  return condition((facts) => {
    const pass = predicate(facts);
    facts.trace?.push({ name, pass });
    return pass;
  });
}

// Expired work can be retired in silence. A running guard holds all lower-priority
// decisions. When it clears we read the team again, including any intervening delivery.
const policy = selector(
  sequence(
    gate("关联任务已移除", (f) => f.team === "missing"),
    action("removed"),
  ),
  sequence(
    gate("催办任务已经交付", (f) => f.rule.kind === "watch" && f.team === "delivered"),
    action("finished"),
  ),
  sequence(
    gate("已暂停", (f) => f.paused),
    action("paused", "running"),
  ),
  sequence(
    gate("处于免打扰时段", (f) => f.quiet),
    action("quiet", "running"),
  ),
  sequence(
    gate("需要跟踪进度", (f) => f.rule.kind === "watch"),
    selector(
      sequence(
        gate("任务遇到阻塞", (f) => f.team === "blocked"),
        action("blocked"),
      ),
      sequence(
        gate("已过截止时间", (f) => f.due),
        action("overdue"),
      ),
      action("watching", "running"),
    ),
  ),
  sequence(
    gate("需要等交付", (f) => f.rule.kind === "after"),
    selector(
      sequence(
        gate("任务已经交付", (f) => f.team === "delivered"),
        action("delivered"),
      ),
      action("waiting", "running"),
    ),
  ),
  sequence(
    gate("已到提醒时间", (f) => f.due),
    action("remind"),
  ),
  action("later", "running"),
);

export function isQuiet(range: string | undefined, now: Date): boolean {
  if (!range) return false;
  const local = now.toTimeString().slice(0, 5);
  const start = range.slice(0, 5),
    end = range.slice(6);
  return start < end ? local >= start && local < end : local >= start || local < end;
}

/** The desktop projection and the scheduler must agree on the winning branch. */
function decide(facts: Facts, en: boolean) {
  const trace: { name: string; pass: boolean }[] = [];
  const result = policy({ ...facts, trace });
  if (!result.intent) throw new Error("Missing attention decision.");
  const intent = result.intent;
  const effect =
    intent === "removed" || intent === "finished"
      ? "retire"
      : intent === "paused" || intent === "quiet"
        ? "defer"
        : result.status === "success"
          ? "notify"
          : "wait";
  return {
    trace,
    status: result.status,
    reason: labels[intent][en ? 1 : 0],
    intent,
    effect,
  } as const;
}

/** Synthetic inputs to the same decision function. Never schedule, store or deliver anything. */
export function treeExamples(en: boolean) {
  const sample: Facts = {
    rule: { id: "", kind: "watch", team: "", due: 0 },
    team: "blocked",
    due: false,
    quiet: false,
    paused: false,
  };
  return {
    blocked: decide(sample, en),
    quiet: decide({ ...sample, quiet: true }, en),
    delivered: decide({ ...sample, team: "delivered" }, en),
    running: decide({ ...sample, team: "running" }, en),
  };
}

export function inspectRule(store: Store, state: Rules, rule: Rule, now: Date, en: boolean) {
  const run = rule.kind === "remind" ? undefined : store.workTeams.get(rule.team);
  const result = decide(
    {
      rule,
      team: run ? workStatus(run) : rule.kind === "remind" ? undefined : "missing",
      paused: state.paused,
      quiet: isQuiet(state.quiet, now),
      due: "due" in rule && rule.due <= now.getTime(),
    },
    en,
  );
  const { intent, reason } = result;
  let notice = "";
  if (result.effect === "notify") {
    if (rule.kind === "remind") notice = rule.note;
    else {
      const step =
        intent === "blocked" ? run?.steps.find((s) => s.state === "blocked")?.key : undefined;
      const detail = rule.kind === "after" ? rule.note : run?.goal.slice(0, 72);
      notice = `${reason} · ${detail}\n/team show ${rule.team}${step ? ` ${step}` : ""}`;
    }
  }
  return { ...result, notice };
}
