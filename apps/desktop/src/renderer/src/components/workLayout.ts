import type { WorkBoardView } from "@agentherd/host/api";
import type { Tone } from "./ui";

export type Team = NonNullable<WorkBoardView["selected"]>;
export type Step = Team["steps"][number];
export const titles = {
  planned: "待启动",
  working: "执行中",
  ready: "可继续",
  asking: "等你处理",
  blocked: "需处理",
  done: "已交付",
} satisfies Record<Team["phase"], string>;
export function stepState(s: Step, active: boolean): { label: string; tone: Tone } {
  if (s.state === "done") return { label: "已交付", tone: "green" };
  if (s.reviewing) return { label: "待核对", tone: "amber" };
  if (s.question) return { label: "等你回答", tone: "amber" };
  if (s.state === "running")
    return active ? { label: "执行中", tone: "blue" } : { label: "已中断", tone: "amber" };
  if (s.state === "blocked") return { label: "需处理", tone: "red" };
  if (s.missing.length) return { label: "等上游", tone: "gray" };
  if (s.saved) return { label: "待续跑", tone: "blue" };
  return { label: "就绪", tone: "blue" };
}
export const kinds = { text: "文字", project: "项目文件", agent: "工具" };
export const cardWidth = 174,
  cardHeight = 86;
const dx = cardWidth + 54,
  dy = cardHeight + 18;
export function workLayout(steps: Step[]) {
  const count = Math.max(1, ...steps.map((s) => s.level));
  const levels = Array.from({ length: count }, (_, i) => steps.filter((s) => s.level === i + 1));
  const rows = Math.max(1, ...levels.map((level) => level.length));
  const width = count * dx - 54 + 48;
  const height = rows * dy + 48;
  const nodes = levels.flatMap((level, col) =>
    level.map((step, row) => ({
      step,
      x: 24 + dx * col,
      y: 38 + dy * ((rows - level.length) / 2 + row),
    })),
  );
  const edges = nodes.flatMap((end) => {
    const targets = new Set([...end.step.needs, ...end.step.extra, ...end.step.readKeys]);
    return nodes.flatMap((start) => {
      if (!targets.has(start.step.key)) return [];
      const direct = end.step.needs.includes(start.step.key);
      const read = end.step.readKeys.includes(start.step.key);
      const x = start.x + cardWidth,
        y = start.y + cardHeight / 2,
        u = end.x - 5,
        v = end.y + cardHeight / 2;
      const lane = 10 + ((start.step.level + end.step.level) % 4) * 5;
      // A long edge runs above all intervening cards.
      const d =
        end.step.level - start.step.level === 1
          ? `M${x} ${y} C${x + 27} ${y} ${u - 27} ${v} ${u} ${v}`
          : `M${x} ${y} h8 q9 0 9 -9 V${lane + 8} q0 -8 8 -8 H${u - 22} q8 0 8 8 V${v - 8} q0 8 8 8 H${u}`;
      return [{ from: start.step.key, to: end.step.key, d, direct, read }];
    });
  });
  return { nodes, edges, width, height };
}
export const eventTitle = {
  start: "开始执行",
  done: "交付完成",
  missing: "需要你补充",
  blocked: "遇到阻塞",
  answer: "已补充信息",
  revise: "修改了要求",
  record: "已核实补录",
  review: "提交草稿，等待你核对",
  accept: "你确认了草稿",
  correct: "你更正了交付",
  policy: "修改了交付前核对设置",
  interrupt: "执行中断",
  limit: "已保存进度，等待下一轮",
} satisfies Record<Team["events"][number]["kind"], string>;
export const shortTime = (at: number) =>
  new Date(at).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
