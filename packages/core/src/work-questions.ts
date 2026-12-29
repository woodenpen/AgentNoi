import { randomUUID } from "node:crypto";
import type { Store } from "./store.ts";
import { checkWorkVersion, noteWork } from "./work-dispatch.ts";
import type { WorkRun } from "./work-plan.ts";

/** An answer is input to one worker. It grants no permission to start or repeat side effects. */
export function answerWorkInput(
  store: Store,
  code: string,
  response: string,
  en = false,
  expectedVersion?: string,
): WorkRun {
  const invalid = () =>
    new Error(
      en
        ? "Question closed or unknown. Check /team pending."
        : "该问题已失效或不存在，请用 /team pending 查看。",
    );
  if (typeof code !== "string" || !/^t[0-9a-f]{8}$/i.test(code)) throw invalid();
  if (typeof response !== "string" || !response.trim() || response.trim().length > 1200)
    throw new Error(
      en ? "Supply an answer of 1 to 1,200 characters." : "请填写 1 至 1200 字的回答。",
    );
  const matches = store.openWorkInputs(code.toLowerCase());
  const target = matches[0];
  if (!target || matches.length !== 1) throw invalid();
  const db = store.workTeams;
  const lease = randomUUID(),
    ttl = 90000;
  if (!db.claim(target.id, lease, Date.now(), ttl))
    throw new Error(
      en
        ? "The team is still running. Wait for this round to finish."
        : "团队仍在运行，请等本轮结束后再回答。",
    );
  try {
    const run = db.get(target.id);
    const step = run?.steps.find((s) => s.key === target.step);
    if (
      !run ||
      step?.state !== "blocked" ||
      step.mode !== "text" ||
      step.questionId !== target.code ||
      !step.problem
    )
      throw invalid();
    checkWorkVersion(run, expectedVersion);
    const previous = step.answers ?? [];
    if (previous.length >= 6)
      throw new Error(
        en
          ? "This step already has six answers. Revise the step or record a verified delivery."
          : "该步骤已有 6 次补充，请修改任务要求或补录核实过的交付。",
      );
    step.answers = [
      ...previous,
      { question: step.problem, answer: store.memory.redact(response.trim()) },
    ];
    step.state = "pending";
    delete step.problem;
    delete step.questionId;
    noteWork(run, step, "answer");
    db.save(run, lease, Date.now(), ttl);
    return run;
  } finally {
    db.release(target.id, lease);
  }
}

export function workQuestionList(store: Store, en: boolean) {
  const rows = store.openWorkInputs();
  const lines = rows
    .slice(0, 32)
    .map((p) =>
      [
        `${p.goal.slice(0, 80)} · ${p.step}`,
        p.question.slice(0, 320),
        `/team answer ${p.code} ${en ? "YOUR_ANSWER" : "你的回答"}`,
      ].join("\n"),
    );
  if (rows.length > 32)
    lines.push(
      en
        ? "Showing 32 open questions. See /team show ID for more."
        : "显示最近 32 个问题，更多请用 /team show 任务ID。",
    );
  return lines.join("\n\n");
}
