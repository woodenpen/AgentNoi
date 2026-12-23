import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "@agentherd/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CodexHistory } from "../src/codex-history.ts";
import type { CodexReader } from "../src/codex-rpc.ts";
import { CodexSessions } from "../src/codex-sessions.ts";

const id = "00000000-0000-7000-8000-000000000001";
const second = "00000000-0000-7000-8000-000000000002";
const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const close of cleanups.splice(0).reverse()) close();
  vi.useRealTimers();
});

class Reader implements CodexReader {
  visible = true;
  status = "inProgress";
  message = "The list now exports CSV.";
  file = "";
  full = true;
  reads: { method: string; id?: string }[] = [];
  async read(method: string, args: Record<string, unknown>) {
    if (method === "thread/list") {
      expect(args).toMatchObject({
        currentAccountOnly: true,
        archived: false,
        useStateDbOnly: true,
      });
      this.reads.push({ method });
      return {
        data: this.visible
          ? [
              { id, name: "Export", path: this.file, cwd: "/demo/project", updatedAt: 123 },
              { id: second, name: "Another project" },
            ]
          : [],
      };
    }
    expect(method).toBe("thread/turns/list");
    const threadId = String(args.threadId);
    this.reads.push({ method, id: threadId });
    if (args.cursor === "older") {
      return {
        data: [
          {
            id: "initial",
            status: "completed",
            items: [
              { type: "userMessage", content: [{ type: "text", text: "Use two columns" }] },
              { type: "agentMessage", text: "Headers added." },
            ],
          },
        ],
      };
    }
    if (!this.full && args.itemsView === "full") throw Error("raw errors never reach the client");
    return {
      nextCursor: "older",
      data: [
        {
          id: "turn1",
          status: this.status,
          items: [
            {
              type: "userMessage",
              content: [
                { type: "text", text: "Export a list" },
                { type: "localImage", path: "hidden-image" },
              ],
            },
            {
              type: "userMessage",
              content: [
                {
                  type: "text",
                  text: "<environment_context>hidden-environment</environment_context>",
                },
              ],
            },
            { type: "reasoning", text: "hidden-thought" },
            {
              type: "commandExecution",
              command: "hidden-command",
              aggregatedOutput: "hidden-output",
            },
            { type: "functionCallOutput", output: "hidden-tool" },
            {
              type: "fileChange",
              status: "completed",
              changes: [{ path: "/hidden-folder/export.ts", diff: "hidden-diff" }],
            },
            { type: "agentMessage", phase: "commentary", text: "Checking the example" },
            {
              type: "agentMessage",
              phase: "final_answer",
              text: threadId === id ? this.message : "another context",
            },
          ],
        },
      ],
    };
  }
  close() {}
}

function setup() {
  const home = mkdtempSync(join(tmpdir(), "noi-link-"));
  const env = { DEMO_KEY: "sensitive-fixture" };
  const store = Store.open(":memory:");
  const reader = new Reader();
  const notice = vi.fn();
  const complete = vi.fn(
    async (_system: string, _request: string, _signal: AbortSignal) => "A short answer",
  );
  const create = () => {
    const service = new CodexSessions({
      home,
      env,
      store,
      reader,
      notice,
      model: () => ({ ref: "local/demo", complete }),
    });
    service.start();
    return service;
  };
  const svc = create();
  cleanups.push(() => {
    svc.stop();
    store.close();
    rmSync(home, { recursive: true, force: true });
  });
  const select = async () => {
    const result = await svc.action({ op: "select", id });
    if (!result.context) throw Error("no context");
    return result.context;
  };
  return { svc, create, select, home, store, reader, notice, complete };
}

