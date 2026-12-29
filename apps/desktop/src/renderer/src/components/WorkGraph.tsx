import {
  ArrowRight,
  CircleCheck,
  CircleHelp,
  Hourglass,
  Loader2,
  TriangleAlert,
} from "lucide-react";
import { useEffect, useId, useRef } from "react";
import { Badge } from "./ui";
import { cardHeight, cardWidth, stepState, type Team, workLayout } from "./workLayout";

export function WorkGraph({ team, pick }: { team: Team; pick: (key: string) => void }) {
  const { nodes, edges, width, height } = workLayout(team.steps);
  const current = team.detail.key;
  const viewport = useRef<HTMLDivElement>(null);
  const id = useId().replace(/[^a-z0-9]/gi, "");
  const selected = nodes.find((n) => n.step.key === current);
  const x = selected?.x ?? 0,
    y = selected?.y ?? 0;
  const highlighted = edges.filter((e) => e.from === current || e.to === current);
  useEffect(() => {
    const area = viewport.current;
    if (!area) return;
    if (area.scrollLeft > x - 16 || area.scrollLeft + area.clientWidth < x + cardWidth + 16)
      area.scrollLeft = x - area.clientWidth / 2 + cardWidth / 2;
    if (area.scrollTop > y - 20 || area.scrollTop + area.clientHeight < y + cardHeight + 20)
      area.scrollTop = y - area.clientHeight / 2 + cardHeight / 2;
  }, [x, y]);
  return (
    <section
      aria-label="子代理分工图"
      className="overflow-hidden rounded-card border border-line bg-surface"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-line border-b px-4 py-2.5">
        <h2 className="flex items-center gap-1.5 font-medium text-ink">
          分工与依赖 <ArrowRight size={13} className="text-ink-muted" />
        </h2>
        <div className="flex items-center gap-4 text-ink-muted text-sm">
          <span className="flex items-center gap-1.5">
            <i className="w-5 border-ink-muted border-t" />
            必需交付
          </span>
          <span className="flex items-center gap-1.5">
            <i className="w-5 border-ink-muted border-t border-dashed" />
            按需来源
          </span>
          <span className="flex items-center gap-1.5">
            <i className="h-1.5 w-1.5 rounded-full bg-success-text" />
            已查阅原文
          </span>
        </div>
      </div>
      <div
        className="max-h-[310px] overflow-auto bg-inset min-[1230px]:max-h-[min(530px,54vh)]"
        ref={viewport}
        style={{
          backgroundImage:
            "radial-gradient(circle, var(--ah-border-strong) .7px, transparent .8px)",
          backgroundSize: "16px 16px",
        }}
      >
        <div className="relative mx-auto" style={{ width, height }}>
          <svg
            aria-hidden="true"
            width={width}
            height={height}
            className="pointer-events-none absolute inset-0"
          >
            <defs>
              {(["muted", "focus", "read"] as const).map((kind) => (
                <marker
                  key={kind}
                  id={`${id}-${kind}`}
                  viewBox="0 0 8 8"
                  refX={6}
                  refY={4}
                  markerWidth={5}
                  markerHeight={5}
                  orient="auto"
                >
                  <path
                    d="M0 0 L8 4 L0 8 Z"
                    fill={
                      kind === "muted"
                        ? "var(--ah-text-muted)"
                        : kind === "read"
                          ? "var(--color-success-text)"
                          : "var(--ah-accent)"
                    }
                  />
                </marker>
              ))}
            </defs>
            {edges.map((e) => {
              const focus = e.to === current || e.from === current;
              const color = e.read ? "read" : focus ? "focus" : "muted";
              return (
                <path
                  key={`${e.from}-${e.to}`}
                  d={e.d}
                  fill="none"
                  markerEnd={`url(#${id}-${color})`}
                  opacity={focus ? 1 : 0.55}
                  strokeDasharray={e.direct ? undefined : "5 4"}
                  strokeWidth={focus ? 1.95 : 1.5}
                  className={
                    e.read ? "stroke-success-text" : focus ? "stroke-accent" : "stroke-ink-muted"
                  }
                />
              );
            })}
          </svg>
          {nodes.map(({ step, x, y }) => {
            const active = current === step.key;
            const linked = highlighted.some((e) => e.to === step.key || e.from === step.key);
            const state = stepState(step, team.active);
            const Icon = step.question
              ? CircleHelp
              : step.state === "done"
                ? CircleCheck
                : step.state === "running" && team.active
                  ? Loader2
                  : state.tone === "red"
                    ? TriangleAlert
                    : Hourglass;
            return (
              <button
                type="button"
                aria-pressed={active}
                key={step.key}
                title={step.task}
                onClick={() => pick(step.key)}
                style={{ left: x, top: y, width: cardWidth, height: cardHeight }}
                className={`absolute flex flex-col gap-1.5 rounded-xl border px-3 py-2.5 text-left shadow-sm ${active ? "border-accent bg-surface-raised ring-2 ring-accent/20" : linked ? "border-line-strong bg-surface hover:bg-surface-raised" : "border-line bg-surface hover:border-line-strong"}`}
              >
                <span className="flex w-full items-center justify-between gap-2">
                  <span className="truncate font-mono text-ink-muted text-xs">{step.key}</span>
                  <Badge tone={state.tone}>
                    <span className="flex items-center gap-1">
                      <Icon size={11} className={Icon === Loader2 ? "animate-spin" : ""} />
                      {state.label}
                    </span>
                  </Badge>
                </span>
                <span className="line-clamp-2 font-medium text-ink text-md leading-[18px] [overflow-wrap:anywhere]">
                  {step.task}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
