import type { CalendarChange, TreeView } from "@agentherd/host/api";
import {
  Bot,
  CalendarClock,
  Check,
  ChevronRight,
  Clock3,
  ExternalLink,
  Pause,
  Play,
  Plus,
  Square,
} from "lucide-react";
import { useState } from "react";
import { useApp } from "../store";
import { type CalendarProps, day, defaultStart, stamp } from "./calendarDays";
import { Modal } from "./Modal";
import { ExtendDeadline, ReviewPreview, ReviewWarning } from "./ReviewAdvice";
import { ReviewTiming } from "./ReviewTiming";
import { Badge, Button, Field, Group, inputClass, Section } from "./ui";

type Change = Extract<CalendarChange, { op: "future" }>["change"];
export type Plan = NonNullable<TreeView["calendar"]>["future"]["plans"][number];
const when = (at: number) => stamp(at).slice(5).replace("T", " ");
const labels = {
  active: "跟进中",
  asking: "等你补充",
  stopped: "已停止",
  finished: "已交付",
  expired: "已到期",
  exhausted: "次数已用完",
};
const actor = { noi: "Noi", owner: "你", host: "本机" };
const open = (p: Plan) => p.phase === "active" || p.phase === "asking";
export function planStatus(p: Plan) {
  if (p.paused) return "已暂停";
  if (p.phase !== "active") return labels[p.phase];
  if (p.decision.intent === "delivery") return p.step ? "等步骤交付" : "等团队交付";
  if (p.waitForChange && p.decision.intent === "early") return "等团队进展";
  if (
    ["review", "ready", "changed"].includes(p.decision.intent) &&
    p.history.at(-1)?.reason === "等待可用的主管模型"
  )
    return "等待主管模型";
  return p.decision.intent === "early" ? "跟进中" : p.decision.reason;
}

type Edit =
  | {
      kind: "new";
      source?: {
        id: string;
        goal: string;
        key: string;
        steps: { key: string; task: string; state: string }[];
      };
    }
  | { kind: "stop" | "revise"; plan: Plan };
