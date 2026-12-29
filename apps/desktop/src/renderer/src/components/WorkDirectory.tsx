import type { WorkBoardAction, WorkBoardView } from "@agentherd/host/api";
import {
  ArrowRight,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Loader2,
  MessagesSquare,
  RefreshCw,
  Search,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { errorText, host } from "../store";
import { Modal } from "./Modal";
import { Badge, Button, inputClass, Segmented } from "./ui";
import { titles } from "./workLayout";

type Page = NonNullable<WorkBoardView["directory"]>;
type Filter = Extract<WorkBoardAction, { op: "browse" }>["filter"];
export type FindTeam = { id: string; key?: string; code?: string };
const tabs = [
  { value: "all", label: "全部团队" },
  { value: "unfinished", label: "未完成" },
  { value: "attention", label: "受阻" },
  { value: "done", label: "已交付" },
  { value: "questions", label: "待我处理" },
] as const;
const when = (at: string | number) =>
  new Date(at).toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
export function WorkDirectory({
  initial,
  close,
  choose,
  plan,
}: {
  initial: "all" | "questions";
  close: () => void;
  choose: (target: FindTeam) => void;
  plan: (id: string) => void;
}) {
  const [filter, setFilter] = useState<Filter>(initial);
  const [query, setQuery] = useState("");
  const [pages, setPages] = useState<number[]>([]);
  const [data, setData] = useState<Page>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(true);
  const input = useRef<HTMLInputElement>(null);
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => {
    input.current?.focus();
  }, []);
  useEffect(() => {
    const before = pages.at(-1);
    let stale = false;
    setLoading(true);
    setError(undefined);
    const run = async () => {
      try {
        const page = await host().workBoard({
          op: "browse",
          filter,
          query,
          ...(before === undefined ? {} : { before }),
        });
        if (stale) return;
        if (!page.directory) throw Error("请更新本机助手以查看任务记录。");
        setData(page.directory);
        if (container.current) container.current.scrollTop = 0;
      } catch (e) {
        if (!stale) setError(errorText(e));
      } finally {
        if (!stale) setLoading(false);
      }
    };
    const timer = window.setTimeout(() => void run(), query ? 200 : 0);
    return () => {
      stale = true;
      window.clearTimeout(timer);
    };
  }, [filter, query, pages]);
  const asking = filter === "questions";
  const next = data?.next;
  const empty = data && !data.plans.length && !data.results.length;
  return (
    <Modal
      title="查找任务"
      wide
      onClose={close}
      footer={
        <>
          <span className="mr-auto text-ink-muted text-sm" role="status">
            {loading ? "正在查找…" : `第 ${pages.length + 1} 页`}
          </span>
          <Button
            variant="ghost"
            size="sm"
            aria-label="刷新查找结果"
            onClick={() => setPages((p) => [...p])}
          >
            <RefreshCw size={14} />
          </Button>
          <Button
            size="sm"
            disabled={loading || !pages.length}
            onClick={() => setPages((p) => p.slice(0, -1))}
          >
            <ChevronLeft size={13} />
            上一页
          </Button>
          <Button
            size="sm"
            disabled={loading || !!error || next === undefined}
            onClick={() => {
              if (next !== undefined) setPages((p) => [...p, next]);
            }}
          >
            下一页
            <ChevronRight size={13} />
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <Search size={16} className="shrink-0 text-ink-muted" />
          <input
            className={inputClass}
            aria-label="搜索目标或任务 ID"
            type="search"
            ref={input}
            value={query}
            placeholder={asking ? "搜索团队目标、计划目标或 ID" : "搜索团队目标或任务 ID"}
            maxLength={160}
            onChange={(e) => {
              setQuery(e.target.value);
              setPages([]);
            }}
          />
        </div>
        <div className="max-w-full overflow-x-auto">
          <Segmented
            label="筛选任务"
            options={tabs}
            value={filter}
            onChange={(v) => {
              setPages([]);
              setFilter(v);
            }}
          />
        </div>
        {asking && (
          <p className="text-ink-muted text-sm">
            查看待核对的草稿和需要你回答的问题。点击后回到对应步骤或计划。
          </p>
        )}
        <div
          className="flex h-[min(45vh,380px)] flex-col overflow-y-auto rounded-lg border border-line"
          ref={container}
        >
          {loading ? (
            <div className="m-auto text-ink-muted">
              <Loader2 className="animate-spin" size={18} />
            </div>
          ) : error ? (
            <div className="m-auto px-4 text-warning-text" role="alert">
              {error}
            </div>
          ) : empty ? (
            <div className="m-auto flex flex-col items-center gap-2 px-5 text-center text-ink-muted">
              {asking ? <MessagesSquare size={20} /> : <Search size={20} />}
              {query
                ? "没有匹配的结果，试试目标中的其他词或任务 ID。"
                : asking
                  ? "目前没有需要你处理的草稿或问题。"
                  : "没有符合条件的团队任务。"}
            </div>
          ) : (
            data && (
              <>
                {data.plans.map((p) => (
                  <button
                    type="button"
                    key={p.id}
                    className="flex w-full shrink-0 items-center gap-2 border-line border-b px-3 py-3 text-left last:border-0 hover:bg-hover"
                    onClick={() => plan(p.id)}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="mb-1 flex items-center gap-1.5 text-accent-text text-sm">
                        <CalendarClock size={13} />
                        自主计划 · 截止 {when(p.until)}
                      </div>
                      <p className="truncate text-ink-2 text-sm">{p.title}</p>
                      <p className="mt-1 line-clamp-2 whitespace-pre-wrap font-medium leading-5 [overflow-wrap:anywhere]">
                        {p.question}
                      </p>
                    </div>
                    <ArrowRight size={14} className="shrink-0 text-ink-muted" />
                  </button>
                ))}
                {data.results.map((t) => (
                  <div className="shrink-0 border-line border-b last:border-0" key={t.id}>
                    <button
                      type="button"
                      className="flex w-full items-center gap-2 px-3 py-3 text-left hover:bg-hover"
                      onClick={() => choose({ id: t.id })}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-ink-muted text-sm">
                          <Badge
                            tone={
                              t.phase === "done"
                                ? "green"
                                : t.waiting || t.phase === "blocked"
                                  ? "amber"
                                  : t.active
                                    ? "blue"
                                    : "gray"
                            }
                          >
                            {titles[t.phase]}
                          </Badge>
                          <span>
                            交付 {t.done}/{t.total}
                          </span>
                          <span>·</span>
                          <span>{when(t.createdAt)}</span>
                          <span className="font-mono">{t.id.slice(0, 8)}</span>
                        </div>
                        <p className="mt-1 line-clamp-2 whitespace-pre-wrap font-medium leading-5 [overflow-wrap:anywhere]">
                          {t.title}
                        </p>
                      </div>
                      <ArrowRight className="shrink-0 text-ink-muted" size={14} />
                    </button>
                    {t.questions.length > 0 && (
                      <div className="flex flex-col gap-1.5 px-3 pb-3">
                        {t.questions.map((q) => (
                          <button
                            key={q.key}
                            type="button"
                            className="flex items-center gap-2 rounded-md bg-inset px-2.5 py-2 text-left hover:bg-accent-soft"
                            onClick={() => choose({ id: t.id, key: q.key, code: q.code })}
                          >
                            <span className="max-w-30 truncate font-mono text-accent-text text-sm">
                              {q.key}
                            </span>
                            <span className="line-clamp-2 min-w-0 flex-1 whitespace-pre-wrap text-ink leading-5 [overflow-wrap:anywhere]">
                              {q.text}
                            </span>
                            <ChevronRight size={14} className="shrink-0 text-ink-muted" />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </>
            )
          )}
        </div>
      </div>
    </Modal>
  );
}
