import type { CalendarChange, TreeView } from "@agentherd/host/api";
import { Clock3, Lightbulb } from "lucide-react";
import { useState } from "react";
import { type CalendarProps, stamp } from "./calendarDays";
import { Modal } from "./Modal";
import { Button, Field, inputClass, Switch } from "./ui";

type Timing = NonNullable<TreeView["calendar"]>["future"]["timing"];
type Choice = Extract<CalendarChange, { op: "timing" }>["change"];
const hour = (h: number) => String(h).padStart(2, "0");
const label = (h: number) => `${hour(h)}:00 – ${hour(h)}:59`;
const date = (at: number) => stamp(at).slice(5).replace("T", " ");

function Settings({
  data,
  busy,
  apply,
  close,
}: {
  data: Timing;
  busy: boolean;
  apply: (change: Choice) => Promise<boolean>;
  close: () => void;
}) {
  const c = data.candidate;
  const [selected, set] = useState<string>(() => String(c?.hour ?? data.hour ?? ""));
  const use = Number(selected);
  const accept = c?.hour === use && selected !== "";
  const version = data.version;
  async function save() {
    if (selected === "") {
      if (await apply({ choice: "reset", version })) close();
    } else if (await apply({ choice: accept ? "accept" : "set", hour: use, version })) close();
  }
  return (
    <Modal
      title="复盘时间偏好"
      onClose={close}
      footer={
        <>
          <Button disabled={busy} variant="ghost" onClick={close}>
            关闭
          </Button>
          <Button
            disabled={busy || selected === String(data.hour ?? "")}
            variant="primary"
            onClick={() => void save()}
          >
            {accept ? "采用建议" : selected === "" ? "恢复尽早复盘" : "保存时段"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 py-3">
        {c && (
          <div className="flex flex-col gap-2 rounded-xl bg-accent-soft p-3.5">
            <div className="flex items-center gap-2 font-medium text-accent-text">
              <Lightbulb size={16} />
              建议优先安排在 {label(c.hour)}
            </div>
            <p className="text-ink-2 text-sm leading-5">
              最近改过时间的 {data.moves.length} 个计划中，你把 {c.support} 个调到了这个时段，涉及{" "}
              {c.days} 个日期。确认后才会生效。
            </p>
            <div>
              <Button
                disabled={busy}
                size="sm"
                onClick={() => void apply({ choice: "dismiss", version })}
              >
                忽略这批记录
              </Button>
            </div>
          </div>
        )}
        <Field
          label="自动复盘优先时段（本地时间）"
          hint="只调整 Noi 安排的复盘。你指定的时间、固定提醒和首次跟进保持不变。"
        >
          <select
            aria-label="自动复盘优先时段"
            className={inputClass}
            value={selected}
            onChange={(e) => set(e.target.value)}
          >
            <option value="">有空就尽早复盘</option>
            {Array.from({ length: 24 }, (_, i) => i).map((i) => (
              <option value={i} key={i}>
                {label(i)}
              </option>
            ))}
          </select>
        </Field>
        <p className="text-ink-2 text-sm leading-5">
          优先时段最多推迟 2 小时，避免跨日。遇到占用、免打扰，或距截止不足 30
          分钟时，仍选最早可用时间。
        </p>
        <div className="flex items-center justify-between gap-4 border-line border-t pt-4">
          <span className="font-medium">根据手动改期建议时段</span>
          <Switch
            label="根据手动改期建议时段"
            checked={!data.disabled}
            disabled={busy}
            onChange={(on) => void apply({ choice: on ? "enable" : "disable", version })}
          />
        </div>
        <p className="text-sm leading-5 text-ink-muted">
          本机只统计近 30 天最多 8
          个计划的最后一次桌面改期，时间记录不发送给模型。关闭会清除建议记录，保留已设置的时段。
        </p>
        {!data.disabled && (
          <details className="rounded-lg bg-inset p-3 text-sm" open={!!c}>
            <summary className="cursor-pointer font-medium">
              改期依据 · {data.moves.length} 个计划
            </summary>
            <p className="mt-2 text-ink-muted">
              至少 3 个计划，80% 以上调到同一小时，且覆盖两个或更多日期。
            </p>
            {data.moves.map((m) => (
              <div
                key={m.serial}
                className={`mt-1.5 tabular-nums ${c && c.hour === m.hour ? "text-accent-text" : "text-ink-2"}`}
              >
                {date(m.from)} → {date(m.to)}
              </div>
            ))}
          </details>
        )}
      </div>
    </Modal>
  );
}
export function ReviewTiming({
  busy,
  save,
  data,
}: Pick<CalendarProps, "save" | "busy"> & { data: Timing }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" disabled={busy} onClick={() => setOpen(true)}>
        {data.candidate ? (
          <Lightbulb size={14} className="text-accent-text" />
        ) : (
          <Clock3 size={14} />
        )}
        {data.candidate
          ? "复盘时段建议"
          : data.hour === undefined
            ? "时间偏好"
            : `优先 ${hour(data.hour)} 点`}
      </Button>
      {open && (
        <Settings
          key={data.version}
          busy={busy}
          data={data}
          apply={(change) => save({ op: "timing", change })}
          close={() => {
            if (!busy) setOpen(false);
          }}
        />
      )}
    </>
  );
}
