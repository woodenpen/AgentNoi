import { statSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import type { Locale } from "@agentherd/protocol";
import { bindGoalSource } from "./goal-followups.ts";
import { researchTeamCommand } from "./research-team-command.ts";
import type { Store } from "./store.ts";
import type { TeamModel } from "./team-model.ts";
import { finalSteps, sourceRef } from "./work-context.ts";
import { proposeWork, type WorkRun, workStatus } from "./work-plan.ts";
import { answerWorkInput, workQuestionList } from "./work-questions.ts";
import { recapWork } from "./work-recap.ts";
import { affectedSteps, reviseWork } from "./work-revision.ts";
import { recordOwnerDelivery, runWork, type WorkLaunch, type WorkRuntime } from "./work-team.ts";

export interface PersonalTeamOptions {
  tree?: (command: string) => string;
  questions?: (code?: string, answer?: string) => string;
  model?: () => TeamModel | undefined;
  profiles?: string[];
  defaultProfile?: string;
  agent?: WorkRuntime["agent"];
  canReadEvidence?: WorkRuntime["canReadEvidence"];
  started?: (id: string) => void | Promise<void>;
  signal?: AbortSignal;
}
const helpEn =
  "Use /team plan GOAL or /team do GOAL; /team run ID [--width N] [--calls N] [--agent PROFILE] [--assign STEP=PROFILE] [--dir FOLDER]. /team recap ID gives a personal recap of delivered work. /team revise ID STEP CHANGE revises one branch. /team sources, /team follow ID SOURCE, /team unfollow ID SOURCE and /team watches ID manage goal follow-ups. Use /team compare help for selected sources. Use list, show, resume, retry or forget to manage a team.";
const helpZh =
  "用 /team plan 目标 看分工，/team do 目标 直接执行。/team run 任务ID 可用 --width 设置并行数，纯文本团队可用 --calls 限制每轮模型调用。可加 --assign 步骤=工作代理，--dir 目录写在最后。/team recap 任务ID 按个人偏好汇报已交付结果。/team revise 任务ID 步骤 变更 只更新相关分支。/team sources、follow 任务ID 来源、unfollow 任务ID 来源、watches 任务ID 管理目标跟进。/team compare help 查看来源对照命令。使用 list、show、resume、retry、forget 管理进度。";
const stateZh = {
  planned: "已规划",
  ready: "待继续",
  running: "进行中",
  blocked: "待处理",
  delivered: "已交付",
  pending: "待开始",
  done: "完成",
} as const;
const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max)}…` : s);
export function describeWork(run: WorkRun, locale: Locale, key?: string): string {
  const zh = locale !== "en";
  const st = workStatus(run);
  const rows = [`${clip(run.goal, 600)}\n${zh ? stateZh[st] : st} · ${run.id}`];
  if (st === "delivered" && run.steps.every((s) => s.mode === "text"))
    rows.push(
      zh
        ? "交付类型：生成的文本。本次没有运行外部操作。"
        : "Delivery type: generated text. No external action ran.",
    );
  const last = run.rounds?.at(-1);
  if (!key && last && run.steps.every((s) => s.mode === "text")) {
    rows.push(
      zh
        ? `第 ${last.seq} 轮 · 交付 ${last.delivered} 步 · 复用 ${last.reused} 步 · 模型调用 ${last.generations + last.decisions}/${last.limit} 次（含 ${last.decisions} 次查证判断）`
        : `Round ${last.seq} · ${last.delivered} delivered · ${last.reused} reused · ${last.generations + last.decisions}/${last.limit} model calls (${last.decisions} evidence decisions)`,
    );
    if (last.state === "limited")
      rows.push(
        zh
          ? `已达到本轮上限，可用 /team resume ${run.id} 继续。`
          : `Call limit reached. Continue with /team resume ${run.id}`,
      );
  }
  if (key && !run.steps.some((s) => s.key === key)) throw new Error("Unknown step.");
  if (!key && st === "delivered") {
    for (const s of finalSteps(run))
      rows.push(`\n${zh ? "交付结果" : "Result"} · ${s.key}\n${clip(s.output ?? "", 1000)}`);
  }
  if (run.context && !key && st === "planned")
    rows.push(`${zh ? "共享背景" : "Shared context"} · ${clip(run.context, 350)}`);
  for (const s of run.steps) {
    if (key && s.key !== key) continue;
    rows.push(
      `\n[${s.key}] ${key ? s.task : clip(s.task, 120)} · ${s.mode} · ${zh ? stateZh[s.state] : s.state}`,
      `${zh ? "交付" : "Deliverable"} · ${key ? s.deliverable : clip(s.deliverable, 120)}`,
    );
    if (s.needs.length) rows.push(`${zh ? "依赖" : "Needs"} · ${s.needs.join(", ")}`);
    if (s.contextFrom?.length)
      rows.push(`${zh ? "可查阅" : "Optional sources"} · ${s.contextFrom.join(", ")}`);
    if (key) {
      if (s.state === "done")
        rows.push(`${zh ? "交付版本" : "Delivery ref"} · ${sourceRef(run, s)}`);
      if (s.handoff && s.handoff.facts.join("\n") !== s.output)
        rows.push(`${zh ? "交接摘要" : "Handoff"} · ${s.handoff.facts.join("\n")}`);
      for (const question of s.handoff?.open ?? [])
        rows.push(`${zh ? "待确认" : "Open"} · ${question}`);
      for (const read of s.reads ?? []) {
        const range =
          read.start === read.end ? (zh ? "未命中" : "no match") : `[${read.start}, ${read.end})`;
        rows.push(`${zh ? "上次查阅" : "Last attempt read"} · ${read.ref} ${range}`);
      }
    }
    if (s.child) rows.push(`ACP · ${s.child}`);
    const assigned = run.settings?.assignments;
    if (assigned && Object.hasOwn(assigned, s.key))
      rows.push(`${zh ? "工作代理" : "Worker"} · ${assigned[s.key]}`);
    for (const change of s.amendments ?? [])
      rows.push(
        `${zh ? "变更" : "Change"}${change.letter ? ` [#${change.letter}]` : ""} · ${change.text}`,
      );
    for (const receipt of s.receipts ?? [])
      rows.push(`${zh ? "已核实文件" : "Verified file"} · ${receipt.path} (${receipt.bytes} B)`);
    if (s.completedByOwner)
      rows.push(zh ? "结果由主人核实并补录。" : "Result verified and supplied by the owner.");
    if (s.review)
      rows.push(
        zh
          ? "草稿尚未交付，请在桌面「团队协作 → 待我处理」核对。"
          : "Review the draft in Teams on your desktop before delivery.",
      );
    else if (s.problem) rows.push(s.problem);
    if (s.questionId) rows.push(`/team answer ${s.questionId} ${zh ? "你的回答" : "YOUR_ANSWER"}`);
    if (s.output && (key || st !== "delivered")) rows.push(key ? s.output : clip(s.output, 160));
  }
  if (!key && run.steps.some((s) => s.output))
    rows.push(`\n/team show ${run.id} ${zh ? "步骤名" : "STEP"}`);
  if (!key && st === "delivered") rows.push(`/team recap ${run.id}`);
  if (st === "planned") rows.push(`\n/team run ${run.id}`);
  return rows.join("\n");
}
export function listWork(store: Store, locale: Locale, includeComparisons = false): string {
  const en = locale === "en";
  const rows = store.workTeams
    .recent()
    .map((r) => `${r.id} · ${en ? workStatus(r) : stateZh[workStatus(r)]} · ${clip(r.goal, 140)}`);
  if (includeComparisons) {
    for (const r of store.researchTeams.recent())
      rows.push(`${r.id} · ${en ? "Source comparison" : "来源对照"} · ${r.question}`);
  }
  return rows.join("\n") || (en ? "No saved task teams." : "还没有团队任务。");
}
function optionsFrom(raw: string): WorkLaunch {
  const opts: WorkLaunch = {};
  let tail = raw.trim();
  while (tail) {
    const m = /^--(width|agent|assign|calls)\s+(\S+)(?:\s+|$)/.exec(tail);
    if (m) {
      if (m[1] === "width") opts.width = Number(m[2]);
      else if (m[1] === "calls") opts.maxCalls = Number(m[2]);
      else if (m[1] === "assign") {
        const pair = /^([a-z][a-z0-9_-]{0,31})=([a-z0-9][\w.-]*)$/i.exec(m[2] ?? "");
        if (!pair?.[1] || !pair[2] || Object.hasOwn(opts.assignments ?? {}, pair[1]))
          throw new Error("Use --assign STEP=PROFILE once per tool step.");
        opts.assignments = { ...opts.assignments, [pair[1]]: pair[2] };
      } else opts.profile = m[2] ?? "";
      tail = tail.slice(m[0].length);
      continue;
    }
    const dir = /^--dir\s+([\s\S]+)$/
      .exec(tail)?.[1]
      ?.trim()
      .replace(/^(["'])([\s\S]+)\1$/, "$2");
    if (!dir || !isAbsolute(dir) || !statSync(dir).isDirectory())
      throw new Error("Use --dir followed by an existing absolute directory as the last option.");
    opts.dir = resolve(dir);
    break;
  }
  return opts;
}
export async function personalTeamCommand(
  store: Store,
  input: string,
  locale: Locale,
  opts: PersonalTeamOptions = {},
): Promise<{ ok: boolean; text: string }> {
  const en = locale === "en",
    raw = input.trim(),
    help = en ? helpEn : helpZh;
  const command = /^(\S+)(?:\s+([\s\S]*))?$/.exec(raw);
  const op = command?.[1] ?? "help",
    rest = command?.[2]?.trim() ?? "";
  const split = /^(\S+)(?:\s+([\s\S]*))?$/.exec(rest);
  const id = split?.[1] ?? "",
    args = split?.[2]?.trim() ?? "";
  if (op === "compare" || op === "research") return researchTeamCommand(store, rest, locale, opts);
  if (
    op === "start" ||
    (op === "plan" && /^\d+(,\d+){1,3}$/.test(id)) ||
    (["show", "resume", "forget"].includes(op) &&
      !store.workTeams.get(id) &&
      !!store.researchTeams.get(id))
  )
    return researchTeamCommand(store, raw, locale, opts);
  try {
    if (op === "help")
      return {
        ok: true,
        text:
          help +
          (en
            ? " Use /team tree for reminders and /team pending for open questions."
            : " 用 /team tree 设置提醒，/team pending 查看待答问题。"),
      };
    if (op === "pending") {
      if (rest) throw new Error("/team pending");
      const text = [opts.questions?.(), workQuestionList(store, en)].filter(Boolean).join("\n\n");
      return { ok: true, text: text || (en ? "No open questions." : "暂无待回答的问题。") };
    }
    if (op === "answer") {
      if (!id || !args)
        throw new Error(en ? "/team answer CODE YOUR_ANSWER" : "/team answer 问题码 你的回答");
      if (/^t/i.test(id)) {
        const run = answerWorkInput(store, id, args, en);
        return {
          ok: true,
          text: `${en ? "Answer saved. Resume when ready." : "回答已保存。如需继续，请发送下方命令。"}\n/team resume ${run.id}`,
        };
      }
      if (!opts.questions)
        throw new Error(
          en ? "Send the answer in owner chat." : "请在已配对的私聊或桌面对话中回答。",
        );
      return { ok: true, text: opts.questions(id, args) };
    }
    if (op === "tree") {
      if (!opts.tree)
        throw new Error(
          en
            ? "Send /team tree in the desktop or owner chat."
            : "请在桌面或已配对的私聊中使用 /team tree。",
        );
      return { ok: true, text: opts.tree(rest) };
    }
    if (op === "recap") {
      if (!id || args) throw new Error("/team recap ID");
      return { ok: true, text: await recapWork(store, id, locale, opts.model, opts.signal) };
    }
    if (op === "sources" && !rest) {
      const rows = store.mailbox
        .sources()
        .filter((s) => !s.paused && s.kind !== "timer" && s.act === "sort");
      return {
        ok: true,
        text:
          rows.map((s) => `${s.id} · ${s.name}`).join("\n") ||
          (en ? "No active sources." : "暂无可跟进的来源。"),
      };
    }
    if (op === "follow" || op === "unfollow") {
      const source = bindGoalSource(store, id, args, op === "follow");
      return {
        ok: true,
        text: `${en ? (op === "follow" ? "Watching for changes to this goal" : "Follow-ups muted") : op === "follow" ? "已开始关注可能影响此目标的新变化" : "已停用此来源对此目标的跟进"} · ${source.name}`,
      };
    }
    if (op === "watches") {
      if (!store.workTeams.get(id)) throw new Error("Unknown team.");
      const rows = store.goalWatches
        .watches(id)
        .map(
          (w) => `${w.name} · ${w.muted ? (en ? "muted" : "静音") : en ? "following" : "跟进中"}`,
        );
      rows.push(
        ...store.goalWatches
          .history(id)
          .map((o) => `[#${o.letter}] ${o.step} · ${o.state} · ${o.why}`),
      );
      return {
        ok: true,
        text: rows.join("\n") || (en ? "No goal follow-ups." : "此目标暂无跟进记录。"),
      };
    }
    if (op === "list" && !rest) return { ok: true, text: listWork(store, locale, true) };
    const rt: WorkRuntime = {
      ...(opts.profiles ? { profiles: opts.profiles } : {}),
      ...(opts.agent ? { agent: opts.agent } : {}),
      ...(opts.canReadEvidence ? { canReadEvidence: opts.canReadEvidence } : {}),
    };
    if (op === "plan" || op === "do") {
      if (!rest) throw new Error(help);
      const fileGoal = /^--file\s+(.+?)\s+--\s+([\s\S]+)$/.exec(rest);
      const textGoal = /^--text\s+([\s\S]+)$/.exec(rest);
      if (rest.startsWith("--file ") && !fileGoal)
        throw new Error("/team plan --file relative/output.md -- GOAL");
      const model = opts.model?.();
      if (!model)
        throw new Error(
          en
            ? "Configure the Herder model to plan a goal, or import a plan in the CLI."
            : "请配置主管模型以自动拆解目标，也可通过 CLI 导入自己写的计划。",
        );
      const run = await proposeWork(
        store,
        fileGoal?.[2] ?? textGoal?.[1] ?? rest,
        model,
        opts.signal ?? new AbortController().signal,
        { agent: !!opts.agent, project: false },
        fileGoal?.[1],
        !!textGoal,
      );
      if (op === "plan") return { ok: true, text: describeWork(run, locale) };
      await opts.started?.(run.id);
      if (
        run.steps.some((s) => s.mode === "project" || (s.mode === "agent" && !opts.defaultProfile))
      )
        return { ok: true, text: `${describeWork(run, locale)}\n${help}` };
      const done = await runWork(
        store,
        run.id,
        { ...rt, model },
        {
          ...(opts.defaultProfile ? { profile: opts.defaultProfile } : {}),
          ...(opts.signal ? { signal: opts.signal } : {}),
        },
      );
      return { ok: workStatus(done) === "delivered", text: describeWork(done, locale) };
    }
    if (op === "revise") {
      const parts = /^(\S+)\s+([\s\S]+)$/.exec(args);
      if (!parts?.[1] || !parts[2]) throw new Error("/team revise ID STEP change");
      const changed = reviseWork(store, id, parts[1], { text: parts[2] });
      const keys = [...affectedSteps(changed, parts[1])].join(", ");
      return {
        ok: true,
        text: `${en ? "Updated branch" : "已调整分支"} · ${keys}\n/team resume ${id}`,
      };
    }
    if (!["run", "resume", "retry", "resolve", "show", "forget"].includes(op) || !id)
      throw new Error(help);
    if (op === "resolve") {
      const pieces = /^(\S+)\s+([\s\S]+)$/.exec(args);
      if (!pieces?.[1] || !pieces[2]) throw new Error("/team resolve ID STEP verified result");
      return {
        ok: true,
        text: describeWork(recordOwnerDelivery(store, id, pieces[1], pieces[2]), locale),
      };
    }
    const run = store.workTeams.get(id);
    if (!run) throw new Error(en ? "No such team." : "找不到这项团队任务。");
    if (op === "show") return { ok: true, text: describeWork(run, locale, args || undefined) };
    if (op === "forget" && !args) {
      const ok = store.workTeams.forget(id, Date.now());
      return {
        ok,
        text: ok
          ? en
            ? "Team removed."
            : "已删除团队记录。"
          : en
            ? "Team is still running."
            : "团队还在运行。",
      };
    }
    if (op === "show" || op === "forget") throw new Error(help);
    const sep = op === "retry" ? /^(\S+)(?:\s+([\s\S]+))?$/.exec(args) : undefined;
    if (op === "retry" && !sep) throw new Error(help);
    const launch = optionsFrom(sep ? (sep[2] ?? "") : args);
    if (
      !run.settings &&
      !launch.profile &&
      opts.defaultProfile &&
      run.steps.some((s) => s.mode !== "text")
    )
      launch.profile = opts.defaultProfile;
    const model = run.steps.some((s) => s.mode === "text" && s.state !== "done")
      ? opts.model?.()
      : undefined;
    await opts.started?.(id);
    const result = await runWork(
      store,
      id,
      { ...rt, ...(model ? { model } : {}) },
      {
        ...launch,
        ...(sep?.[1] ? { retry: sep[1] } : {}),
        ...(opts.signal ? { signal: opts.signal } : {}),
      },
    );
    return { ok: workStatus(result) === "delivered", text: describeWork(result, locale) };
  } catch (e) {
    return {
      ok: false,
      text: store.memory.redact(e instanceof Error ? e.message : "Team failed."),
    };
  }
}
