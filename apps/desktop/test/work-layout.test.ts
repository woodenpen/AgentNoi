import { describe, expect, it } from "vitest";
import {
  cardHeight,
  cardWidth,
  type Step,
  stepState,
  workLayout,
} from "../src/renderer/src/components/workLayout";

function step(key: string, level: number, needs: string[] = []): Step {
  return {
    key,
    level,
    needs,
    task: key,
    deliverable: key,
    extra: [],
    readKeys: [],
    state: "pending",
    mode: "text",
    attempts: 0,
    question: false,
    rank: 1,
    missing: [],
    terminal: true,
    worker: "text",
  };
}
describe("Team graph", () => {
  it("lays out up to twelve steps and routes long links clear of intervening cards", () => {
    const input = Array.from({ length: 12 }, (_, i) =>
      step(String(i), 1 + Math.floor(i / 3), i >= 3 ? [String(i - 3)] : []),
    );
    const leaf = input.at(-1);
    if (!leaf) throw Error("no leaf");
    leaf.extra = ["0", "1"];
    leaf.readKeys = ["0", "8"];
    const graph = workLayout(input);
    expect(graph.nodes).toHaveLength(12);
    for (const n of graph.nodes) {
      expect(n.x).toBeGreaterThanOrEqual(0);
      expect(n.y).toBeGreaterThanOrEqual(0);
      expect(n.x + cardWidth).toBeLessThanOrEqual(graph.width);
      expect(n.y + cardHeight).toBeLessThanOrEqual(graph.height);
      for (const other of graph.nodes) {
        if (n === other) continue;
        expect(Math.abs(n.x - other.x) >= cardWidth || Math.abs(n.y - other.y) >= cardHeight).toBe(
          true,
        );
      }
    }
    const incoming = graph.edges.filter((e) => e.to === "11");
    expect(incoming.map(({ from, read, direct }) => ({ from, read, direct }))).toEqual([
      { from: "0", direct: false, read: true },
      { from: "1", direct: false, read: false },
      { from: "8", direct: true, read: true },
    ]);
    for (const e of graph.edges) expect(e.d).not.toMatch(/NaN|undefined|Infinity/);
    expect(incoming[0]?.d).toMatch(/H/);
    expect(incoming[2]?.d).toMatch(/C/);
  });
  it("separates a missing answer from a crash, a wait and an active attempt", () => {
    const s = step("draft", 1);
    expect(stepState(s, false).label).toBe("就绪");
    expect(stepState({ ...s, missing: ["notice"] }, false).label).toBe("等上游");
    expect(stepState({ ...s, state: "blocked", question: true }, true).label).toBe("等你回答");
    expect(stepState({ ...s, state: "running" }, false).label).toBe("已中断");
    expect(stepState({ ...s, state: "running" }, true).label).toBe("执行中");
    expect(stepState({ ...s, state: "done" }, false).label).toBe("已交付");
  });
});
