import { type ChildProcessByStdio, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { delimiter, isAbsolute, join } from "node:path";
import type { Readable, Writable } from "node:stream";
import { codexAppClis } from "./profiles.ts";

type ReadMethod = "thread/list" | "thread/turns/list";
export interface CodexReader {
  read(method: ReadMethod, params: Record<string, unknown>): Promise<unknown>;
  close(): void;
}
type Peer = ChildProcessByStdio<Writable, Readable, null>;
type Pending = {
  resolve: (result: unknown) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
};
const limit = 12 * 1024 * 1024;
const missing = () =>
  new Error("无法读取本机 Codex。请检查 Codex 已安装并已登录，或用 CODEX_PATH 指定可执行文件。");

function binary(env: NodeJS.ProcessEnv) {
  if (env.CODEX_PATH && isAbsolute(env.CODEX_PATH)) return env.CODEX_PATH;
  const exe = process.platform === "win32" ? "codex.exe" : "codex";
  const dirs = (env.PATH ?? env.Path ?? "").split(delimiter).filter(isAbsolute);
  const found = [...codexAppClis(), ...dirs.map((d) => join(d, exe))].find(existsSync);
  if (!found) throw missing();
  return found;
}

/** Dedicated stdio connection. No thread resume, turn start or approval handlers. */
export class CodexRpc implements CodexReader {
  private readonly env: NodeJS.ProcessEnv;
  private peer: Peer | undefined;
  private ready: Promise<void> | undefined;
  private idle: NodeJS.Timeout | undefined;
  private seq = 0;
  private readonly pending = new Map<number, Pending>();

  constructor(env: NodeJS.ProcessEnv) {
    this.env = env;
  }
  close() {
    const child = this.peer;
    this.peer = undefined;
    this.ready = undefined;
    clearTimeout(this.idle);
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.reject(missing());
    }
    this.pending.clear();
    child?.stdin.end();
    child?.kill();
  }
  async read(method: ReadMethod, params: Record<string, unknown>): Promise<unknown> {
    if (method !== "thread/list" && method !== "thread/turns/list") throw missing();
    clearTimeout(this.idle);
    try {
      this.ready ??= this.connect();
      await this.ready;
      return await this.send(method, params);
    } catch {
      if (!this.peer) this.ready = undefined;
      throw missing();
    } finally {
      if (this.peer && !this.pending.size) {
        clearTimeout(this.idle);
        this.idle = setTimeout(() => this.close(), 35000);
        this.idle.unref();
      }
    }
  }

  private async connect() {
    const child = spawn(binary(this.env), ["app-server", "--stdio"], {
      env: this.env,
      windowsHide: true,
      stdio: ["pipe", "pipe", "ignore"],
    });
    this.peer = child;
    const closed = () => {
      if (this.peer === child) this.close();
    };
    child.once("error", closed);
    child.once("exit", closed);
    child.stdin.on("error", closed);
    child.stdout.on("error", closed);
    let parts: Buffer[] = [];
    let size = 0;
    child.stdout.on("data", (chunk: Buffer) => {
      if (this.peer !== child) return;
      let start = 0;
      while (start < chunk.length) {
        const end = chunk.indexOf(10, start);
        const part = chunk.subarray(start, end < 0 ? chunk.length : end);
        size += part.length;
        if (size > limit) {
          closed();
          return;
        }
        parts.push(part);
        if (end < 0) return;
        this.receive(Buffer.concat(parts, size).toString("utf8"));
        start = end + 1;
        size = 0;
        parts = [];
      }
    });
    try {
      await this.send("initialize", {
        clientInfo: { name: "agentnoi", title: "AgentNoi", version: "1.0" },
      });
      if (this.peer !== child) throw missing();
      child.stdin.write('{"method":"initialized"}\n');
    } catch {
      closed();
      throw missing();
    }
  }
  private send(
    method: ReadMethod | "initialize",
    params: Record<string, unknown>,
  ): Promise<unknown> {
    const peer = this.peer;
    if (!peer) throw missing();
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.peer === peer) this.close();
      }, 12000);
      timer.unref();
      this.pending.set(id, { resolve, reject, timer });
      peer.stdin.write(`${JSON.stringify({ id, method, params })}\n`);
    });
  }
  private receive(line: string) {
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    if (
      !message ||
      typeof message !== "object" ||
      "method" in message ||
      !("id" in message) ||
      typeof message.id !== "number"
    )
      return;
    const p = this.pending.get(message.id);
    if (!p) return;
    this.pending.delete(message.id);
    clearTimeout(p.timer);
    if ("error" in message || !("result" in message)) p.reject(missing());
    else p.resolve(message.result);
  }
}
