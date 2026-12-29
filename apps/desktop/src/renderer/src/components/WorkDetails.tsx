import {
  ArrowUpRight,
  BookOpen,
  Check,
  ChevronRight,
  Copy,
  FileCheck2,
  History,
  MessageCircleQuestion,
  PencilLine,
  Play,
} from "lucide-react";
import { useState } from "react";
import { useApp } from "../store";
import { Badge, Button, Group, Segmented } from "./ui";
import { RunReport } from "./WorkBudget";
import { eventTitle, kinds, shortTime, stepState, type Team } from "./workLayout";

const tabs = [
  { value: "output", label: "步骤详情" },
  { value: "reads", label: "查阅记录" },
  { value: "history", label: "执行记录" },
] as const;
export type DetailAction = "revise" | "answer" | "through";
const copy = async (text: string) => {
  try {
    await navigator.clipboard.writeText(text);
    useApp.getState().toast("已复制到剪贴板", "info");
  } catch {
    useApp.getState().toast("复制失败，请手动选择文本。");
  }
};

export function WorkDetails({
  team,
  pick,
  edit,
  review,
  toggleReview,
  busy,
}: {
  team: Team;
  pick: (k: string) => void;
  edit: (action: DetailAction) => void;
  review: () => void;
  toggleReview: (required: boolean) => void;
  busy: boolean;
}) {
  const [tab, setTab] = useState<(typeof tabs)[number]["value"]>("output");
  const d = team.detail;
  const s = team.steps.find((step) => step.key === d.key);
  if (!s) return null;
  const state = stepState(s, team.active);
  const disabled = busy || team.active;
  const canRun =
    team.textOnly &&
    d.remaining.length > 0 &&
    !team.steps.some((row) => d.remaining.includes(row.key) && (row.question || row.reviewing));
  const needs = (keys: string[]) =>
    keys.map((key) => (
      <button
        key={key}
        type="button"
        onClick={() => pick(key)}
        title={team.steps.find((n) => n.key === key)?.task}
        className="flex items-center gap-1 rounded-md bg-inset px-2 py-0.5 font-mono text-accent-text text-sm hover:bg-accent-soft"
      >
        {key}
        <ArrowUpRight size={12} />
      </button>
    ));
  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmented label="检查协作记录" value={tab} options={tabs} onChange={setTab} />
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" disabled={disabled} onClick={() => edit("revise")}>
            <PencilLine size={13} />
            {d.draft ? "退回修改" : "调整这一步"}
          </Button>
          {canRun && (
            <Button size="sm" disabled={disabled} onClick={() => edit("through")}>
              <Play size={12} />
              只运行到这一步
            </Button>
          )}
        </div>
      </div>
      {tab === "output" && (
        <Group>
          <div className="flex flex-col gap-2.5 px-4 py-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-ink-2 text-sm">{s.key}</span>
              <Badge tone={state.tone}>{state.label}</Badge>
              <span className="text-ink-muted text-sm">
                {kinds[s.mode]} · 已尝试 {s.attempts} 次
              </span>
              {s.terminal && <Badge>最终交付</Badge>}
              {s.worker && s.worker !== "text" && <Badge>{s.worker}</Badge>}
            </div>
            <p className="whitespace-pre-wrap font-medium text-ink leading-5 [overflow-wrap:anywhere]">
              {s.task}
            </p>
            <p className="text-ink-2 text-sm leading-5 [overflow-wrap:anywhere]">
              交付要求 · {s.deliverable}
            </p>
            {s.needs.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-ink-muted text-sm">
                依赖交付 {needs(s.needs)}
              </div>
            )}
            {s.extra.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-ink-muted text-sm">
                可查阅 {needs(s.extra)}
              </div>
            )}
            {s.missing.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-ink-muted text-sm">
                等待完成 {needs(s.missing)}
              </div>
            )}
            {team.textOnly && s.state === "pending" && !s.attempts ? (
              <label className="flex items-center gap-2 text-ink-2 text-sm">
                <input
                  type="checkbox"
                  className="accent-accent"
                  disabled={disabled}
                  checked={!!s.requireReview}
                  onChange={(e) => toggleReview(e.target.checked)}
                />
                交付前先给我看
              </label>
            ) : s.requireReview && !s.reviewing && s.state !== "done" ? (
              <p className="text-ink-muted text-sm">这一步会先提交草稿，等你核对后再交付。</p>
            ) : null}
            {s.askBefore && !d.questionId && !d.answerCount && s.state !== "done" && (
              <p className="rounded-lg bg-inset p-2.5 text-ink-2 text-sm">
                执行前会先问你 · {s.askBefore}
              </p>
            )}
            {d.answerCount > 0 && (
              <p className="text-ink-muted text-sm">
                已补充 {d.answerCount} 条回答，仅供这一步使用。
              </p>
            )}
            {d.amendments.map((a, i) => (
              <p
                key={a.revision ?? a.text}
                className="whitespace-pre-wrap rounded-md bg-inset p-2 text-ink-2 text-sm [overflow-wrap:anywhere]"
              >
                第 {a.revision ?? i + 1} 次调整 · {a.text}
              </p>
            ))}
            {d.draft && (
              <div className="flex flex-col gap-2 rounded-lg bg-inset p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-medium">草稿 · 尚未交付</h3>
                  <Button size="sm" variant="primary" disabled={disabled} onClick={review}>
                    核对草稿
                  </Button>
                </div>
                <p className="max-h-60 overflow-auto whitespace-pre-wrap leading-5 [overflow-wrap:anywhere]">
                  {d.draft.text}
                </p>
                <p className="text-ink-muted text-sm">
                  {team.active
                    ? "其他分支仍在处理，等本轮结束后可核对。"
                    : "可直接修改正文，也可以退回并提出新的要求。"}
                </p>
              </div>
            )}
            {d.problem && !d.draft && (
              <div className="flex flex-wrap items-center gap-3 rounded-lg bg-warning-soft px-3 py-2.5 text-warning-text">
                <MessageCircleQuestion className="shrink-0" size={17} />
                <p className="min-w-36 flex-1 whitespace-pre-wrap leading-5 [overflow-wrap:anywhere]">
                  {d.problem}
                </p>
                {d.questionId && (
                  <Button size="sm" disabled={disabled} onClick={() => edit("answer")}>
                    补充信息
                  </Button>
                )}
              </div>
            )}
            {d.child && <p className="text-ink-muted text-sm">关联任务 · {d.child}</p>}
          </div>
          {(!!d.facts.length || !!d.open.length) &&
            !(d.facts.length === 1 && d.facts[0] === d.output && !d.open.length) && (
              <div className="flex flex-col gap-2 px-4 py-3.5">
                <h3 className="font-medium">传递给下游的摘要</h3>
                {[...new Set(d.facts)].map((fact) => (
                  <p
                    key={fact}
                    className="whitespace-pre-wrap border-accent/40 border-l-2 pl-3 leading-5 [overflow-wrap:anywhere]"
                  >
                    {fact}
                  </p>
                ))}
                {[...new Set(d.open)].map((q) => (
                  <p key={q} className="text-warning-text [overflow-wrap:anywhere]">
                    待确认 · {q}
                  </p>
                ))}
              </div>
            )}
          {d.output && (
            <div className="flex flex-col gap-2 px-4 py-3.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-medium">
                  {d.manual ? "用户核实的结果" : s.terminal ? "最终交付" : "交付原文"}
                </h3>
                <div className="flex items-center gap-1">
                  {team.textOnly && (
                    <Button size="sm" variant="ghost" disabled={disabled} onClick={review}>
                      <PencilLine size={13} />
                      更正正文
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" onClick={() => void copy(d.output ?? "")}>
                    <Copy size={13} />
                    复制
                  </Button>
                </div>
              </div>
              <p className="max-h-80 overflow-auto whitespace-pre-wrap text-ink-2 leading-6 [overflow-wrap:anywhere]">
                {d.output}
              </p>
              {d.files.map((f) => (
                <p key={f.path} className="flex items-center gap-1.5 text-ink-muted text-sm">
                  <FileCheck2 size={14} />
                  {f.path} · {f.bytes} B
                </p>
              ))}
            </div>
          )}
          <details className="px-4 py-3 text-ink-muted text-sm">
            <summary className="cursor-pointer">调度依据 · 从这一步到末端最长 {s.rank} 步</summary>
            <p className="mt-2 leading-5">
              先满足依赖和资料顺序，再从就绪步骤中优先派发剩余链路最长的一步。长度相同按计划顺序执行。该团队最多同时运行{" "}
              {team.width} 步，同一团队内只有一个步骤可以操作项目文件。
            </p>
          </details>
        </Group>
      )}
      {tab === "reads" && (
        <Group>
          <div className="flex items-center gap-2 px-4 py-3 text-ink-2 text-sm">
            <BookOpen size={14} />
            {s.key} · 最近一次执行，按需查阅 {d.reads.length} 次
          </div>
          {!d.reads.length && (
            <p className="px-4 py-5 text-ink-muted">
              这一步没有回查原文。直接收到的交接内容不计入查阅次数。
            </p>
          )}
          {d.reads.map((r) => (
            <div key={`${r.sequence}-${r.ref}`} className="flex flex-col gap-2 px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-ink-muted text-sm">第 {r.sequence} 次</span>
                {needs([r.key])}
                <span className="font-mono text-ink-muted text-sm">{r.ref}</span>
                <Badge tone={!r.valid ? "amber" : r.start === r.end ? "gray" : "green"}>
                  {!r.valid
                    ? "原文已更新"
                    : r.start === r.end
                      ? "未命中"
                      : `字符 ${r.start + 1}–${r.end}`}
                </Badge>
              </div>
              {!r.valid && (
                <p className="text-ink-muted text-sm">
                  旧记录对应的版本已失效，这里不会展示新版原文。
                </p>
              )}
              {r.text && (
                <p className="max-h-56 overflow-auto whitespace-pre-wrap rounded-lg bg-inset p-3 text-ink-2 text-sm leading-5 [overflow-wrap:anywhere]">
                  {r.text}
                </p>
              )}
            </div>
          ))}
        </Group>
      )}
      {tab === "history" && (
        <Group>
          <div className="flex items-center gap-2 px-4 py-3 text-ink-2 text-sm">
            <History size={14} />
            整个团队 · 最近 {team.events.length} 条记录
          </div>
          <RunReport team={team} />
          {!team.events.length && (
            <p className="px-4 py-5 text-ink-muted">
              暂无执行记录。旧任务保留已有交付，从下次运行起记录新的变化。
            </p>
          )}
          {[...team.events].reverse().map((e) => (
            <button
              type="button"
              key={`${e.step}/${e.at}/${e.kind}/${e.attempt}/${e.revision}`}
              className="flex w-full flex-wrap items-center gap-3 px-4 py-2.5 text-left hover:bg-hover"
              onClick={() => {
                setTab("output");
                pick(e.step);
              }}
            >
              <span className="text-ink-muted text-sm tabular-nums">{shortTime(e.at)}</span>
              <span className="font-mono text-accent-text text-sm">{e.step}</span>
              {e.kind === "done" && <Check className="text-success-text" size={13} />}
              <span>{eventTitle[e.kind]}</span>
              {e.kind === "start" && (
                <span className="text-ink-muted text-sm">
                  第 {e.attempt} 次 · 剩余链长 {e.rank}
                </span>
              )}
              <ChevronRight className="ml-auto text-ink-muted" size={14} />
            </button>
          ))}
        </Group>
      )}
    </div>
  );
}
