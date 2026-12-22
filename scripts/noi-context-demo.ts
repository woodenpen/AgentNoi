/** Same handoff, different original notices. Optionally let a local model decide when to read. */
import assert from "node:assert/strict";
import { Store } from "../packages/core/src/store.ts";
import type { TeamModel } from "../packages/core/src/team-model.ts";
import { createWorkPlan, type TextAssignment, workStatus } from "../packages/core/src/work-plan.ts";
import { runWork } from "../packages/core/src/work-team.ts";
import { localDemoModel } from "./noi-demo-model.ts";

const args = process.argv.slice(2).filter((a) => a !== "--");
const [endpoint, alias] = args;
assert(
  args.length === 0 || (args.length === 2 && endpoint && alias),
  "Supply both a loopback /v1 endpoint and its model alias.",
);
const local = endpoint && alias ? await localDemoModel(endpoint, alias) : undefined;
const db = Store.open(":memory:");
const when = "Friday 15:00";

function scripted(p: TextAssignment, selecting: boolean) {
  const time = p.inputs[0]?.output ?? "";
  const notice = p.evidence?.[0]?.text ?? "";
  const format = /Format: ([^.]+)/.exec(`${time} ${notice}`)?.[1];
  if (selecting)
    return JSON.stringify(
      format ? { missing: "", source: "" } : { missing: "Meeting format", source: "notice" },
    );
  assert(format);
  return `Please join us ${when}, ${format}.`;
}

async function trial(format: string, complete: boolean) {
  const notice = `${when}. Format: ${format}. Host will send a separate reminder.`;
  const handoff = complete ? `${when}. Format: ${format}.` : when;
  const plan = createWorkPlan(db, {
    goal: "Draft a one-sentence meeting invitation including the confirmed time and meeting format. Do not send it.",
    steps: [
      {
        key: "notice",
        needs: [],
        mode: "text",
        task: "Check the organizer's notice",
        deliverable: "Original notice with the time and meeting format",
      },
      {
        key: "schedule",
        needs: ["notice"],
        mode: "text",
        task: "Prepare the schedule entry",
        deliverable: "Schedule entry",
      },
      {
        key: "invite",
        needs: ["schedule"],
        mode: "text",
        task: "Use the schedule. If the format is missing, look it up in the original notice before drafting. Use the exact time and format stated.",
        deliverable: "One short invitation in English.",
      },
    ],
  });
  const model: TeamModel = {
    ref: local?.ref ?? "scripted",
    complete: async (system, raw, signal, actionFormat) => {
      const p: TextAssignment = JSON.parse(raw);
      if (p.step.key === "notice")
        return `NOI_STATE {"facts":["${when}. Format: ${format}."]}\n${notice}`;
      const selecting = actionFormat?.name === "noi_context_choice";
      if (p.step.key === "schedule")
        return selecting ? JSON.stringify({ missing: "", source: "" }) : handoff;
      if (!p.evidence) {
        assert.equal(p.inputs[0]?.output, handoff);
        if (!complete) assert(!raw.includes(format));
      }
      const answer = local
        ? await local.complete(system, raw, signal, actionFormat)
        : scripted(p, selecting);
      if (local && selecting) console.log("Source decision", answer);
      return answer;
    },
  };
  const run = await runWork(db, plan.id, { model });
  const result = run.steps[2];
  assert(result);
  const output = result.output ?? "";
  const reads = (result.reads ?? []).map(({ key, start, end }) => ({ key, start, end }));
  const online = /\bonline\b/i.test(output);
  const inPerson = /\bin[- ]person\b/i.test(output);
  const correct =
    workStatus(run) === "delivered" &&
    /\bFriday\b/i.test(output) &&
    /\b15:00\b/.test(output) &&
    (format === "online only" ? online && !inPerson : inPerson && !online);
  const exactFormat = output.toLowerCase().includes(format.toLowerCase());
  const expectedReads = complete
    ? reads.length === 0
    : reads.length === 1 && reads[0]?.key === "notice" && reads[0].end > reads[0].start;
  const passed = correct && exactFormat && expectedReads;
  console.log(
    JSON.stringify({
      handoff,
      expectedFormat: format,
      reads,
      output,
      correct,
      exactFormat,
      expectedReads,
      problem: run.steps.find((s) => s.problem)?.problem,
      passed,
    }),
  );
  return passed;
}

try {
  console.log(
    local
      ? `Invitation worker: ${local.ref}. Fixed upstream deliveries.`
      : "Scripted workers, real scheduler and evidence reads. No model calls.",
  );
  const checks = [
    await trial("online only", false),
    await trial("in person only", false),
    await trial("online only", true),
  ];
  console.log(`${checks.filter(Boolean).length}/${checks.length} checks passed.`);
  if (!checks.every(Boolean)) process.exitCode = 1;
} finally {
  db.close();
}
