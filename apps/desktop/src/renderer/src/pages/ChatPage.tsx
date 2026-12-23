// The main window and the floating pet use the same host feed, transcript and owner cards.
import type { PetView } from "@agentherd/host/api";
import { ArrowUp, SlidersHorizontal, SquareTerminal } from "lucide-react";
import { Fragment, useLayoutEffect, useRef, useState } from "react";
import { CodexPane } from "../components/CodexPane";
import { figureOf } from "../pet/figures";
import { CardView, TaskCard } from "../pet/PetCards";
import { LineView, Separator } from "../pet/PetConversation";
import { conversationOf, type PendingSay, remainingSays, separatorOf } from "../pet/pet-state";
import { ATLAS, CELL, thinkingOf } from "../pet/sprite";
import { bridge, call, useApp } from "../store";
import "../pet/pet.css";
import "../pet/herd-ui.css";

export function ChatPage() {
  const view = useApp((s) => s.pet);
  const tasks = useApp((s) => s.tasks);
  const status = useApp((s) => s.status);
  const ready = useApp((s) => s.connected) && view?.connected === true;
  const setPage = useApp((s) => s.setPage);
  const [draft, setDraft] = useState("");
  const [codex, setCodex] = useState(false);
  const savedDraft = useRef("");
  const [sending, setSending] = useState(false);
  const [acting, setActing] = useState(false);
  const [pending, setPending] = useState<PendingSay[]>([]);
  const nextId = useRef(-1);
  const log = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const input = useRef<HTMLTextAreaElement>(null);
  const entries = view === undefined ? [] : conversationOf(view, tasks?.tasks ?? []);
  const waiting = remainingSays(pending, view?.history ?? []);
  for (const line of waiting) {
    entries.push({
      kind: "line",
      key: `s${line.id}`,
      at: line.at,
      line: { ...line, kind: "owner" },
    });
  }
  entries.sort((a, b) => a.at.localeCompare(b.at));
  const newest = entries.at(-1)?.key;
  const thinking =
    ready &&
    view?.last?.kind !== "error" &&
    entries.at(-1)?.kind === "line" &&
    thinkingOf(view?.history ?? [], waiting.length, Date.now());
  useLayoutEffect(() => {
    if (newest && follow.current && log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [newest]);
  const send = async () => {
    const text = draft.trim();
    if (!ready || sending || text === "") return;
    if (text === "/codex") {
      setDraft("");
      setCodex(true);
      return;
    }
    const id = nextId.current--;
    const line = { id, text, at: new Date().toISOString(), afterId: view?.history.at(-1)?.id ?? 0 };
    follow.current = true;
    if (!text.startsWith("/") && text.toLowerCase() !== "status")
      setPending((p) => [...remainingSays(p, view?.history ?? []), line]);
    setDraft(savedDraft.current);
    savedDraft.current = "";
    setSending(true);
    try {
      const next = await call((h) => h.petSay(text));
      if (next === undefined) {
        setDraft((value) => value || text);
        setPending((p) => p.filter((l) => l.id !== id));
      } else {
        useApp.setState({ pet: next });
        setPending((p) =>
          remainingSays(status?.herder.on ? p : p.filter((l) => l.id !== id), next.history),
        );
      }
    } finally {
      setSending(false);
      input.current?.focus();
    }
  };
  const act = async (fn: () => Promise<PetView | undefined>) => {
    if (acting || !ready) return;
    setActing(true);
    try {
      const pet = await fn();
      if (pet) useApp.setState({ pet });
    } finally {
      setActing(false);
    }
  };
  const actions = {
    busy: acting,
    offline: !ready,
    press: (target: string, action: string) =>
      void act(() => call((h) => h.petPress(target, action))),
    openTask: (id: string) => useApp.setState({ page: "tasks", openTask: id }),
    openFile: (path: string) => bridge().pet?.openFile(path),
  };
  const atlas = figureOf(status?.pet?.figure).atlas;
  const size = 0.62;
  return (
    <section className="mx-auto flex min-h-0 w-full max-w-[820px] flex-1 flex-col px-8 text-md">
      <header className="app-drag flex h-[76px] shrink-0 items-center justify-between border-line border-b">
        <div className="app-no-drag flex items-center gap-3">
          <h1 className="font-semibold text-xl">
            <button type="button" onClick={() => setCodex(false)}>
              对话
            </button>
          </h1>
          <button
            type="button"
            aria-pressed={codex}
            onClick={() => setCodex((v) => !v)}
            className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-medium text-md ${codex ? "bg-accent-soft text-accent-text" : "bg-control text-ink-2 hover:bg-control-hover"}`}
          >
            <SquareTerminal size={15} />
            Codex
          </button>
        </div>
        <button
          type="button"
          className="app-no-drag flex items-center gap-1.5 rounded-md px-2 py-1 text-ink-muted hover:bg-hover"
          onClick={() => setPage("models")}
          title="模型设置"
        >
          <SlidersHorizontal size={14} />
          {status?.herder.ref ?? "选择主管模型"}
        </button>
      </header>
      {codex ? (
        <CodexPane
          onBack={() => setCodex(false)}
          onDraft={(command) => {
            if (draft.trim()) savedDraft.current = draft;
            setDraft(command);
            setCodex(false);
          }}
        />
      ) : (
        <>
          <div
            ref={log}
            role="log"
            aria-label="与 Noi 的对话"
            aria-live="polite"
            onScroll={(event) => {
              const el = event.currentTarget;
              follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 56;
            }}
            className="selectable flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-1 py-5"
          >
            {entries.length === 0 && (
              <div className="my-auto flex flex-col items-center gap-2 text-center">
                <span
                  aria-hidden
                  style={{
                    width: CELL.width * size,
                    height: CELL.height * size,
                    backgroundImage: `url(${atlas})`,
                    backgroundSize: `${CELL.width * size * ATLAS.columns}px ${CELL.height * size * ATLAS.rows}px`,
                  }}
                />
                <h2 className="font-semibold text-xl">今天想交给 Noi 什么事？</h2>
                <p className="text-ink-muted">
                  {status?.herder.on
                    ? "可以安排任务，也可以告诉我你希望怎样收到汇报。"
                    : "选好主管模型就能聊天。也可以先输入 /help 查看命令。"}
                </p>
              </div>
            )}
            {entries.map((entry, index) => {
              const time = separatorOf(entry.at, entries[index - 1]?.at);
              return (
                <Fragment key={entry.key}>
                  {time && <Separator text={time} />}
                  {entry.kind === "line" ? (
                    <LineView line={entry.line} openFile={actions.openFile} />
                  ) : entry.kind === "card" ? (
                    <CardView card={entry.card} actions={actions} />
                  ) : (
                    <TaskCard
                      task={entry.task}
                      now={Date.now()}
                      busy={acting || !ready}
                      open={actions.openTask}
                      stop={(taskId) => void call((h) => h.stopTask(taskId))}
                    />
                  )}
                </Fragment>
              );
            })}
            {thinking && (
              <p role="status" className="text-ink-dim text-sm">
                Noi 正在处理…
              </p>
            )}
          </div>
          <form
            className="mb-6 flex shrink-0 items-end gap-2 rounded-xl border border-line-strong bg-surface p-2 focus-within:border-accent"
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <textarea
              ref={input}
              aria-label="给 Noi 发消息"
              placeholder={ready ? "给 Noi 发消息…" : "正在连接本机助手…"}
              rows={2}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              disabled={!ready}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing &&
                  e.nativeEvent.keyCode !== 229
                ) {
                  e.preventDefault();
                  void send();
                }
              }}
              className="min-w-0 flex-1 resize-none bg-transparent px-2 py-1 text-base outline-none"
            />
            <button
              aria-label="发送"
              title="发送"
              type="submit"
              disabled={!ready || sending || !draft.trim()}
              className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent text-white disabled:bg-control-hover disabled:text-ink-dim"
            >
              <ArrowUp size={18} />
            </button>
          </form>
        </>
      )}
    </section>
  );
}
