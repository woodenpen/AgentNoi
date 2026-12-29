import type { WorkBoardAction } from "@agentherd/host/api";
import type { Team } from "./workLayout";

export type Design = Extract<WorkBoardAction, { op: "design" }>;
export type DraftStep = Design["steps"][number];
export type Link = "none" | "needs" | "contextFrom";
export function emptyStep(steps: DraftStep[]): DraftStep {
  let n = 1;
  while (steps.some((s) => s.key === `step-${n}`)) n++;
  return { key: `step-${n}`, task: "", deliverable: "", needs: [], contextFrom: [] };
}
export function copySteps(steps: Team["steps"]): DraftStep[] {
  return steps.map(({ key, task, deliverable, needs, extra, askBefore, requireReview }) => ({
    ...(askBefore ? { askBefore } : {}),
    ...(requireReview ? { requireReview: true } : {}),
    key,
    task,
    deliverable,
    needs: [...needs],
    contextFrom: [...extra],
  }));
}
export function without(steps: DraftStep[], key: string) {
  return steps.filter((s) => s.key !== key).map((s) => connect(s, key, "none"));
}
export function connect(step: DraftStep, key: string, link: Link): DraftStep {
  const needs = step.needs.filter((k) => k !== key);
  const contextFrom = step.contextFrom.filter((k) => k !== key);
  if (link === "needs") needs.push(key);
  if (link === "contextFrom") contextFrom.push(key);
  return { ...step, needs, contextFrom };
}
export function descendants(steps: DraftStep[], key: string) {
  const used = new Set([key]);
  for (const u of used) {
    for (const s of steps) if (s.needs.includes(u) || s.contextFrom.includes(u)) used.add(s.key);
  }
  used.delete(key);
  return used;
}
export function inspectDraft(steps: DraftStep[]) {
  const unresolved = steps.filter((s) => !s.task.trim() || !s.deliverable.trim());
  const used = new Set(steps.flatMap((s) => [...s.needs, ...s.contextFrom]));
  const done = new Set<string>();
  const layers: string[][] = [];
  while (done.size < steps.length) {
    const next = steps.filter(
      (s) => !done.has(s.key) && [...s.needs, ...s.contextFrom].every((k) => done.has(k)),
    );
    if (!next.length) break;
    layers.push(next.map((s) => s.key));
    for (const s of next) done.add(s.key);
  }
  return {
    unresolved,
    invalid: done.size !== steps.length,
    layers,
    final: steps.filter((s) => !used.has(s.key)).map((s) => s.key),
  };
}

// The example contains no result, saved answer or executable instruction.
export const exampleDraft: Design = {
  op: "design",
  goal: "为周末读书会写一封简短的邀请函。时间定在周六 14:00，共 60 分钟。邀请需包含活动室的准确位置，只起草文字。",
  steps: [
    {
      key: "time",
      task: "只拟定活动时间表，开场与总结各占 10 分钟，其余时间用于讨论。此步不需要地点。",
      deliverable: "开场、讨论、总结的起止时间",
      needs: [],
      contextFrom: [],
    },
    {
      key: "venue",
      task: "核对活动室的位置，只交付已确认的信息。",
      askBefore: "本次读书会在哪个活动室？请提供楼层和房间号。",
      deliverable: "楼层、方位和房间号",
      needs: [],
      contextFrom: [],
    },
    {
      key: "invite",
      task: "结合时间表起草邀请函，缺少地点时先查阅场地说明。保留收到的房间号，不要发送。",
      deliverable: "一段含主题、时间和准确地点的邀请文字",
      needs: ["time"],
      contextFrom: ["venue"],
    },
  ],
};
