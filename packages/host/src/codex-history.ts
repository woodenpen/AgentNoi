import { createHash } from "node:crypto";
import { open, realpath, stat } from "node:fs/promises";
import { basename, isAbsolute, join, relative, sep } from "node:path";
import { redact } from "@agentherd/rules";
import type {
  CodexContext,
  CodexPage,
  CodexThread,
  SessionStatus,
  SessionTurn,
} from "./codex-api.ts";
import type { CodexReader } from "./codex-rpc.ts";

type Row = Record<string, unknown>;
const record = (x: unknown): x is Row => !!x && typeof x === "object" && !Array.isArray(x);
const rows = (x: unknown): Row[] => (Array.isArray(x) ? x.filter(record) : []);
const str = (x: unknown) => (typeof x === "string" ? x : "");
const valid = /^(?:[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}|thr_[a-z0-9_-]{4,100})$/i;
const short = (v: string, n: number) => (v.length <= n ? v : `${v.slice(0, n - 1)}…`);
const leaf = (s: string) => basename(s.replaceAll("\\", "/"));
export const statusLabel: Record<SessionStatus, string> = {
  working: "有新进展",
  completed: "本轮已结束",
  interrupted: "本轮已中断",
  failed: "本轮出错",
  unknown: "状态待确认",
};

export function cleanText(raw: string, env: NodeJS.ProcessEnv) {
  const secrets = Object.fromEntries(
    Object.entries(env).filter(
      (e): e is [string, string] => !!e[1] && /key|token|secret|password/i.test(e[0]),
    ),
  );
  return redact(raw, secrets)
    .replace(/-----BEGIN [A-Za-z0-9 ]*PRIVATE KEY-----[\s\S]*/gi, "«redacted»")
    .replace(
      /\b(authorization|api[_-]?key|password|access[_-]?token|secret|cookie)\s*[:=]\s*[^\n]+/gi,
      "$1=«redacted»",
    )
    .replace(/([?&](?:key|code|token|signature|sig)=)[^&\s]+/gi, "$1«redacted»")
    .replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, (c) => ("\t\r\n".includes(c) ? c : ""))
    .trim();
}

function outline(thread: Row, env: NodeJS.ProcessEnv): CodexThread {
  const id = str(thread.id);
  const title = cleanText(str(thread.name) || str(thread.preview), env).replace(/\s+/g, " ");
  return {
    id,
    title: short(title, 95) || id,
    project: short(cleanText(leaf(str(thread.cwd)), env), 65),
    updated: typeof thread.updatedAt === "number" ? thread.updatedAt * 1000 : 0,
  };
}

// A separate app-server can call a still-running desktop turn interrupted.
// Only trust matching lifecycle events under the local session directory.
async function logFile(root: string, path: string, id: string) {
  if (!isAbsolute(path) || !path.endsWith(`-${id}.jsonl`)) return;
  try {
    const file = await realpath(path);
    const base = await realpath(join(root, "sessions"));
    const rel = relative(base, file);
    if (
      isAbsolute(rel) ||
      rel.startsWith("..") ||
      rel.split(sep).length !== 4 ||
      !basename(file).endsWith(`-${id}.jsonl`)
    )
      return;
    const info = await stat(file);
    if (info.isFile()) return { file, stamp: `${info.mtimeMs}-${info.size}` };
  } catch {
    /* Compressed and database-only history still works through app-server. */
  }
}

async function lifecycle(file: string, turn: string): Promise<SessionStatus | undefined> {
  if (!turn) return;
  const fd = await open(file, "r");
  try {
    const { size } = await fd.stat();
    const length = Math.min(size, 1024 * 1024);
    const buf = Buffer.alloc(length);
    const { bytesRead } = await fd.read(buf, 0, length, size - length);
    const lines = buf.toString("utf8", 0, bytesRead).split("\n");
    for (const line of lines.reverse()) {
      if (!line.includes('"event_msg"') || !line.includes(turn)) continue;
      try {
        const row = JSON.parse(line) as unknown;
        if (
          !record(row) ||
          row.type !== "event_msg" ||
          !record(row.payload) ||
          row.payload.turn_id !== turn
        )
          continue;
        switch (row.payload.type) {
          case "turn_aborted":
            return "interrupted";
          case "task_started":
          case "turn_started":
            return "working";
          case "task_complete":
          case "turn_complete":
            return "completed";
        }
      } catch {
        /* The last append may be incomplete. */
      }
    }
  } finally {
    await fd.close();
  }
}

function visible(turn: Row, env: NodeJS.ProcessEnv): SessionTurn {
  const requests: string[] = [],
    replies: string[] = [],
    progress: string[] = [],
    files = new Set<string>();
  for (const item of rows(turn.items)) {
    if (item.type === "userMessage") {
      for (const block of rows(item.content)) {
        if (block.type !== "text") continue;
        const text = cleanText(str(block.text), env);
        if (
          !text ||
          /^(?:<environment_context>|<permissions instructions>|# AGENTS\.md instructions|<skills_instructions>)/i.test(
            text,
          )
        )
          continue;
        requests.push(text);
      }
    } else if (item.type === "agentMessage") {
      const text = cleanText(str(item.text), env);
      if (!text) continue;
      if (item.phase === "commentary") progress.push(short(text, 460));
      else if (!item.phase || item.phase === "final_answer") replies.push(text);
    } else if (item.type === "fileChange" && item.status === "completed") {
      for (const change of rows(item.changes)) {
        const name = short(cleanText(leaf(str(change.path)), env), 100);
        if (name && files.size < 12) files.add(name);
      }
    }
  }
  return {
    id: str(turn.id),
    request: short(requests.join("\n"), 1800),
    reply: short(replies.join("\n"), 3200),
    progress: progress.slice(-3),
    files: [...files],
  };
}

