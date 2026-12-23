import type { TreeView } from "@agentherd/host/api";
import { BellRing, CircleCheck, GitFork, Hourglass, Moon, MoveRight } from "lucide-react";
import { useState } from "react";
import { Badge, Button, Group, Segmented } from "./ui";

type Rule = TreeView["rules"][number];
const samples = [
  { value: "blocked", label: "任务受阻" },
  { value: "quiet", label: "夜间受阻" },
  { value: "delivered", label: "已经交付" },
  { value: "running", label: "正常执行" },
] as const;
const explanations = {
  blocked: "任务在截止前就遇到阻塞，立即提醒你处理。发送后这条催办规则就会移除。",
  quiet: "同样是任务受阻，免打扰优先。时段结束后重新检查，若任务已交付就不再催办。",
  delivered: "交付已经完成，取消这条催办规则。若希望收到验收提醒，请另建交付后提醒。",
  running: "任务仍在推进，也没到约定时间。继续检查，暂时不打扰你。",
};
const allPaths = [
  { effect: "retire", label: "任务已交付或已删除", result: "结束跟进", Icon: CircleCheck },
  { effect: "defer", label: "已暂停或处于免打扰", result: "稍后再判断", Icon: Moon },
  { effect: "notify", label: "达到触发条件", result: "发送提醒", Icon: BellRing },
  { effect: "wait", label: "触发条件尚未满足", result: "继续等待", Icon: Hourglass },
] as const;

export function ruleTitle(r: Rule) {
  return r.kind === "watch" ? r.goal || r.team : r.note;
}
export function typeLabel(r: Rule) {
  if (r.kind === "after") return "交付后提醒";
  if (r.kind === "watch") return "任务催办";
  if (!r.repeat) return "单次提醒";
  for (const [size, label] of [
    [86400000, "天"],
    [3600000, "小时"],
    [60000, "分钟"],
    [1000, "秒"],
  ] as const)
    if (r.repeat % size === 0) return `每 ${r.repeat / size} ${label}`;
  return "定期提醒";
}

export function TreeDiagram({
  view,
  rule,
  onToggle,
}: {
  view: TreeView;
  rule: Rule | undefined;
  onToggle: () => void;
}) {
  const [scene, setScene] = useState<keyof TreeView["examples"]>("blocked");
  const selected = rule ?? view.examples[scene];
  const paths = rule?.kind === "remind" ? allPaths.slice(1) : allPaths;
  const height = paths.length * 47 - 10;
  const origin = height / 2;
  const span = { gridRow: `span ${paths.length}` };
  function link(index: number) {
    const y = 18.5 + index * 47;
    const bend = Math.sign(y - origin) * 10;
    if (!bend) return `M0 ${origin} H100`;
    return `M0 ${origin} H26 Q42 ${origin} 42 ${origin + bend} V${y - bend} Q42 ${y} 58 ${y} H100`;
  }
  const selectedPath = paths.findIndex((p) => p.effect === selected.effect);
  const trigger =
    rule?.kind === "after"
      ? "任务已交付"
      : rule?.kind === "remind"
        ? "达到提醒时间"
        : "任务受阻或超时";
  return (
    <Group>
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Badge tone={rule ? "green" : "blue"}>{rule ? "实时" : "模拟"}</Badge>
          <span className="truncate font-medium">{rule ? ruleTitle(rule) : "任务催办"}</span>
        </div>
        {view.rules.length > 0 && (
          <Button size="sm" variant="ghost" onClick={onToggle}>
            {rule ? "模拟场景" : "返回我的规则"}
          </Button>
        )}
        {!rule && (
          <Segmented label="模拟场景" value={scene} options={samples} onChange={setScene} />
        )}
      </div>
      <div
        className="relative grid grid-cols-[minmax(92px,1fr)_minmax(32px,0.52fr)_minmax(138px,1.52fr)_minmax(24px,0.44fr)_minmax(100px,1fr)] items-center gap-y-2.5 bg-inset px-5 py-5"
        style={{
          backgroundImage: "radial-gradient(var(--ah-border) 0.75px, transparent 0.75px)",
          backgroundSize: "13px 13px",
        }}
      >
        <div
          style={span}
          className="flex min-w-0 flex-col items-center gap-1.5 rounded-lg border border-line-strong bg-surface-raised px-1.5 py-3 shadow-sm"
        >
          <GitFork size={17} className="rotate-90 text-accent-text" />
          <span className="max-w-full truncate font-medium text-ink">
            {rule ? typeLabel(rule) : "任务催办"}
          </span>
          <span className="text-ink-muted text-xs">按顺序判断</span>
        </div>
        <svg
          style={span}
          className="h-full w-full overflow-visible"
          viewBox={`0 0 100 ${height}`}
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {paths.map((p, i) => (
            <path
              key={p.effect}
              d={link(i)}
              fill="none"
              stroke="var(--ah-border-strong)"
              strokeWidth="1.2"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          <path
            d={link(selectedPath)}
            fill="none"
            stroke="var(--ah-accent)"
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        {paths.map(({ effect, label, result, Icon }, i) => {
          const active = selected.effect === effect;
          return (
            <div key={effect} className="contents">
              <div
                className={`flex h-[37px] min-w-0 items-center justify-center gap-2 rounded-md border px-2 text-sm ${active ? "border-accent bg-accent-soft font-medium text-accent-text" : "border-line bg-surface text-ink-2"}`}
              >
                <span className="font-mono text-xs opacity-65">0{i + 1}</span>
                <span className="truncate">
                  {effect === "notify"
                    ? trigger
                    : effect === "retire" && rule?.kind === "after"
                      ? "任务已删除"
                      : label}
                </span>
              </div>
              <MoveRight
                className={`w-full ${active ? "text-accent" : "text-ink-dim"}`}
                size={16}
                strokeWidth={active ? 2 : 1.4}
              />
              <div
                aria-current={active ? "step" : undefined}
                className={`flex h-[37px] items-center justify-center gap-1.5 rounded-md border text-sm ${active ? "border-accent bg-accent font-medium text-white shadow-sm" : "border-line bg-surface text-ink-muted"}`}
              >
                <Icon size={14} />
                {result}
              </div>
            </div>
          );
        })}
      </div>
      <div className="flex gap-2 px-4 py-3 text-sm">
        <span className="shrink-0 font-medium text-accent-text">{selected.reason}</span>
        <span className="text-ink-2">
          {!rule
            ? explanations[scene]
            : {
                notify: "条件已满足，助手将在检查时发送提醒。",
                retire: "下次检查时自动移除这条规则，不发送提醒。",
                defer: "恢复后会先检查任务的最新状态，再决定是否提醒。",
                wait: "助手正在等待条件满足，当前不会发送消息。",
              }[selected.effect]}
        </span>
      </div>
    </Group>
  );
}
