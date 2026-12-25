import type { CalendarEntry } from "@agentherd/host/api";
import { ArrowLeft, Trash2 } from "lucide-react";
import { useState } from "react";
import { host, useApp } from "../store";
import { ExecutionMode } from "./CalendarEditor";
import { type CalendarProps, defaultStart, stamp } from "./calendarDays";
import { Modal } from "./Modal";
import { Button, Field, inputClass, Segmented } from "./ui";

type Draft = { id: string; at: string; item: CalendarEntry };
export function CalendarPlan({
  view,
  busy,
  selected,
  save,
  close,
}: CalendarProps & { selected: number; close: () => void }) {
  const ref = useApp((s) => s.status?.herder.ref);
  const [model] = useState(ref);
  const [method, setMethod] = useState<"manual" | "model">(model ? "model" : "manual");
  const [goal, setGoal] = useState("");
  const [start, setStart] = useState(() => stamp(defaultStart(view.now, selected)));
  const [end, setEnd] = useState(() => stamp(defaultStart(view.now, selected) + 3 * 3600_000));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<Draft[]>([]);
  const preview = !!draft.length;
  const work = draft.filter((r) => r.item.mode === "work").length;
  const invalid = draft.some(
    ({ item, at }, i) =>
      !item.title.trim() ||
      !item.note.trim() ||
      !at ||
      at < start ||
      new Date(at).getTime() <= view.now ||
      new Date(draft[i + 1]?.at ?? end).getTime() - new Date(at).getTime() < 600000,
  );
  const append = () => {
    const last = new Date(draft.at(-1)?.at ?? start).getTime();
    const limit = new Date(end).getTime();
    const at = last + 1200000 <= limit ? stamp((last + limit) / 2) : "";
    setDraft([
      ...draft,
      {
        id: crypto.randomUUID(),
        at,
        item: { mode: "remind", title: "", note: "", when: { kind: "once", at } },
      },
    ]);
  };
  const generate = async () => {
    if (method === "model" && (!model || model !== ref)) return;
    setPending(true);
    setError("");
    try {
      const items = await host().calendarPlan({
        goal,
        start,
        end,
        ...(method === "model" ? { model } : {}),
      });
      setDraft(
        items.map((item) => {
          const at = item.when.kind === "once" ? item.when.at.replace(" ", "T") : "";
          return { id: at, item, at };
        }),
      );
    } catch (e) {
      const message = e instanceof Error ? e.message : "";
      setError(
        message.match(
          /(请选未来|空闲时间不足|请填写 1 到|模型未给出|所选模型当前不可用).*$/,
        )?.[0] ?? "暂时无法生成计划，请稍后再试，或切换到「每行一步」。",
      );
    } finally {
      setPending(false);
    }
  };
  const submit = async () => {
    const items = draft.map(
      ({ item, at }, i): CalendarEntry => ({
        ...item,
        when: { kind: "once", at },
        until: draft[i + 1]?.at ?? end,
      }),
    );
    if (await save({ op: "save", items, fromPlan: true })) close();
  };
  return (
    <Modal
      wide
      title={preview ? "确认日程" : "目标排期"}
      onClose={close}
      description={
        preview
          ? "每一步单独触发。超过下一步的时间或计划截止时间，尚未触发的步骤自动跳过。"
          : "先预览，再决定哪些步骤交给主代理。未确认的草稿不会执行。"
      }
      footer={
        <>
          {preview && (
            <Button
              className="mr-auto"
              variant="ghost"
              disabled={busy}
              onClick={() => setDraft([])}
            >
              <ArrowLeft size={14} />
              重新排期
            </Button>
          )}
          <Button variant="ghost" disabled={busy} onClick={close}>
            取消
          </Button>
          {preview ? (
            <Button variant="primary" disabled={busy || invalid} onClick={submit}>
              确认加入 {draft.length} 项
            </Button>
          ) : (
            <Button
              variant="primary"
              disabled={
                pending ||
                !start ||
                !end ||
                !goal.trim() ||
                (method === "model" && (!model || ref !== model))
              }
              onClick={generate}
            >
              {pending ? "正在排期…" : "预览计划"}
            </Button>
          )}
        </>
      }
    >
      {preview ? (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-ink-muted">
            截止 {end.replace("T", " ")} · {work} 项调用主代理，{draft.length - work} 项只提醒。
            {work ? "主代理可使用已授权的工具。" : "提醒会发到对话和已连接的渠道。"}
          </p>
          {method === "model" && <p className="break-words text-ink-2 text-sm">原目标 · {goal}</p>}
          {draft.map(({ item, at, id }, i) => {
            const update = (patch: Partial<CalendarEntry>, time = at) =>
              setDraft(
                draft.map((r) => (r.id === id ? { id, at: time, item: { ...item, ...patch } } : r)),
              );
            return (
              <div key={id} className="flex flex-col gap-2 rounded-card border border-line p-3">
                <div className="flex items-center gap-2">
                  <span className="text-ink-muted text-sm">{String(i + 1).padStart(2, "0")}</span>
                  <input
                    aria-label={`步骤标题 ${i + 1}`}
                    className={`${inputClass} min-w-0 flex-1`}
                    value={item.title}
                    maxLength={40}
                    onChange={(e) => update({ title: e.target.value })}
                  />
                  <Button
                    variant="ghost"
                    aria-label={`移除步骤 ${i + 1}`}
                    onClick={() => setDraft(draft.filter((r) => r.id !== id))}
                  >
                    <Trash2 size={14} />
                  </Button>
                </div>
                <textarea
                  className={inputClass}
                  rows={2}
                  aria-label={`步骤内容 ${i + 1}`}
                  maxLength={2000}
                  value={item.note}
                  onChange={(e) => update({ note: e.target.value })}
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <input
                      className={inputClass}
                      aria-label={`开始时间 ${i + 1}`}
                      type="datetime-local"
                      value={at}
                      onChange={(e) => update({}, e.target.value)}
                    />
                  </div>
                  <ExecutionMode value={item.mode} change={(mode) => update({ mode })} />
                </div>
              </div>
            );
          })}
          {draft.length < 6 && (
            <Button className="self-start" disabled={busy} onClick={append}>
              补充一步
            </Button>
          )}
          {invalid && (
            <p className="text-danger-text">请补全步骤，选择未来时间，并为每步至少留出 10 分钟。</p>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <Segmented
            label="安排方式"
            options={[
              { value: "model", label: "模型拆解" },
              { value: "manual", label: "每行一步" },
            ]}
            value={method}
            onChange={(v) => {
              if (!pending) {
                setMethod(v);
                setError("");
              }
            }}
          />
          {!goal && (
            <Button
              variant="link"
              className="self-start"
              disabled={pending}
              onClick={() =>
                setGoal(
                  method === "model"
                    ? "准备一场产品演示，需要演示提纲、测试清单和备用方案。"
                    : "整理演示提纲\n准备测试清单\n拟定备用方案",
                )
              }
            >
              填入示例
            </Button>
          )}
          <Field
            label={method === "model" ? "想完成什么" : "按顺序写下步骤（最多 6 行）"}
            hint={
              method === "model"
                ? model === ref && model
                  ? `将目标发送给 ${model} 拆成 2–4 步。已有日程留在本机。`
                  : "主管模型不可用或已切换。请重新打开，或选择「每行一步」。"
                : "本机排期，无需模型。"
            }
          >
            <textarea
              className={inputClass}
              rows={4}
              maxLength={1200}
              disabled={pending}
              value={goal}
              placeholder={
                method === "model"
                  ? "例如，准备周五的产品演示，整理演示流程、检查风险并制定备用方案"
                  : "列出要演示的功能\n检查演示环境\n准备常见问题"
              }
              onChange={(e) => setGoal(e.target.value)}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="最早开始">
              <input
                className={inputClass}
                type="datetime-local"
                value={start}
                disabled={pending}
                onChange={(e) => setStart(e.target.value)}
              />
            </Field>
            <Field label="计划截止">
              <input
                className={inputClass}
                type="datetime-local"
                value={end}
                disabled={pending}
                onChange={(e) => setEnd(e.target.value)}
              />
            </Field>
          </div>
          <p className="text-sm text-ink-muted">
            避开免打扰时段和已有日程的触发时间。每步至少留出 10 分钟。
          </p>
          {error && <p className="text-danger-text">{error}</p>}
        </div>
      )}
    </Modal>
  );
}
