import { ArrowRight, Check, Copy, GitFork, Plus, Trash2, Undo2 } from "lucide-react";
import { useState } from "react";
import { Modal } from "./Modal";
import { Button, Field, inputClass } from "./ui";
import {
  connect,
  copySteps,
  type Design,
  type DraftStep,
  descendants,
  emptyStep,
  exampleDraft,
  inspectDraft,
  type Link,
  without,
} from "./workDraft";
import type { Team } from "./workLayout";

type Source = { team?: Team; goal?: string };
export function WorkDesigner({
  source,
  offline,
  busy,
  close,
  save,
}: {
  source: Source;
  offline: boolean;
  busy: boolean;
  close: () => void;
  save: (d: Design) => Promise<void>;
}) {
  const copy = source.team;
  const [goal, setGoal] = useState(source.goal ?? "");
  const [steps, setSteps] = useState<DraftStep[]>(() =>
    copy ? copySteps(copy.steps) : [emptyStep([])],
  );
  const [key, choose] = useState(steps[0]?.key ?? "");
  const [undo, setUndo] = useState<{ steps: DraftStep[]; key: string }>();
  const step = steps.find((s) => s.key === key) ?? steps[0];
  if (!step) return null;
  const current = step;
  const downstream = descendants(steps, current.key);
  const order = inspectDraft(steps);
  const label = (k: string) => `步骤 ${steps.findIndex((s) => s.key === k) + 1}`;
  const canDemo = !copy && !goal && !steps[0]?.task && !steps[0]?.deliverable && steps.length === 1;
  const valid = !order.invalid && !order.unresolved.length && !!goal.trim();
  function edit(s: DraftStep) {
    setSteps(steps.map((v) => (v.key === s.key ? s : v)));
    setUndo(undefined);
  }
  function add() {
    if (steps.length >= 12) return;
    const s = emptyStep(steps);
    setSteps([...steps, s]);
    choose(s.key);
    setUndo(undefined);
  }
  function drop() {
    if (steps.length === 1) return;
    const rest = without(steps, current.key);
    const neighbor = rest[Math.min(steps.indexOf(current), rest.length - 1)];
    if (neighbor) {
      setUndo({ steps, key: current.key });
      setSteps(rest);
      choose(neighbor.key);
    }
  }
  return (
    <Modal
      size="large"
      onClose={() => {
        if (!busy) close();
      }}
      title={copy ? "复用分工" : "自定义分工"}
      description="仅保存为新的文字任务 · 不调用模型"
    >
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto">
        <div className="flex shrink-0 flex-col gap-2 rounded-xl border border-line bg-surface p-3">
          <div className="flex items-center justify-between gap-2">
            <label className="font-medium" htmlFor="work-goal">
              {copy ? "这次的目标与背景" : "目标与共同背景"}
            </label>
            {canDemo && (
              <Button
                disabled={busy}
                size="sm"
                variant="link"
                onClick={() => {
                  setGoal(exampleDraft.goal);
                  setSteps(exampleDraft.steps);
                  choose("invite");
                  setUndo(undefined);
                }}
              >
                <GitFork size={13} />
                载入示例分工
              </Button>
            )}
            {copy && (
              <span className="text-sm text-ink-muted">
                只带入步骤、交付要求和依赖。请核对其中的具体信息。
              </span>
            )}
          </div>
          <textarea
            id="work-goal"
            aria-label="团队目标"
            value={goal}
            maxLength={4000}
            disabled={busy}
            onChange={(e) => setGoal(e.target.value)}
            rows={2}
            className={inputClass}
            placeholder="所有步骤都能看到这段话。写清本次目标、约束和已知事实。"
          />
        </div>
        <div className="grid min-h-64 flex-1 grid-cols-[minmax(190px,0.8fr)_minmax(0,2fr)] gap-3">
          <section className="flex min-h-0 flex-col gap-2 rounded-xl border border-line bg-surface p-2">
            <div className="flex items-center justify-between gap-2 px-2 py-1">
              <span className="font-medium">分工 · {steps.length}/12</span>
              <Button size="sm" variant="ghost" disabled={busy || steps.length >= 12} onClick={add}>
                <Plus size={13} />
                加一步
              </Button>
            </div>
            <div className="min-h-0 flex-1 overflow-auto">
              {steps.map((s, i) => (
                <button
                  type="button"
                  aria-pressed={s.key === current.key}
                  key={s.key}
                  onClick={() => choose(s.key)}
                  className={`flex w-full items-start gap-2 rounded-lg px-2 py-2.5 text-left ${s.key === current.key ? "bg-accent-soft text-accent-text" : "hover:bg-hover"}`}
                >
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-canvas text-sm font-medium">
                    {i + 1}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate font-medium">
                      {s.task.trim().split("\n")[0] || "未填写任务"}
                    </span>
                    <span className="text-sm text-ink-muted">
                      {order.unresolved.includes(s)
                        ? "待补全"
                        : order.final.includes(s.key)
                          ? "最终交付"
                          : s.needs.length + s.contextFrom.length
                            ? "衔接上游"
                            : "可独立执行"}
                    </span>
                  </span>
                </button>
              ))}
            </div>
            {undo && (
              <Button
                size="sm"
                disabled={busy}
                onClick={() => {
                  setSteps(undo.steps);
                  choose(undo.key);
                  setUndo(undefined);
                }}
              >
                <Undo2 size={13} />
                撤销移除
              </Button>
            )}
          </section>
          <div
            key={current.key}
            className="flex min-h-0 flex-col gap-3 overflow-auto rounded-xl border border-line bg-surface p-4"
          >
            <div className="flex items-center justify-between">
              <h4 className="font-medium">
                {label(current.key)}{" "}
                <span className="ml-2 font-mono text-ink-muted text-sm">{current.key}</span>
              </h4>
              <Button
                disabled={busy || steps.length === 1}
                size="sm"
                variant="ghost"
                onClick={drop}
              >
                <Trash2 size={13} />
                移除这一步
              </Button>
            </div>
            <Field label="子代理要做什么？">
              <textarea
                aria-label="步骤任务"
                rows={2}
                className={inputClass}
                disabled={busy}
                value={current.task}
                maxLength={1800}
                placeholder="例如，拟定活动议程"
                onChange={(e) => edit({ ...current, task: e.target.value })}
              />
            </Field>
            <Field label="交付要求">
              <textarea
                aria-label="步骤交付要求"
                rows={2}
                className={inputClass}
                disabled={busy}
                value={current.deliverable}
                maxLength={800}
                placeholder="写明格式和验收条件"
                onChange={(e) => edit({ ...current, deliverable: e.target.value })}
              />
            </Field>
            <Field
              label="执行前先问我（可选）"
              hint="填写后会等你回答，再启动这一步。请勿要求提供密码或密钥。"
            >
              <input
                aria-label="执行前的问题"
                value={current.askBefore ?? ""}
                disabled={busy}
                maxLength={320}
                className={inputClass}
                placeholder="例如，这次活动在哪个房间？"
                onChange={(e) => {
                  const next = { ...current };
                  if (e.target.value.trim()) next.askBefore = e.target.value;
                  else delete next.askBefore;
                  edit(next);
                }}
              />
            </Field>
            <label className="flex items-center gap-2 text-ink-2">
              <input
                className="accent-accent"
                type="checkbox"
                checked={!!current.requireReview}
                disabled={busy}
                onChange={(e) => edit({ ...current, requireReview: e.target.checked })}
              />
              交付前先给我看
              <span className="text-ink-muted text-sm">你确认后，下游才能使用这份草稿。</span>
            </label>
            {steps.length > 1 && (
              <div className="flex flex-col gap-2 border-t border-line pt-3">
                <p className="font-medium">这一步需要哪些上游信息？</p>
                <p className="text-ink-muted text-sm leading-5">
                  两种关联都会等待上游完成。必需交接会带入摘要，按需查阅只提供目录，缺信息时再取原文。
                </p>
                {steps
                  .filter((s) => s.key !== current.key)
                  .map((s) => (
                    <div key={s.key} className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate" title={s.task}>
                        {label(s.key)} · {s.task || "未命名"}
                      </span>
                      {downstream.has(s.key) ? (
                        <span className="shrink-0 text-ink-muted text-sm">已依赖当前步骤</span>
                      ) : (
                        <select
                          aria-label={`与${label(s.key)}的关系`}
                          className={`${inputClass} max-w-36`}
                          disabled={busy}
                          value={
                            current.needs.includes(s.key)
                              ? "needs"
                              : current.contextFrom.includes(s.key)
                                ? "contextFrom"
                                : "none"
                          }
                          onChange={(e) => edit(connect(current, s.key, e.target.value as Link))}
                        >
                          <option value="none">无关联</option>
                          <option value="needs">必需交接</option>
                          <option value="contextFrom">按需查阅</option>
                        </select>
                      )}
                    </div>
                  ))}
              </div>
            )}
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2 text-sm text-ink-2">
          <span>执行顺序</span>
          {order.layers.map((set, i) => (
            <span key={set.join(",")} className="flex items-center gap-1.5">
              {!!i && <ArrowRight size={12} />}
              <span className="rounded-md bg-inset px-2 py-1">{set.map(label).join("、")}</span>
            </span>
          ))}
          {order.layers.some((l) => l.length > 1) && (
            <span className="text-ink-muted">同组可并行</span>
          )}
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-line border-t pt-3">
        <p className="mr-auto min-w-0 text-sm text-ink-muted">
          {offline
            ? "已断开连接，可继续编辑，恢复连接后再保存。"
            : order.invalid
              ? "请检查步骤之间的循环依赖。"
              : order.unresolved.length
                ? `还有 ${order.unresolved.length} 步待补全`
                : !goal.trim()
                  ? "请填写这次的目标。"
                  : `最终交付来自${order.final.map(label).join("、")}`}
        </p>
        <Button variant="ghost" disabled={busy} onClick={close}>
          取消
        </Button>
        <Button
          variant="primary"
          disabled={busy || offline || !valid}
          onClick={() => void save({ op: "design", goal, steps })}
        >
          {copy ? <Copy size={13} /> : <Check size={14} />}保存新分工
        </Button>
      </div>
    </Modal>
  );
}