describe("E2E-NOI-CODEX", () => {
  it("uses the requested history page for handoff while monitoring the latest turn", async () => {
    const { reader, svc, select, notice, store } = setup();
    const first = await select();
    const old = await svc.action({ op: "earlier", id, version: first.version });
    const page = old.context;
    if (!page) throw Error("no history");
    expect(page.historical).toBe(true);
    expect(page.handoff).toContain("Headers added.");
    expect(page.handoff).not.toContain("now exports");
    reader.status = "completed";
    await svc.tick();
    reader.message = "The same turn acquired a longer answer.";
    await svc.tick();
    expect(notice).toHaveBeenCalledTimes(1);
    const team = await svc.handoff({
      id,
      version: page.version,
      question: "List the original requirements",
    });
    expect(store.workTeams.get(team)?.context).toContain("Use two columns");
    expect((await svc.action({ op: "refresh" })).context?.handoff).toContain("longer answer");
  });
  it("drops the old selection and keeps follow-ups bounded", async () => {
    const { svc, select, complete } = setup();
    const first = await select();
    const link = await svc.action({ op: "select", id: second });
    if (!link.context) throw Error("no second session");
    await expect(svc.handoff({ id, version: first.version, question: "Check" })).rejects.toThrow();
    await svc.ask({
      id: second,
      version: link.context.version,
      model: "local/demo",
      question: "Any open items?",
      prior: ["ignored-oldest", "latest", "current"].map((q) => ({ question: q, reply: "ok" })),
    });
    const body = complete.mock.calls[0]?.[1];
    expect(body).toContain("another context");
    expect(body).not.toContain("ignored-oldest");
    expect(body).not.toContain("now exports");
  });
  it("only reads visible items of the designated thread and never queries the model when viewing", async () => {
    const { reader, svc, select, complete, store } = setup();
    reader.message = "CSV ready. sensitive-fixture\nPASSWORD=example";
    const page = await svc.list();
    expect(page.items.length).toBe(2);
    expect(reader.reads).toEqual([{ method: "thread/list" }]);
    const view = await select();
    expect(view.handoff).toContain("CSV ready.");
    expect(view.turns[0]?.files).toEqual(["export.ts"]);
    expect(JSON.stringify(view)).not.toMatch(
      /hidden-|another context|sensitive-fixture|PASSWORD=example/,
    );
    expect(reader.reads.every((r) => !r.id || r.id === id)).toBe(true);
    expect(complete).not.toHaveBeenCalled();
    expect(JSON.stringify(store.getState("noi.codex.link.v1"))).not.toContain("CSV");
    expect(store.herderTurns(10)).toEqual([]);
    await expect(svc.action({ op: "select", id: "../../outside" })).rejects.toThrow();
    await expect(
      svc.action({ op: "select", id: "00000000-0000-7000-8000-000000000099" }),
    ).rejects.toThrow();
  });

  it("sends only the reviewed excerpt on explicit request and rejects stale snapshots and model changes", async () => {
    const { reader, svc, select, complete } = setup();
    const context = await select();
    const request = {
      id,
      version: context.version,
      model: "local/demo",
      question: "What changed?",
    };
    await expect(svc.ask({ ...request, model: "another" })).rejects.toThrow();
    expect(complete).not.toHaveBeenCalled();
    expect(await svc.ask(request)).toBe("A short answer");
    const body = JSON.parse(complete.mock.calls[0]?.[1] ?? "{}");
    expect(body).toEqual({ question: request.question, transcript: context.handoff });
    reader.message = "New result";
    await expect(svc.ask(request)).rejects.toThrow();
    await expect(svc.handoff(request)).rejects.toThrow();
    expect(complete).toHaveBeenCalledTimes(1);
  });

  it("transfers an immutable, unstarted text plan only after an owner request", async () => {
    const { svc, store, reader, select, complete } = setup();
    const context = await select();
    const task = await svc.handoff({
      id,
      version: context.version,
      question: "Prepare the test cases",
    });
    reader.message = "changed source";
    await svc.tick();
    await svc.action({ op: "detach", id });
    const run = store.workTeams.get(task);
    expect(run?.context).toContain(context.handoff);
    expect(run?.context).not.toContain("changed source");
    expect(run?.steps).toMatchObject([{ mode: "text", state: "pending", attempts: 0 }]);
    expect(complete).not.toHaveBeenCalled();
    expect(await svc.action({ op: "get" })).toEqual({ watch: "off" });
  });

  it("rechecks membership, pauses on loss, and never sends titles or content in notices", async () => {
    const { reader, svc, select, notice, create } = setup();
    await select();
    reader.status = "completed";
    await Promise.all([svc.tick(), svc.tick()]);
    expect(notice).toHaveBeenCalledTimes(1);
    expect(notice).toHaveBeenCalledWith(expect.stringContaining("本轮已结束"), false);
    svc.stop();
    const restored = create();
    try {
      await restored.tick();
      expect(notice).toHaveBeenCalledTimes(1);
      await restored.action({ op: "watch", id, watch: "paired" });
      reader.status = "failed";
      await restored.tick();
      expect(notice).toHaveBeenLastCalledWith(expect.stringContaining("出错"), true);
      reader.visible = false;
      await restored.tick();
      await restored.tick();
      expect(notice).toHaveBeenCalledTimes(3);
      expect(JSON.stringify(notice.mock.calls)).not.toMatch(/CSV|Export|export\.ts/);
      expect((await restored.action({ op: "get" })).context).toBeUndefined();
    } finally {
      restored.stop();
    }
  });

  it("distinguishes the live turn from an interrupted older turn and ignores paths outside the session root", async () => {
    const { home, reader } = setup();
    const folder = join(home, ".codex", "sessions", "2026", "10", "10");
    mkdirSync(folder, { recursive: true });
    const name = `rollout-test-${id}.jsonl`;
    const line = (type: string, turn_id = "turn1") =>
      JSON.stringify({ type: "event_msg", payload: { type, turn_id } });
    reader.status = "interrupted";
    reader.file = join(home, name);
    writeFileSync(reader.file, line("task_started"));
    const history = new CodexHistory(reader, {}, home);
    expect((await history.read(id)).status).toBe("unknown");
    reader.file = join(folder, name);
    writeFileSync(
      reader.file,
      [line("task_started"), line("turn_aborted", "other"), '{"partial":'].join("\n"),
    );
    expect((await history.read(id)).status).toBe("working");
    writeFileSync(reader.file, line("turn_aborted"));
    expect((await history.read(id, true)).status).toBe("interrupted");
    reader.full = false;
    expect((await history.read(id, true)).limited).toBe(true);
  });

  it("checks on schedule and ignores a late read after detaching", async () => {
    vi.useFakeTimers();
    const { svc, reader, select, notice } = setup();
    await select();
    reader.status = "completed";
    await vi.advanceTimersByTimeAsync(12000);
    expect(notice).toHaveBeenCalledTimes(1);
    await svc.action({ op: "watch", id, watch: "off" });
    const count = reader.reads.length;
    await vi.advanceTimersByTimeAsync(24000);
    expect(reader.reads.length).toBe(count);
    const reading = svc.tick(true);
    await svc.action({ op: "detach", id });
    await reading;
    expect(await svc.action({ op: "get" })).toEqual({ watch: "off" });
    expect(notice).toHaveBeenCalledTimes(1);
  });
});
