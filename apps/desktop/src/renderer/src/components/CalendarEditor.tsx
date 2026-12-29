import type { CalendarEntry } from "@agentherd/host/api";
import { useState } from "react";
import { type CalendarProps, defaultStart, type EventRow, stamp, weekDays } from "./calendarDays";
import { Modal } from "./Modal";
import { Button, Field, inputClass, Segmented } from "./ui";

const modes = [
  { value: "remind", label: "提醒我" },
  { value: "work", label: "主代理执行" },
] as const;
export function ExecutionMode({
  value,
  change,
}: {
  value: CalendarEntry["mode"];
  change: (value: CalendarEntry["mode"]) => void;
}) {
  return <Segmented label="执行方式" value={value} options={modes} onChange={change} />;
}

export function CalendarEditor({
  view,
  busy,
  save,
  selected,
  event,
  close,
}: CalendarProps & { selected: number; event?: EventRow; close: () => void }) {
  const [title, setTitle] = useState(event?.title ?? "");
  const [note, setNote] = useState(event?.note ?? "");
  const [mode, setMode] = useState<CalendarEntry["mode"]>(event?.mode ?? "remind");
  const [freq, setFreq] = useState<CalendarEntry["when"]["kind"]>(event?.when.kind ?? "once");
  const [when, setWhen] = useState(
    event?.when.kind === "once"
      ? event.when.at.replace(" ", "T")
      : stamp(defaultStart(view.now, selected)),
  );
  const [clock, setClock] = useState(event?.when.kind === "daily" ? event.when.at : "09:00");
  const [days, setDays] = useState(event?.when.kind === "daily" ? (event.when.days ?? []) : []);
  const [hours, setHours] = useState(event?.when.kind === "every" ? event.when.hours : 4);
  const [grace, setGrace] = useState(event?.catchUpMinutes ?? 0);
  const limits = [5, 15, 30, 60, 180, 720, 1440];
  const [until, setUntil] = useState(event?.until?.replace(" ", "T") ?? "");
  const [team, setTeam] = useState(event?.guard?.team ?? "");
  const [guard, setGuard] = useState<"unfinished" | "delivered">(
    event?.guard?.when ?? "unfinished",
  );
  const [removing, setRemoving] = useState(false);
  const replace = event ? { id: event.id, version: event.version } : undefined;
  const once = freq === "once";
  const invalid = once
    ? !when || new Date(when).getTime() <= view.now || (!!until && until <= when)
    : freq === "daily"
      ? !clock
      : hours < 1 || hours > 168;
  const submit = async () => {
    const item: CalendarEntry = {
      title,
      note,
      mode,
      when: once
        ? { kind: "once", at: when }
        : freq === "daily"
          ? { kind: "daily", at: clock, days }
          : { kind: "every", hours },
      ...(once && team ? { guard: { team, when: guard } } : {}),
      ...(once && until ? { until } : {}),
      ...(!once && grace ? { catchUpMinutes: grace } : {}),
    };
    if (await save({ op: "save", items: [item], replace })) close();
  };
  if (removing && replace)
    return (
      <Modal
        title="删除这条日程？"
        onClose={close}
        footer={
          <>
            <Button disabled={busy} onClick={() => setRemoving(false)}>
              返回
            </Button>
            <Button
              variant="danger"
              disabled={busy}
              onClick={async () => {
                if (await save({ op: "remove", ...replace })) close();
              }}
            >
              确认删除
            </Button>
          </>
        }
      >
        删除「{event?.title}」后，信箱也将停止这项安排。历史记录仍然保留。
      </Modal>
    );
  return (
    <Modal
      title={event ? "编辑日程" : "新建日程"}
      description="按本机时间检查。休眠期间错过的日程，在唤醒后重新判断。"
      onClose={close}
      footer={
        <>
          {event && (
            <Button
              variant="danger"
              className="mr-auto"
              disabled={busy}
              onClick={() => setRemoving(true)}
            >
              删除日程
            </Button>
          )}
          <Button variant="ghost" disabled={busy} onClick={close}>
            取消
          </Button>
          <Button
            variant="primary"
            disabled={busy || invalid || !title.trim() || !note.trim()}
            onClick={submit}
          >
            {event ? "保存修改" : "加入日历"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="标题">
          <input
            className={inputClass}
            value={title}
            maxLength={40}
            placeholder="例如，整理当天的任务进度"
            onChange={(e) => setTitle(e.target.value)}
          />
        </Field>
        <ExecutionMode value={mode} change={setMode} />
        <Field
          label={mode === "remind" ? "提醒内容" : "到时交给主代理的指令"}
          hint={
            mode === "remind"
              ? "只发到对话和已连接的渠道，不调用模型。"
              : "将调用届时的主管模型，可使用已授权的工具。需要审批的操作仍等待你确认。"
          }
        >
          <textarea
            className={inputClass}
            value={note}
            rows={2}
            maxLength={2000}
            onChange={(e) => setNote(e.target.value)}
          />
        </Field>
        <div className="grid grid-cols-[0.65fr_1.35fr] gap-3">
          <Field label="重复">
            <select
              className={inputClass}
              value={freq}
              onChange={(e) => setFreq(e.target.value as typeof freq)}
            >
              <option value="once">单次</option>
              <option value="daily">按星期</option>
              <option value="every">按间隔</option>
            </select>
          </Field>
          {once ? (
            <Field label="执行时间">
              <input
                className={inputClass}
                type="datetime-local"
                value={when}
                onChange={(e) => setWhen(e.target.value)}
              />
            </Field>
          ) : freq === "daily" ? (
            <Field label="每天的时间">
              <input
                className={inputClass}
                type="time"
                value={clock}
                onChange={(e) => setClock(e.target.value)}
              />
            </Field>
          ) : (
            <Field label="间隔小时数（1–168）">
              <input
                className={inputClass}
                type="number"
                min={1}
                max={168}
                value={hours}
                onChange={(e) => setHours(Number(e.target.value))}
              />
            </Field>
          )}
        </div>
        {freq === "daily" && (
          <div>
            <div className="grid grid-cols-7 gap-1">
              {weekDays.map((d, i) => (
                <Button
                  key={d}
                  aria-pressed={days.includes(i + 1)}
                  variant={days.includes(i + 1) ? "primary" : "secondary"}
                  onClick={() =>
                    setDays(
                      days.includes(i + 1) ? days.filter((n) => n !== i + 1) : [...days, i + 1],
                    )
                  }
                >
                  {d}
                </Button>
              ))}
            </div>
            <p className="mt-1 text-ink-muted text-sm">留空即每天执行。</p>
          </div>
        )}
        {!once && (
          <Field
            label="错过后的补做时限"
            hint={
              grace
                ? "以最近一轮为准。超时就跳过，下一轮沿原时间表执行。免打扰期间也会计时。"
                : freq === "every"
                  ? "恢复后最多补做一次，再从实际处理时间起算下次间隔。"
                  : "恢复后最多补做一次，下一轮按原定日期和时间执行。"
            }
          >
            <select
              aria-label="错过后的补做时限"
              className={inputClass}
              value={grace}
              onChange={(e) => setGrace(Number(e.target.value))}
            >
              <option value={0}>不限时，恢复后补一次</option>
              {grace > 0 && !limits.includes(grace) && (
                <option value={grace}>最多迟到 {grace} 分钟</option>
              )}
              {limits.map((n) => (
                <option value={n} key={n}>
                  最多迟到 {n < 60 ? `${n} 分钟` : `${n / 60} 小时`}
                </option>
              ))}
            </select>
          </Field>
        )}
        {once && event?.catchUpMinutes && (
          <p className="text-sm text-warning-text">改为单次日程后，请用失效时间限制补做。</p>
        )}
        {once ? (
          <>
            <Field label="失效时间（可选）" hint="到这个时间还没满足条件，就跳过本次安排。">
              <input
                className={inputClass}
                type="datetime-local"
                value={until}
                onChange={(e) => setUntil(e.target.value)}
              />
            </Field>
            {(!!view.teams.length || !!team) && (
              <Field label="关联团队任务（可选）">
                <select
                  className={inputClass}
                  value={team}
                  onChange={(e) => setTeam(e.target.value)}
                >
                  <option value="">不关联任务</option>
                  {view.teams.map((t) => (
                    <option value={t.id} key={t.id}>
                      {t.goal}
                    </option>
                  ))}
                  {team && !view.teams.some((t) => t.id === team) && (
                    <option value={team}>{event?.teamTitle ?? "原任务已移除"}</option>
                  )}
                </select>
              </Field>
            )}
            {team && (
              <Segmented
                label="交付条件"
                value={guard}
                onChange={setGuard}
                options={[
                  { value: "unfinished", label: "已交付就跳过" },
                  { value: "delivered", label: "等交付后再执行" },
                ]}
              />
            )}
          </>
        ) : (
          (event?.guard || event?.until) && (
            <p className="text-danger-text">改为重复执行会移除原来的任务条件和失效时间。</p>
          )
        )}
        {invalid && (
          <p className="text-danger-text">
            请检查时间。单次日程须设在未来，失效时间要晚于开始时间。
          </p>
        )}
      </div>
    </Modal>
  );
}
