import type { TreeAction, TreeView } from "@agentherd/host/api";
import { useState } from "react";
import { Modal } from "./Modal";
import { Button, Field, inputClass, Segmented } from "./ui";

const modes = [
  { value: "remind", label: "单次提醒" },
  { value: "every", label: "定期提醒" },
  { value: "watch", label: "任务催办" },
  { value: "after", label: "交付后提醒" },
] as const;
type Mode = (typeof modes)[number]["value"];
const progress = { ready: "待继续", blocked: "受阻", running: "进行中", planned: "待运行" };
const units = { s: "秒", m: "分钟", h: "小时", d: "天" };
const defaults = {
  remind: { amount: "30", unit: "s", note: "起来活动一下" },
  every: { amount: "45", unit: "m", note: "起身休息，看看远处" },
  watch: { amount: "20", unit: "m", note: "" },
  after: { amount: "", unit: "m", note: "核对交付结果和未验证的事项" },
};
export type TreeDialog = "add" | "quiet" | TreeView["rules"][number];

export function TreeEditor({
  dialog,
  view,
  busy,
  onClose,
  onSave,
}: {
  dialog: TreeDialog;
  view: TreeView;
  busy: boolean;
  onClose: () => void;
  onSave: (action: TreeAction) => void;
}) {
  const [mode, setMode] = useState<Mode>("remind");
  const [fields, setFields] = useState(defaults);
  const [team, setTeam] = useState(view.teams[0]?.id ?? "");
  const [from, setFrom] = useState(view.quiet?.slice(0, 5) ?? "23:00");
  const [until, setUntil] = useState(view.quiet?.slice(6) ?? "08:00");
  const cancel = (
    <Button variant="ghost" onClick={onClose} disabled={busy}>
      取消
    </Button>
  );
  const close = () => {
    if (!busy) onClose();
  };

  if (dialog === "quiet")
    return (
      <Modal
        title="免打扰时段"
        onClose={close}
        description="按本机时间生效。日程和提醒在时段结束后重新判断，已失效的安排将跳过。"
        footer={
          <>
            {view.quiet && (
              <Button
                className="mr-auto"
                disabled={busy}
                onClick={() => onSave({ op: "quiet", range: "off" })}
              >
                关闭免打扰
              </Button>
            )}
            {cancel}
            <Button
              variant="primary"
              disabled={busy || !from || !until || from === until}
              onClick={() => onSave({ op: "quiet", range: `${from}-${until}` })}
            >
              保存时段
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-4">
          <Field label="开始">
            <input
              className={inputClass}
              type="time"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
          </Field>
          <Field label={until < from ? "次日结束" : "结束"}>
            <input
              className={inputClass}
              type="time"
              value={until}
              onChange={(e) => setUntil(e.target.value)}
            />
          </Field>
        </div>
        {from === until && <p className="mt-2 text-danger-text">开始与结束时间需要不同。</p>}
      </Modal>
    );
  if (dialog !== "add")
    return (
      <Modal
        title="删除这条规则？"
        onClose={close}
        description="关联的团队任务会保留。"
        footer={
          <>
            {cancel}
            <Button
              variant="danger"
              disabled={busy}
              onClick={() => onSave({ op: "remove", id: dialog.id })}
            >
              确认删除
            </Button>
          </>
        }
      >
        <p className="break-words text-ink-2">
          {dialog.kind === "watch" ? (dialog.goal ?? dialog.team) : dialog.note}
        </p>
      </Modal>
    );

  const values = fields[mode];
  const change = (patch: Partial<typeof values>) =>
    setFields({ ...fields, [mode]: { ...values, ...patch } });
  const wait = values.amount + values.unit;
  const needsTeam = mode === "watch" || mode === "after";
  const validTeam = view.teams.some((t) => t.id === team);
  const duplicate = needsTeam && view.rules.some((r) => r.kind === mode && r.team === team);
  const valid =
    !duplicate &&
    (!needsTeam || validTeam) &&
    (mode === "watch" || values.note.trim()) &&
    (mode === "after" || /^[1-9]\d{0,7}$/.test(values.amount));
  function submit() {
    if (!valid || busy) return;
    if (mode === "watch") onSave({ op: mode, team, wait });
    else if (mode === "after") onSave({ op: mode, team, note: values.note });
    else onSave({ op: mode, note: values.note, wait });
  }
  return (
    <Modal
      title="添加规则"
      onClose={close}
      footer={
        <>
          {cancel}
          <Button variant="primary" disabled={!valid || busy} onClick={submit}>
            保存规则
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Segmented label="规则类型" options={modes} value={mode} onChange={setMode} />
        {needsTeam && (
          <Field
            label="跟进的团队任务"
            hint={
              view.teams.length
                ? "可选择最近 20 个任务中尚未交付的任务。"
                : "暂无未交付任务。先在对话里创建团队任务，或从 Codex 移交。"
            }
          >
            <select
              className={inputClass}
              value={validTeam ? team : ""}
              disabled={!view.teams.length}
              onChange={(e) => setTeam(e.target.value)}
            >
              <option value="">选择未交付任务</option>
              {view.teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {progress[t.status]} · {t.goal} · {t.id}
                </option>
              ))}
            </select>
          </Field>
        )}
        {mode !== "after" && (
          <div className="grid grid-cols-[1fr_112px] gap-3">
            <Field
              label={
                mode === "watch" ? "多久未交付时催办" : mode === "every" ? "每隔" : "多久后提醒"
              }
            >
              <input
                type="number"
                className={inputClass}
                min="1"
                step="1"
                value={values.amount}
                onChange={(e) => change({ amount: e.target.value })}
              />
            </Field>
            <Field label="单位">
              <select
                className={inputClass}
                value={values.unit}
                onChange={(e) => change({ unit: e.target.value })}
              >
                {Object.entries(units).map(([unit, label]) => (
                  <option key={unit} value={unit}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        )}
        {mode !== "watch" && (
          <Field label="提醒内容">
            <input
              className={inputClass}
              value={values.note}
              maxLength={120}
              onChange={(e) => change({ note: e.target.value })}
            />
          </Field>
        )}
        <p className="rounded-md bg-inset px-3 py-2.5 text-ink-2 text-sm">
          {
            {
              remind: "时间到了提醒一次，最短 5 秒。发送后自动移除。",
              every: "间隔至少 1 分钟。错过多次时只补发一次。",
              watch: "任务受阻时提前提醒。到期未交付也会提醒，先交付则自动取消。最多提醒一次。",
              after: "任务交付后提醒一次。任务被删除时自动取消。",
            }[mode]
          }{" "}
          提醒将发到对话和已连接的渠道。
        </p>
        {duplicate && <p className="text-danger-text">这个任务已设置同类规则。</p>}
        {(view.paused || view.muted) && (
          <p className="text-warning-text">
            {view.paused ? "当前已暂停，恢复后才会检查。" : "当前处于免打扰时段，稍后重新判断。"}
          </p>
        )}
      </div>
    </Modal>
  );
}
