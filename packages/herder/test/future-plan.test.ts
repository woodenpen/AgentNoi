import { tmpdir } from "node:os";
import { expect, it, vi } from "vitest";
import { herderTools, type TurnContext } from "../src/tools.ts";
import { fakeHost } from "./helpers.ts";

it("gives only a fresh owner turn authority to delegate or correct plans", async () => {
  const { host } = fakeHost({ userHome: tmpdir(), profiles: [] });
  const turn: TurnContext = {
    kind: "owner",
    typedText: "Keep following up today",
    ownerText: "Keep following up today",
    images: [],
    asked: false,
    notified: false,
    pickedDirs: [],
  };
  const find = () => herderTools(host, () => turn).find((t) => t.name === "future_plan");
  expect(find()).toBeUndefined();
  host.futurePlan = vi.fn(() => "pending");
  const tool = find();
  if (!tool) throw Error("missing tool");
  const call = () => tool.execute("plan", { op: "list" } as never);
  await call();
  for (const kind of ["letters", "scheduled", "event", "intake", "answer"] as const) {
    turn.kind = kind;
    await expect(call()).rejects.toThrow("direct owner");
  }
  turn.kind = "owner";
  turn.resumed = true;
  await expect(call()).rejects.toThrow("direct owner");
  expect(host.futurePlan).toHaveBeenCalledOnce();
});