export function PlanEditor({
  edit,
  view,
  selected,
  busy,
  send,
  close,
}: {
  edit: Edit;
  view: TreeView;
  selected: number;
  busy: boolean;
  send: (change: Change) => Promise<boolean>;
  close: () => void;
}) {
  const p = edit.kind === "new" ? undefined : edit.plan;
  const [goal, setGoal] = useState("");
  const source = edit.kind === "new" ? edit.source : undefined;
  const [team, setTeam] = useState(source?.id ?? "");
  const [gate, setGate] = useState(source ? `step/${source.key}` : "");
  const steps = source?.steps ?? view.teams.find((t) => t.id === team)?.steps ?? [];
  const step = gate.startsWith("step/") ? gate.slice(5) : undefined;
  const after = !!(team && gate);
  const invalidStep = step !== undefined && !steps.some((s) => s.key === step);
  const completed =
    after &&
    steps.length > 0 &&
    (step
      ? steps.some((s) => s.key === step && s.state === "done")
      : steps.every((s) => s.state === "done"));
  const [at, setAt] = useState(() =>
    !p && day(selected) > day(view.now) ? stamp(defaultStart(view.now, selected)) : "",
  );
  const [until, setUntil] = useState(() => stamp((at ? +new Date(at) : view.now) + 24 * 3600000));
  const [selectedSlot, setSelectedSlot] = useState(false);
  const [limit, setLimit] = useState(source ? 2 : 4);
  const current = view.calendar?.future.plans.find((row) => row.id === p?.id);
  const stale = !!p && current?.version !== p.version;
  const stopping = edit.kind === "stop";
  const needsText = !p || p.phase === "asking";
  const deadline = p ? stamp(p.until) : until;
  const invalid =
    !stopping &&
    ((!goal.trim() && (needsText || !at)) ||
      (!p && !until) ||
      (!!at && !(Date.parse(at) > view.now && Date.parse(at) < Date.parse(deadline))) ||
      (!p &&
        !(Date.parse(until) > view.now + 60000 && Date.parse(until) <= view.now + 31 * 86400000)));
  const appointment = at ? { at, ...(selectedSlot ? { requireFree: true } : {}) } : {};
  async function apply() {
    const change: Change = p
      ? {
          op: stopping ? "stop" : "revise",
          id: p.id,
          version: p.version,
          ...appointment,
          ...(goal.trim() ? { note: goal.trim() } : {}),
        }
      : {
          op: "create",
          goal,
          until,
          limit,
          ...appointment,
          ...(team ? { team } : {}),
          ...(after ? { trigger: "delivery" as const } : {}),
          ...(step ? { step } : {}),
        };
    if (await send(change)) close();
  }
  return (
    <Modal
      title={stopping ? "停止跟进" : p ? "调整计划" : source ? "交付后跟进" : "交给 Noi 跟进"}
      onClose={close}
      footer={
        <>
          <Button variant="ghost" onClick={close} disabled={busy}>
            取消
          </Button>
          <Button
            variant={stopping ? "danger" : "primary"}
            disabled={busy || invalid || stale || invalidStep}
            onClick={() => void apply()}
          >
            {stopping ? "确认停止" : p ? "保存调整" : "开始跟进"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 py-3">
        {p && <p className="line-clamp-3 font-medium">{p.goal}</p>}
        {stopping ? (
          <p className="text-ink-2">停止后不会再自动复盘。保留已经写好的草稿和调整记录。</p>
        ) : (
          <>
            {p?.question && <p className="rounded-lg bg-inset p-3">{p.question}</p>}
            {source && <p className="line-clamp-2 font-medium">{source.goal}</p>}
            <Field
              label={
                p
                  ? "补充信息或修改要求"
                  : after
                    ? "收到交付后，想让 Noi 做什么？"
                    : "希望 Noi 持续推进什么？"
              }
            >
              <textarea
                className={inputClass}
                maxLength={1200}
                rows={3}
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
                placeholder={
                  p
                    ? "写下新的要求，或只调整下次时间"
                    : after
                      ? "例如，整理出三项需确认的信息，附上你建议的处理方式。"
                      : "例如，先起草发布清单，等团队交付后补全风险项，遇到缺口再问我。"
                }
              />
            </Field>
            {!p && !source && (
              <Field label="关联团队任务（可选）">
                <select
                  className={inputClass}
                  value={team}
                  onChange={(e) => {
                    setTeam(e.target.value);
                    setGate("");
                  }}
                >
                  <option value="">仅根据目标和后续补充推进</option>
                  {view.teams.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.goal}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {!p && team && (
              <Field
                label="何时开始"
                hint={
                  invalidStep
                    ? "该步骤已移除，请重新选择。"
                    : after
                      ? `${completed ? "已交付，可在约定时间内开始。" : "本机等待，不消耗模型次数。"}只读取${step ? "这一步" : "该团队"}的交付摘要，不会代你启动任务。`
                      : "从现在或指定时间开始，团队进度变化时可提前复盘。"
                }
              >
                <select
                  aria-label="选择跟进条件"
                  className={inputClass}
                  value={gate}
                  onChange={(e) => setGate(e.target.value)}
                >
                  {!source && <option value="">持续关注进度</option>}
                  <option value="delivery">整个团队交付后</option>
                  {steps.map((s) => (
                    <option key={s.key} value={`step/${s.key}`}>
                      步骤 {s.key} 交付后 · {s.task.slice(0, 55)}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <div className="grid grid-cols-2 gap-3">
              <Field
                label={p ? "指定下次时间" : after ? "最早跟进时间" : "首次复盘"}
                hint={
                  p?.paused
                    ? "计划仍会保持暂停。"
                    : p?.pinned
                      ? "留空沿用你指定的时间。"
                      : after || p?.trigger
                        ? "留空则在收到交付后尽快开始。"
                        : "留空则尽快开始。指定时间后不会提前。"
                }
              >
                <input
                  type="datetime-local"
                  className={inputClass}
                  value={at}
                  min={stamp(view.now)}
                  max={p ? stamp(p.until) : until}
                  onChange={(e) => {
                    setAt(e.target.value);
                    setSelectedSlot(false);
                  }}
                />
              </Field>
              {p ? (
                <Field label="截止时间">
                  <input
                    type="datetime-local"
                    className={inputClass}
                    value={stamp(p.until)}
                    disabled
                  />
                </Field>
              ) : (
                <Field label="截止时间">
                  <input
                    type="datetime-local"
                    className={inputClass}
                    value={until}
                    min={at || stamp(view.now)}
                    onChange={(e) => setUntil(e.target.value)}
                  />
                </Field>
              )}
            </div>
            {at && (
              <ReviewPreview
                at={at}
                until={deadline}
                id={p?.id}
                busy={busy}
                view={view}
                choose={(time) => {
                  setAt(time);
                  setSelectedSlot(true);
                }}
              />
            )}
            {!at &&
              !p &&
              invalid &&
              until &&
              !(
                Date.parse(until) > view.now + 60000 &&
                Date.parse(until) <= view.now + 31 * 86400000
              ) && <p className="text-sm text-warning-text">截止时间须在未来 1 分钟至 31 天内。</p>}
            {!p && (
              <Field
                label="本次最多调用模型"
                hint="每次自主复盘最多调用一次主管模型。无需模型时只在本机检查。"
              >
                <select
                  className={inputClass}
                  value={limit}
                  onChange={(e) => setLimit(Number(e.target.value))}
                >
                  {Array.from({ length: 8 }, (_, i) => i + 1).map((n) => (
                    <option value={n} key={n}>
                      {n} 次
                    </option>
                  ))}
                </select>
              </Field>
            )}
          </>
        )}
        {stale && <p className="text-warning-text">计划已经更新，请关闭后重新打开。</p>}
      </div>
    </Modal>
  );
}

export function FuturePlans({
  view,
  busy,
  save,
  selected,
  focus,
}: { selected: number; focus: string | undefined } & CalendarProps) {
  const [edit, setEdit] = useState<Edit>();
  const [extension, setExtension] = useState<Plan>();
  const [picked, setPicked] = useState<string | undefined>(focus);
  const model = useApp((s) => s.status?.herder.ref);
  const future = view.calendar?.future;
  if (!future) return null;
  const rows = [...future.plans].sort((a, b) => Number(open(b)) - Number(open(a)));
  const p = rows.find((r) => r.id === picked) ?? rows[0];
  const send = (change: Change) => save({ op: "future", change });
  const add = (
    <div className="flex flex-wrap items-center gap-2">
      {future.timing && <ReviewTiming busy={busy} data={future.timing} save={save} />}
      <Button variant="primary" size="sm" disabled={busy} onClick={() => setEdit({ kind: "new" })}>
        <Plus size={14} />
        委托目标
      </Button>
    </div>
  );
  return (
    <Section
      title="自主计划"
      hint={`今日已用 ${future.spent} / ${future.limit} 次 · ${model ?? "请先选择主管模型"}`}
      actions={add}
    >
      {!p ? (
        <Group>
          <div className="flex items-start gap-4 px-5 py-6">
            <span className="rounded-xl bg-accent-soft p-3 text-accent-text">
              <CalendarClock size={22} />
            </span>
            <div className="flex flex-col gap-2">
              <p className="font-semibold text-ink">给 Noi 一个目标和截止时间</p>
              <p className="max-w-xl text-ink-2 leading-6">
                Noi
                会起草内容、安排下次复盘。关联团队任务后，交付或受阻都能触发重新判断。需要你决定时，它会在对话里提问。
              </p>
              <p className="text-ink-muted text-sm">
                只做文字工作和进度检查。你可以随时改期、暂停或停止。
              </p>
            </div>
          </div>
        </Group>
      ) : (
        <div className="grid items-start gap-3 lg:grid-cols-[minmax(190px,0.4fr)_minmax(0,1fr)]">
          <Group>
            {rows.map((row) => (
              <button
                key={row.id}
                type="button"
                aria-pressed={p.id === row.id}
                onClick={() => setPicked(row.id)}
                className={`flex w-full flex-col gap-1 px-4 py-3 text-left ${row.id === p.id ? "bg-accent-soft" : "hover:bg-hover"}`}
              >
                <span className="line-clamp-2 font-medium [overflow-wrap:anywhere]">
                  {row.goal}
                </span>
                {row.advice && (
                  <span className="text-xs text-warning-text">
                    {row.advice.issue === "noSlot" ? "暂无空档" : "请核对时间"}
                  </span>
                )}
                <span className="text-ink-muted text-sm">
                  {planStatus(row)} {row.nextAt ? `· ${when(row.nextAt)}` : ""}
                </span>
              </button>
            ))}
          </Group>
          <div className="flex min-w-0 flex-col gap-3">
            <Group>
              <div className="flex flex-col gap-3 p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge
                    tone={
                      p.paused
                        ? "gray"
                        : p.phase === "asking"
                          ? "amber"
                          : open(p)
                            ? "blue"
                            : "green"
                    }
                  >
                    {planStatus(p)}
                  </Badge>
                  <span className="text-ink-muted text-sm">
                    截止 {when(p.until)} · 已用 {p.used}/{p.limit} 次
                  </span>
                </div>
                <p className="font-semibold text-ink [overflow-wrap:anywhere]">{p.goal}</p>
                {p.team && (
                  <button
                    type="button"
                    title={p.team}
                    className="flex w-fit max-w-full items-center gap-1.5 text-accent-text text-sm hover:underline"
                    onClick={() => {
                      if (p.team)
                        useApp.setState({
                          page: "teams",
                          openTeam: { id: p.team, ...(p.step ? { key: p.step } : {}) },
                        });
                    }}
                  >
                    <ExternalLink size={13} />
                    {p.trigger
                      ? p.step
                        ? `步骤 ${p.step} 交付后跟进`
                        : "整个团队交付后跟进"
                      : "查看关联团队"}{" "}
                    <span className="min-w-0 truncate">· {p.teamTitle || p.team.slice(0, 8)}</span>
                  </button>
                )}
                {p.outdated && (
                  <p className="text-sm text-warning-text">
                    {open(p)
                      ? "交付已修改，旧问题和草稿已失效。"
                      : "关联交付已更新。这里保留的是当时的结果。"}
                  </p>
                )}
                {open(p) && (
                  <div className="rounded-lg bg-inset p-3">
                    <div className="mb-1 flex items-center gap-1.5 font-medium text-ink-2 text-sm">
                      <Clock3 size={14} />
                      {p.question
                        ? "等你补充"
                        : p.nextAt
                          ? `${p.pinned ? "你指定的时间" : "下次复盘"} · ${when(p.nextAt)}`
                          : "下一步"}
                    </div>
                    <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">
                      {p.question || p.next}
                    </p>
                    <p className="mt-2 text-ink-muted text-sm">{p.history.at(-1)?.reason}</p>
                  </div>
                )}
                {p.advice && (
                  <ReviewWarning
                    advice={p.advice}
                    disabled={busy}
                    choose={(alternative) =>
                      void send({ op: "repair", id: p.id, version: p.version, alternative })
                    }
                  />
                )}
                {p.draft && (
                  <div>
                    <span className="text-ink-muted text-sm">
                      {p.phase === "finished" ? "交付结果" : "当前草稿"}
                    </span>
                    <p className="mt-1 whitespace-pre-wrap leading-6 [overflow-wrap:anywhere]">
                      {p.draft}
                    </p>
                  </div>
                )}
                {open(p) && (
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      variant="primary"
                      disabled={busy}
                      onClick={() => setEdit({ kind: "revise", plan: p })}
                    >
                      {p.question ? "补充信息" : "调整计划"}
                    </Button>
                    {p.phase === "active" &&
                      !p.outdated &&
                      p.until > view.now &&
                      p.used < p.limit &&
                      !p.lease &&
                      p.until + 60000 <= view.now + 31 * 86400000 && (
                        <Button size="sm" disabled={busy} onClick={() => setExtension(p)}>
                          延长截止时间
                        </Button>
                      )}
                    {!p.paused && !p.question && (!p.trigger || p.teamStatus === "delivered") && (
                      <Button
                        size="sm"
                        disabled={
                          busy ||
                          (p.lease ?? 0) > view.now ||
                          view.paused ||
                          view.muted ||
                          future.spent >= future.limit ||
                          p.until <= view.now ||
                          p.used >= p.limit ||
                          p.outdated
                        }
                        title={
                          view.paused
                            ? "行为树已暂停"
                            : view.muted
                              ? "免打扰时段内无法复盘"
                              : future.spent >= future.limit
                                ? "今天的复盘次数已用完"
                                : undefined
                        }
                        onClick={() => void send({ op: "now", id: p.id, version: p.version })}
                      >
                        <Bot size={13} />
                        立即复盘
                      </Button>
                    )}
                    <Button
                      size="sm"
                      disabled={busy}
                      onClick={() =>
                        void send({
                          op: p.paused ? "resume" : "pause",
                          id: p.id,
                          version: p.version,
                        })
                      }
                    >
                      {p.paused ? <Play size={12} /> : <Pause size={12} />}
                      {p.paused ? "恢复" : "暂停"}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busy}
                      onClick={() => setEdit({ kind: "stop", plan: p })}
                    >
                      <Square size={12} />
                      停止
                    </Button>
                  </div>
                )}
              </div>
            </Group>
            <Group>
              <div className="px-4 py-3 font-medium">计划如何变化</div>
              {[...p.history].reverse().map((item) => (
                <div key={item.version} className="flex items-start gap-3 px-4 py-3">
                  <div className="min-w-24 text-ink-muted text-sm tabular-nums">
                    {when(item.at)}
                    <div>{actor[item.actor]}</div>
                  </div>
                  <div className="min-w-0 [overflow-wrap:anywhere]">
                    {item.reason}
                    {item.nextAt && (
                      <p className="mt-1 text-ink-muted text-sm">
                        {when(item.nextAt)} · {item.next}
                      </p>
                    )}
                  </div>
                </div>
              ))}
              <details className="px-4 py-3 text-sm">
                <summary className="cursor-pointer text-ink-2">
                  当前判断 · {p.decision.reason}
                </summary>
                {p.decision.trace.map((t) => (
                  <div className="mt-2 flex items-center gap-1.5 text-ink-muted" key={t.name}>
                    {t.pass ? <Check size={13} /> : <ChevronRight size={13} />}
                    {t.name} · {t.pass ? "是" : "否"}
                  </div>
                ))}
              </details>
            </Group>
          </div>
        </div>
      )}
      {extension && (
        <ExtendDeadline
          plan={extension}
          view={view}
          busy={busy}
          close={() => {
            if (!busy) setExtension(undefined);
          }}
          extend={(until) =>
            send({ op: "extend", id: extension.id, version: extension.version, until })
          }
        />
      )}
      {edit && (
        <PlanEditor
          edit={edit}
          view={view}
          selected={selected}
          busy={busy}
          close={() => {
            if (!busy) setEdit(undefined);
          }}
          send={async (c) => {
            const ok = await send(c);
            if (ok && c.op === "create") setPicked(undefined);
            return ok;
          }}
        />
      )}
    </Section>
  );
}
