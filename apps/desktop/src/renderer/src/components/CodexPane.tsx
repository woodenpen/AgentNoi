import type {
  CodexAction,
  CodexContext,
  CodexPage,
  CodexView,
  SessionWatch,
} from "@agentherd/host/api";
import {
  ArrowLeft,
  ArrowUp,
  ArrowUpRight,
  Check,
  ChevronRight,
  Copy,
  FileText,
  RefreshCw,
  Search,
  Unlink,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { call, errorText, host, useApp } from "../store";

const secondary =
  "inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-md text-ink-2 hover:bg-hover disabled:opacity-50";
const primary =
  "inline-flex items-center justify-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 font-medium text-md text-white disabled:opacity-50";
const stamp = (ms: number) =>
  ms
    ? new Date(ms).toLocaleString("zh-CN", {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";
const states = {
  working: "本轮有活动",
  completed: "本轮已结束",
  interrupted: "本轮已中断",
  failed: "本轮出错",
  unknown: "状态待确认",
};

function Picker({
  onSelect,
  hasSession,
  close,
}: {
  onSelect: (id: string) => void;
  hasSession: boolean;
  close: () => void;
}) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState<CodexPage>();
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState("");
  const latest = useRef(0);
  const search = useCallback(async (q: string, previous?: CodexPage) => {
    const n = ++latest.current;
    setPending(true);
    setFailure("");
    try {
      const result = await host().codexThreads(q, previous?.cursor);
      if (n === latest.current)
        setPage({ ...result, items: [...(previous?.items ?? []), ...result.items] });
    } catch (error) {
      if (n === latest.current) setFailure(errorText(error));
    } finally {
      if (n === latest.current) setPending(false);
    }
  }, []);
  useEffect(() => {
    const t = setTimeout(() => void search(query), query ? 320 : 0);
    return () => {
      clearTimeout(t);
      latest.current++;
    };
  }, [query, search]);
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 pb-6">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold text-lg">选择一条 Codex 会话</h2>
        {hasSession && (
          <button type="button" className={secondary} onClick={close}>
            返回已连接会话
          </button>
        )}
      </div>
      <p className="text-ink-muted text-md">
        只读连接本机 Codex。选中后在桌面跟进这一条会话，可随时断开。
      </p>
      <div className="flex items-center gap-2 rounded-xl border border-line-strong bg-surface px-3 py-2.5 focus-within:border-accent">
        <Search size={16} className="text-ink-muted" />
        <input
          className="min-w-0 flex-1 bg-transparent outline-none"
          aria-label="搜索 Codex 会话"
          placeholder="搜索标题或粘贴完整会话 ID"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setPage(undefined);
          }}
        />
        <button type="button" aria-label="重新搜索" onClick={() => void search(query)}>
          <RefreshCw size={14} className={pending ? "animate-spin" : ""} />
        </button>
      </div>
      {failure && (
        <p className="rounded-lg bg-control p-3" role="alert">
          {failure}
        </p>
      )}
      {!pending && !failure && page?.items.length === 0 && (
        <p className="py-10 text-center text-ink-muted">
          没有匹配的会话，请检查 Codex 当前账号或更换搜索词。
        </p>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {page?.items.map((t) => (
          <button
            key={t.id}
            type="button"
            className="flex w-full items-center gap-4 rounded-xl px-3 py-3 text-left hover:bg-hover"
            onClick={() => onSelect(t.id)}
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium text-base">{t.title}</span>
              <span className="mt-1 block truncate text-ink-muted text-sm">
                {t.project} · {t.id.slice(-8)}
              </span>
            </span>
            <span className="text-ink-muted text-sm">{stamp(t.updated)}</span>
            <ChevronRight size={15} className="text-ink-muted" />
          </button>
        ))}
        {page?.cursor && (
          <button
            type="button"
            disabled={pending}
            className={secondary}
            onClick={() => void search(query, page)}
          >
            加载更早会话
          </button>
        )}
      </div>
    </div>
  );
}

function Transcript({ context: c }: { context: CodexContext }) {
  return (
    <section className="selectable space-y-3">
      {c.limited && (
        <p className="text-ink-muted text-sm">最新一轮只取得摘要，部分进展可能缺失。</p>
      )}
      {c.turns.length === 0 && (
        <p className="py-8 text-center text-ink-muted">这条会话暂时没有可见文字。</p>
      )}
      {c.turns.map((t, i) => (
        <details
          open={i === 0}
          key={t.id}
          className="rounded-xl border border-line bg-surface px-4"
        >
          <summary className="flex cursor-pointer items-center gap-2 py-3 text-md">
            <span className="shrink-0 text-accent-text">[{i + 1}]</span>
            <span className="min-w-0 flex-1 truncate font-medium">{t.request || "Codex 进展"}</span>
            <ChevronRight size={14} className="text-ink-muted" />
          </summary>
          <div className="space-y-3 border-line border-t py-3 text-md leading-relaxed">
            {t.request && <p className="whitespace-pre-wrap break-words">{t.request}</p>}
            {t.progress.length > 0 && (
              <div className="space-y-1.5 border-line-strong border-l-2 pl-3 text-ink-muted">
                {[...new Set(t.progress)].map((p) => (
                  <p key={p} className="whitespace-pre-wrap break-words">
                    {p}
                  </p>
                ))}
              </div>
            )}
            {t.files.length > 0 && (
              <p className="break-words text-ink-muted">改动文件 · {t.files.join("、")}</p>
            )}
            {t.reply && (
              <div className="space-y-1">
                <span className="font-semibold text-accent-text">Codex</span>
                <p className="whitespace-pre-wrap break-words">{t.reply}</p>
              </div>
            )}
          </div>
        </details>
      ))}
    </section>
  );
}

interface Answer {
  id: string;
  question: string;
  reply: string;
  version: string;
}
export function CodexPane({
  onBack,
  onDraft,
}: {
  onBack: () => void;
  onDraft: (text: string) => void;
}) {
  const [link, setLink] = useState<CodexView>();
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState("");
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [transfer, setTransfer] = useState(false);
  const [copied, setCopied] = useState(false);
  const log = useRef<HTMLDivElement>(null);
  const revision = useRef(0);
  const change = useCallback(async (action: CodexAction, quiet = false) => {
    const n = ++revision.current;
    if (!quiet) setBusy(true);
    const next = await call((h) => h.codexSession(action));
    if (n !== revision.current) return;
    if (!quiet) setBusy(false);
    if (next) {
      setLink(next);
      if (action.op === "earlier" || action.op === "refresh") {
        setTransfer(false);
        log.current?.scrollTo({ top: 0 });
      }
      if (action.op === "select" || action.op === "detach") {
        setPicking(false);
        setAnswers([]);
        setDraft("");
        setTransfer(false);
        setCopied(false);
      }
    }
  }, []);
  useEffect(() => {
    void change({ op: "get" });
  }, [change]);
  useEffect(() => {
    if (!link?.id || link.watch === "off" || busy || picking || transfer) return;
    const t = setInterval(() => void change({ op: "get" }, true), 4500);
    return () => clearInterval(t);
  }, [link?.id, link?.watch, busy, picking, transfer, change]);
  const c = link?.context;
  async function ask(summarize: boolean) {
    if (!c || !link?.model || busy) return;
    setBusy(true);
    const question = summarize ? "整理一份交接说明" : draft.trim();
    const model = link.model;
    const reply = await call((h) =>
      h.codexAsk({
        id: c.id,
        version: c.version,
        model,
        question,
        summarize,
        prior: answers
          .filter((a) => a.version === c.version)
          .slice(-2)
          .map((a) => ({ question: a.question, reply: a.reply })),
      }),
    );
    if (reply) {
      const id = crypto.randomUUID();
      setAnswers((prev) => [...prev.slice(-7), { id, question, reply, version: c.version }]);
      if (!summarize) setDraft("");
      requestAnimationFrame(() => log.current?.scrollTo({ top: log.current.scrollHeight }));
    }
    setBusy(false);
    void change({ op: "get" }, true);
  }
  async function handoff() {
    if (!c || !draft.trim() || busy) return;
    setBusy(true);
    const id = await call((h) =>
      h.codexHandoff({ id: c.id, version: c.version, question: draft.trim() }),
    );
    setBusy(false);
    if (id) onDraft(`/team run ${id}`);
    else {
      setTransfer(false);
      void change({ op: "get" }, true);
    }
  }
  const enabled = !!c?.turns.length;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 py-3">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <button type="button" className={secondary} onClick={onBack}>
          <ArrowLeft size={14} />
          普通对话
        </button>
        {link?.id && !picking && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              className={secondary}
              disabled={busy}
              onClick={() => setPicking(true)}
            >
              切换会话
            </button>
            <button
              type="button"
              className={secondary}
              disabled={busy}
              onClick={() => void change({ op: "refresh" })}
            >
              <RefreshCw size={13} />
              {c?.historical ? "回到最新" : "刷新"}
            </button>
            <button
              type="button"
              className={secondary}
              disabled={busy}
              onClick={() => void change({ op: "detach", id: link.id ?? "" })}
            >
              <Unlink size={13} />
              断开
            </button>
          </div>
        )}
      </div>
      {!link ? (
        <button
          type="button"
          className={secondary}
          onClick={() => void change({ op: "get" })}
          disabled={busy}
        >
          {busy ? "正在连接…" : "重新连接"}
        </button>
      ) : !link.id || picking ? (
        busy ? (
          <p className="text-ink-muted">正在读取会话…</p>
        ) : (
          <Picker
            onSelect={(id) => void change({ op: "select", id })}
            hasSession={!!link.id}
            close={() => setPicking(false)}
          />
        )
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 rounded-xl bg-control px-3 py-2.5">
            <div className="min-w-0 flex-1">
              <h2 className="truncate font-semibold text-base" title={c?.title}>
                {c?.title ?? "选定的 Codex 会话"}
              </h2>
              <p className="mt-1 truncate text-ink-muted text-sm">
                {c
                  ? `${c.historical ? "历史摘录" : states[c.status]} · ${c.project} · ${c.historical ? "当前页" : stamp(c.updated)} · ${c.turns.length} 轮摘录`
                  : "暂时无法读取，请刷新或切换会话"}
              </p>
            </div>
            <select
              aria-label="Codex 监控范围"
              value={link.watch}
              className="rounded-lg border border-line bg-surface px-2 py-1.5 text-md"
              disabled={busy}
              onChange={(e) =>
                void change({
                  op: "watch",
                  id: link.id ?? "",
                  watch: e.target.value as SessionWatch,
                })
              }
            >
              <option value="desktop">桌面跟进</option>
              <option value="paired">结束状态同步到已配对聊天</option>
              <option value="off">手动刷新</option>
            </select>
          </div>
          {link.watch === "paired" && (
            <p className="text-ink-muted text-sm">
              所有已配对聊天都会收到结束、中断或出错提醒。只发状态，消息正文留在这里。
            </p>
          )}
          {c && (
            <>
              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1" ref={log}>
                {!transfer && <Transcript context={c} />}
                {!transfer && c.next && (
                  <button
                    type="button"
                    disabled={busy}
                    className={secondary}
                    onClick={() => void change({ op: "earlier", id: c.id, version: c.version })}
                  >
                    查看更早对话
                  </button>
                )}
                <details open={transfer} className="selectable text-md">
                  <summary className="cursor-pointer text-ink-muted">
                    查看提问与移交使用的摘录
                  </summary>
                  <p className="mt-2 whitespace-pre-wrap break-words rounded-lg bg-control p-3 leading-relaxed">
                    {c.handoff}
                  </p>
                </details>
                {!transfer &&
                  answers.map((a) => (
                    <div className="selectable space-y-2" key={a.id}>
                      <p className="ml-auto w-fit max-w-[88%] whitespace-pre-wrap break-words rounded-xl bg-accent-soft px-3 py-2">
                        {a.question}
                      </p>
                      <p className="font-medium text-accent-text">
                        Noi {a.version !== c.version && "· 基于较早版本"}
                      </p>
                      <p className="whitespace-pre-wrap break-words leading-relaxed">{a.reply}</p>
                    </div>
                  ))}
              </div>
              <div className="flex flex-wrap items-center gap-1 border-line border-t pt-2">
                {!transfer && (
                  <>
                    <button
                      type="button"
                      className={secondary}
                      disabled={!enabled || busy || !link.model}
                      onClick={() => void ask(true)}
                    >
                      <FileText size={14} />
                      生成交接说明
                    </button>
                    <button
                      type="button"
                      className={secondary}
                      disabled={!enabled || busy}
                      onClick={() => {
                        setTransfer(true);
                        log.current?.scrollTo({ top: 0 });
                      }}
                    >
                      <ArrowUpRight size={14} />
                      移交给 Noi
                    </button>
                    <button
                      type="button"
                      className={secondary}
                      disabled={!enabled}
                      onClick={() =>
                        void navigator.clipboard.writeText(c.handoff).then(
                          () => {
                            setCopied(true);
                            setTimeout(() => setCopied(false), 1600);
                          },
                          () => useApp.getState().toast("复制失败，请展开摘录手动复制。"),
                        )
                      }
                    >
                      {copied ? <Check size={14} /> : <Copy size={14} />}复制摘录
                    </button>
                  </>
                )}
                {transfer && (
                  <button type="button" className={secondary} onClick={() => setTransfer(false)}>
                    取消移交
                  </button>
                )}
              </div>
              <p className="text-ink-muted text-sm">
                {transfer
                  ? "创建可持久保存的纯文本任务，摘录将作为背景。返回普通对话后，需再发送运行指令。已配对聊天可查看团队任务。"
                  : link.model
                    ? `提问和生成说明会将本页摘录发送给 ${link.model}。追问附带同一版本最近两轮问答。`
                    : "可直接查阅或复制。选择主管模型后可提问。"}
              </p>
              <form
                className="mb-2 flex items-end gap-2 rounded-xl border border-line-strong bg-surface p-2 focus-within:border-accent"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (draft.trim() && !busy) {
                    if (transfer) void handoff();
                    else void ask(false);
                  }
                }}
              >
                <textarea
                  className="min-w-0 flex-1 resize-none bg-transparent px-2 py-1 text-base outline-none"
                  rows={2}
                  maxLength={1200}
                  aria-label="Codex 会话问题"
                  placeholder={
                    transfer ? "写下希望 Noi 接着完成的任务…" : "问 Noi，例如还剩什么没验证？"
                  }
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  disabled={!enabled || busy}
                  onKeyDown={(e) => {
                    if (
                      e.key === "Enter" &&
                      !e.shiftKey &&
                      !e.nativeEvent.isComposing &&
                      e.nativeEvent.keyCode !== 229
                    ) {
                      e.preventDefault();
                      e.currentTarget.form?.requestSubmit();
                    }
                  }}
                />
                <button
                  className={primary}
                  type="submit"
                  disabled={!enabled || busy || !draft.trim() || (!transfer && !link.model)}
                >
                  {busy ? (
                    "处理中…"
                  ) : transfer ? (
                    "创建待运行任务"
                  ) : (
                    <>
                      <ArrowUp size={14} />
                      提问
                    </>
                  )}
                </button>
              </form>
            </>
          )}
        </>
      )}
    </div>
  );
}
