import type { WorkBoardAction } from "@agentherd/host/api";
import { Gauge } from "lucide-react";
import { useState } from "react";
import { Modal } from "./Modal";
import { Badge, Button, Field, inputClass } from "./ui";
import type { Team } from "./workLayout";

type Round = Team["rounds"][number];
const states = {
  running: "执行中",
  done: "已交付",
  partial: "已到目标步骤",
  input: "等你处理",
  blocked: "需处理",
  interrupted: "已中断",
  limited: "达到上限",
} satisfies Record<Round["state"], string>;
const calls = (r: Round) => r.decisions + r.generations;
export function WorkBudget({
  team: t,
  busy,
  send,
}: {
  team: Team;
  busy: boolean;
  send: (action: WorkBoardAction) => Promise<void>;
}) {
  const [edit, setEdit] = useState<{ width: number; maxCalls: string; version: string }>();
  const limit = Number(edit?.maxCalls);
  const valid = Number.isInteger(limit) && limit > 0 && limit <= 60;
  const old = edit?.version !== t.version;
  const close = () => {
    if (!busy) setEdit(undefined);
  };
  return (
    <>
      <button
        type="button"
        disabled={busy || t.active}
        aria-label="设置团队运行上限"
        className="flex items-center gap-1.5 text-ink-2 text-sm hover:text-accent-text disabled:text-ink-muted"
        onClick={() =>
          setEdit({ width: t.width, maxCalls: String(t.maxCalls), version: t.version })
        }
      >
        <Gauge size={14} /> 并行 {t.width} · 每轮最多 {t.maxCalls} 次调用
      </button>
      {edit && (
        <Modal
          title="团队运行上限"
          onClose={close}
          footer={
            <>
              <Button disabled={busy} variant="ghost" onClick={close}>
                取消
              </Button>
              <Button
                disabled={busy || !valid || old || t.active}
                variant="primary"
                onClick={async () => {
                  await send({
                    op: "limits",
                    id: t.id,
                    version: edit.version,
                    maxCalls: limit,
                    width: edit.width,
                  });
                  setEdit(undefined);
                }}
              >
                保存上限
              </Button>
            </>
          }
        >
          <div className="flex flex-col gap-4 py-3">
            <div className="grid grid-cols-2 gap-4">
              <Field label="最多并行几步">
                <select
                  className={inputClass}
                  aria-label="并行步骤上限"
                  value={edit.width}
                  onChange={(e) => setEdit({ ...edit, width: Number(e.target.value) })}
                >
                  {[1, 2, 3, 4].map((n) => (
                    <option key={n} value={n}>
                      {n} 步
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="每轮最多调用几次">
                <input
                  className={inputClass}
                  type="number"
                  aria-label="每轮调用上限"
                  min={1}
                  max={60}
                  step={1}
                  value={edit.maxCalls}
                  onChange={(e) => setEdit({ ...edit, maxCalls: e.target.value })}
                />
              </Field>
            </div>
            <div className="rounded-lg bg-inset p-3 text-ink-2 text-sm leading-6">
              <p>
                每次点击运行或继续算一轮，所有文字步骤共享额度。每次判断是否需要查证、生成交付或提问都计一次，调用失败也计入。
              </p>
              <p className="mt-1">
                达到上限会保存进度。下次继续时会先核对来源，再使用已经查过的材料。设置对这个团队持续生效，保存不会启动任务。
              </p>
            </div>
            <p className="text-ink-muted text-sm">
              只统计执行步骤时发起的模型调用。拆分目标、自主跟进、服务商内部重试及费用另计。
            </p>
            {(!valid || old) && (
              <p className="text-warning-text">
                {old ? "进度已经变化，请重新打开。" : "请填写 1 至 60 的整数。"}
              </p>
            )}
          </div>
        </Modal>
      )}
    </>
  );
}

function Metrics({ r }: { r: Round }) {
  return (
    <div className="flex flex-col gap-2 rounded-lg bg-inset p-3 text-sm text-ink-2">
      <div className="flex flex-wrap items-center gap-1.5 text-ink">
        <strong className="font-medium">第 {r.seq} 轮</strong>
        <Badge
          tone={
            r.state === "limited" || r.state === "blocked"
              ? "amber"
              : r.state === "done"
                ? "green"
                : "gray"
          }
        >
          {states[r.state]}
        </Badge>
        {r.through && <span>运行至 {r.through}</span>}
        {r.ended !== undefined && (
          <span className="ml-auto text-ink-muted">
            {Math.max(0, (r.ended - r.started) / 1000).toFixed(1)} 秒
          </span>
        )}
      </div>
      <p>
        新交付 {r.delivered} 步 · 复用 {r.reused} 步 · 峰值并行 {r.peak}/{r.width}
      </p>
      <p>
        模型调用 {calls(r)}/{r.limit} 次 · 查证判断 {r.decisions} · 生成 {r.generations}
      </p>
      {!!r.reads && (
        <p>
          查阅原文 {r.reads} 次，读取 {r.chars} 个字符
        </p>
      )}
    </div>
  );
}
export function RunReport({ team }: { team: Team }) {
  const [last, ...past] = [...team.rounds].reverse();
  if (!last || !team.textOnly) return null;
  return (
    <div className="flex min-w-0 flex-col gap-2 p-3">
      <Metrics r={last} />
      {past.length > 0 && (
        <details>
          <summary className="cursor-pointer px-1 py-1 text-ink-2 text-sm">
            之前 {past.length} 轮
          </summary>
          <div className="mt-2 flex flex-col gap-2">
            {past.map((r) => (
              <Metrics key={r.seq} r={r} />
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