export function packet(turns: SessionTurn[], status: SessionStatus) {
  const lines = [`Codex · ${statusLabel[status]}`];
  for (const [i, t] of turns.entries()) {
    const budget = i === 0 ? 2500 : 430;
    if (t.request) lines.push(`[${i + 1}] 用户要求\n${short(t.request, i === 0 ? 1150 : 290)}`);
    if (i === 0 && t.progress.length) lines.push(`进展\n${short(t.progress.join("\n"), 690)}`);
    if (t.reply) lines.push(`[${i + 1}] Codex 回复\n${short(t.reply, budget)}`);
    if (i === 0 && t.files.length) lines.push(`改动文件\n${short(t.files.join("、"), 340)}`);
  }
  return short(lines.join("\n\n"), 7200);
}

export class CodexHistory {
  private readonly reader: CodexReader;
  private readonly env: NodeJS.ProcessEnv;
  private readonly root: string;
  private cache: { stamp: string; view: CodexContext } | undefined;
  constructor(reader: CodexReader, env: NodeJS.ProcessEnv, home: string) {
    this.reader = reader;
    this.env = env;
    this.root = env.CODEX_HOME || join(home, ".codex");
  }
  close() {
    this.cache = undefined;
    this.reader.close();
  }
  private async threads(params: Row) {
    const data = await this.reader.read("thread/list", {
      useStateDbOnly: true,
      currentAccountOnly: true,
      archived: false,
      sortDirection: "desc",
      sortKey: "updated_at",
      ...params,
    });
    if (!record(data) || !Array.isArray(data.data)) throw new Error("Codex 会话列表不可用。");
    return data;
  }
  async list(query = "", cursor?: string): Promise<CodexPage> {
    const q = query.trim();
    if (q.length > 180 || (cursor && cursor.length > 2048)) throw new Error("请缩短搜索词。");
    const exact = valid.test(q);
    const data = await this.threads({
      limit: 30,
      ...(cursor ? { cursor } : {}),
      ...(exact ? { includedThreadIds: [q] } : q ? { searchTerm: q } : {}),
    });
    return {
      items: rows(data.data)
        .filter((t) => valid.test(str(t.id)) && (!exact || t.id === q))
        .slice(0, 30)
        .map((t) => outline(t, this.env)),
      ...(str(data.nextCursor) ? { cursor: str(data.nextCursor) } : {}),
    };
  }
  private async turns(threadId: string, full: boolean, cursor?: string) {
    const r = await this.reader.read("thread/turns/list", {
      threadId,
      ...(cursor ? { cursor } : {}),
      limit: full ? 1 : 6,
      sortDirection: "desc",
      itemsView: full ? "full" : "summary",
    });
    if (!record(r) || !Array.isArray(r.data)) throw new Error("Codex 的会话记录不可用。");
    return { items: rows(r.data).slice(0, full ? 1 : 6), next: str(r.nextCursor) };
  }

  async read(id: string, force = false, cursor?: string): Promise<CodexContext> {
    if (!valid.test(id)) throw new Error("请选择有效的 Codex 会话。");
    const data = await this.threads({ limit: 1, includedThreadIds: [id] });
    const t = rows(data.data).find((r) => r.id === id);
    if (!t) throw new Error("此会话已归档、已删除或当前账号不可见。");
    const thread = outline(t, this.env);
    const file = await logFile(this.root, str(t.path), id);
    const stamp = `${id}/${thread.updated}/${file?.stamp ?? ""}/${thread.title}`;
    if (!force && !cursor && this.cache?.stamp === stamp && file) return this.cache.view;
    const history = await this.turns(id, false, cursor);
    const latest = history.items[0];
    let limited = false;
    if (latest && !cursor) {
      try {
        const full = (await this.turns(id, true)).items[0];
        if (full && full.id === latest.id) history.items[0] = full;
        else limited = true;
      } catch {
        limited = true;
      }
    }
    const turns = history.items
      .map((t) => visible(t, this.env))
      .filter((t) => t.request || t.reply || t.progress.length || t.files.length);
    let status: SessionStatus =
      latest?.status === "completed"
        ? "completed"
        : latest?.status === "failed"
          ? "failed"
          : latest?.status === "inProgress"
            ? "working"
            : "unknown";
    if (!cursor && file && latest && (status === "unknown" || status === "working")) {
      status = (await lifecycle(file.file, str(latest.id)).catch(() => undefined)) ?? status;
    }
    const version = createHash("sha256")
      .update(JSON.stringify([id, cursor, status, turns]))
      .digest("hex");
    const view = {
      ...thread,
      turns,
      status,
      limited,
      ...(history.next ? { next: history.next } : {}),
      ...(cursor ? { historical: true } : {}),
      version,
      handoff: (cursor ? "历史摘录，后续内容可能已变化。\n" : "") + packet(turns, status),
    };
    if (!cursor) this.cache = { stamp, view };
    return view;
  }
}
