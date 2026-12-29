import type { TreeView } from "@agentherd/host/api";
import { CalendarClock, Check } from "lucide-react";
import { useEffect, useState } from "react";
import { host } from "../store";
import { stamp } from "./calendarDays";
import { Modal } from "./Modal";
import { Button, Field, inputClass } from "./ui";

type Advice = NonNullable<NonNullable<TreeView["reviewPreview"]>["advice"]>;
type Plan = NonNullable<TreeView["calendar"]>["future"]["plans"][number];
const label: Record<Advice["issue"], string> = {
  cap: "今天的复盘次数已用完，最早明天再试。",
  quiet: "这个时间在免打扰时段内，复盘会顺延。",
  busy: "与另一个日程、提醒或复盘相隔不足 10 分钟。",
  tight: "距截止时间不足 10 分钟，复盘可能来不及完成。",
  noSlot: "截止前暂无复盘空档。空出时间后会自动重排。",
};
export function ReviewWarning({
  advice,
  disabled,
  choose,
  preview = false,
}: {
  advice: Advice;
  disabled: boolean;
  choose: (t: number) => void;
  preview?: boolean;
}) {
  const next = advice.alternative;
  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-warning-soft px-3 py-2.5 text-sm text-warning-text"
    >
      <div className="flex min-w-0 flex-1 items-start gap-2">
        <CalendarClock size={15} className="mt-0.5 shrink-0" />
        <div className="min-w-36">
          {label[advice.issue]}
          {!next && advice.issue !== "noSlot" && (
            <p className="mt-1 text-xs">此后到截止前没有可推荐的空档。可提前复盘或延长截止时间。</p>
          )}
        </div>
      </div>
      {next !== undefined && (
        <Button variant="secondary" size="sm" disabled={disabled} onClick={() => choose(next)}>
          {preview ? "选用" : "改到"} {stamp(next).slice(5).replace("T", " ")}
        </Button>
      )}
    </div>
  );
}

/** Only timing inputs cross IPC. Never send the goal or start a review on an edit. */
export function ReviewPreview({
  at,
  until,
  id,
  busy,
  choose,
  view,
}: {
  at: string;
  until: string;
  id?: string | undefined;
  busy: boolean;
  choose: (time: string) => void;
  view: TreeView;
}) {
  const [result, setResult] = useState<{
    key: string;
    advice?: Advice | undefined;
    error?: boolean;
  }>();
  // The tree is refreshed every two seconds. Invalidate advice on schedule edits,
  // not on every fresh snapshot or when the owner types the goal.
  const key = JSON.stringify([
    at,
    until,
    id,
    view.quiet,
    view.calendar?.future.spent,
    view.calendar?.events.map((e) => e.version),
    view.rules.map((r) => ("due" in r ? [r.id, r.due] : r.id)),
    view.calendar?.future.plans.map((p) => [p.id, p.version]),
  ]);
  const start = Date.parse(at),
    end = Date.parse(until);
  const valid = start > view.now && start < end && end <= view.now + 31 * 86400000;
  useEffect(() => {
    if (!valid) return;
    let live = true;
    const timer = window.setTimeout(async () => {
      try {
        const snapshot = await host().treeView({
          op: "reviewPreview",
          at,
          until,
          ...(id ? { id } : {}),
        });
        if (live)
          setResult({
            key,
            advice: snapshot.reviewPreview?.advice,
            error: !snapshot.reviewPreview,
          });
      } catch {
        if (live) setResult({ key, error: true });
      }
    }, 260);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [at, until, id, key, valid]);
  if (!at || !until) return null;
  if (!valid)
    return (
      <p role="status" className="text-sm text-warning-text">
        请选择未来 31 天内的时间，复盘须早于截止时间。
      </p>
    );
  if (result?.key !== key) return <p className="text-sm text-ink-muted">正在核对本机日程…</p>;
  if (result.error)
    return (
      <p role="status" className="text-sm text-warning-text">
        暂时无法核对空档，保存时请留意所选时间。
      </p>
    );
  if (!result.advice)
    return (
      <p role="status" className="flex items-center gap-1.5 text-sm text-ink-muted">
        <Check size={14} />
        所选时间暂无冲突
      </p>
    );
  return (
    <ReviewWarning
      advice={result.advice}
      disabled={busy}
      preview
      choose={(t) => choose(stamp(t))}
    />
  );
}

export function ExtendDeadline({
  plan,
  busy,
  view,
  close,
  extend,
}: {
  plan: Plan;
  busy: boolean;
  view: TreeView;
  close: () => void;
  extend: (until: string) => Promise<boolean>;
}) {
  const max = stamp(view.now + 31 * 86400000);
  const [until, setUntil] = useState(() =>
    stamp(Math.min(plan.until + 24 * 3600000, view.now + 31 * 86400000)),
  );
  const latest = view.calendar?.future.plans.find((row) => row.id === plan.id);
  const stale = latest?.version !== plan.version || view.now >= plan.until;
  const allow = !stale && !!until && until <= max && Date.parse(until) > plan.until;
  const save = async () => {
    if (allow && (await extend(until))) close();
  };
  return (
    <Modal
      title="延长截止时间"
      onClose={close}
      footer={
        <>
          <Button variant="ghost" onClick={close} disabled={busy}>
            取消
          </Button>
          <Button variant="primary" disabled={busy || !allow} onClick={() => void save()}>
            确认延期
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 py-3">
        <p className="line-clamp-3 font-medium">{plan.goal}</p>
        <Field
          label="新的截止时间"
          hint={`原定 ${stamp(plan.until).replace("T", " ")}。最晚可选未来 31 天。`}
        >
          <input
            type="datetime-local"
            className={inputClass}
            min={stamp(plan.until + 60000)}
            max={max}
            value={until}
            onChange={(e) => setUntil(e.target.value)}
          />
        </Field>
        <p className="text-ink-2 text-sm">
          保留草稿和已用次数，还能复盘 {plan.limit - plan.used} 次。
          {plan.pinned ? "你指定的复盘时间不变。" : "自动复盘将按新期限重新排期。"}
        </p>
        {stale && <p className="text-sm text-warning-text">计划已更新或过期，请关闭后刷新。</p>}
      </div>
    </Modal>
  );
}
