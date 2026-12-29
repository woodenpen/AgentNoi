import type { TreeView, WorkBoardAction, WorkBoardView } from "@agentherd/host/api";
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Copy,
  GitFork,
  Loader2,
  MessageCircleQuestion,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  Workflow,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { PlanEditor } from "../components/FuturePlans";
import { Badge, Button, Group, inputClass } from "../components/ui";
import { WorkBudget } from "../components/WorkBudget";
import { WorkDesigner } from "../components/WorkDesigner";
import { WorkDetails } from "../components/WorkDetails";
import { example, WorkDialog, type WorkEdit } from "../components/WorkDialog";
import { type FindTeam, WorkDirectory } from "../components/WorkDirectory";
import { WorkGraph } from "../components/WorkGraph";
import { WorkReview } from "../components/WorkReview";
import { type Team, titles } from "../components/workLayout";
import { call, errorText, host, useApp } from "../store";

function EmptyTeam({
  create,
  disabled,
  inbox,
}: {
  create: (initial: string) => void;
  disabled: boolean;
  inbox: () => void;
}) {
  return (
    <Group>
      <div className="flex flex-col items-center gap-4 px-6 py-10 text-center">
        <div className="flex items-center gap-4 text-accent-text">
          <div className="rounded-xl border border-line bg-accent-soft p-3">
            <GitFork size={21} />
          </div>
          <ArrowRight size={16} className="text-ink-muted" />
          <div className="rounded-xl border border-line bg-accent-soft p-3">
            <Workflow size={21} />
          </div>
          <ArrowRight size={16} className="text-ink-muted" />
          <div className="rounded-xl border border-line bg-success-soft p-3 text-success-text">
            <CheckCircle2 size={21} />
          </div>
        </div>
        <div className="flex max-w-md flex-col gap-2">
          <h2 className="font-semibold text-lg">把一个目标交给多个子代理</h2>
          <p className="text-ink-2 leading-6">
            先核对分工，再同时推进独立步骤。遇到信息缺口可以补充回答，需求变化时只调整受影响的分支。
          </p>
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          <Button variant="primary" disabled={disabled} onClick={() => create("")}>
            <Plus size={14} />
            新建团队任务
          </Button>
          <Button disabled={disabled} onClick={() => create(example)}>
            试用读书会示例
          </Button>
          <Button disabled={disabled} onClick={inbox}>
            <MessageCircleQuestion size={14} />
            待我处理
          </Button>
        </div>
      </div>
    </Group>
  );
}

function TeamHeader({
  team: t,
  follow,
  pick,
  send,
  disabled,
}: {
  team: Team;
  follow: () => void;
  pick: (key: string) => void;
  send: (action: WorkBoardAction) => Promise<void>;
  disabled: boolean;
}) {
  const awaiting = t.steps.find((s) => s.question || s.reviewing);
  const last = t.rounds.at(-1);
  const canStart = t.steps.some(
    (s) => s.state !== "done" && !s.missing.length && !s.question && !s.reviewing,
  );
  async function copy() {
    try {
      await navigator.clipboard.writeText(`/team show ${t.id}`);
      useApp.getState().toast("已复制查看任务的命令", "info");
    } catch {
      useApp.getState().toast("复制失败，请手动复制。");
    }
  }
  return (
    <Group>
      <div className="flex flex-wrap items-center gap-4 px-4 py-3.5">
        <div className="flex min-w-60 flex-1 flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              tone={
                t.phase === "done" ? "green" : t.waiting || t.phase === "blocked" ? "amber" : "blue"
              }
            >
              {titles[t.phase]}
            </Badge>
            <span className="text-ink-muted text-sm">
              交付 {t.done} / {t.total} · {t.textOnly ? "纯文本" : "含工具步骤"} · 版本{" "}
              {t.revision + 1}
            </span>
            {awaiting && (
              <button
                type="button"
                className="text-warning-text text-sm hover:underline"
                onClick={() => pick(awaiting.key)}
              >
                {t.reviews
                  ? `${t.waiting} 项待处理，含 ${t.reviews} 份草稿`
                  : `${t.waiting} 个问题待回答`}{" "}
                ↗
              </button>
            )}
            <button
              type="button"
              aria-label="复制团队查看命令"
              title="复制团队查看命令"
              onClick={() => void copy()}
              className="p-1 text-ink-muted hover:text-ink"
            >
              <Copy size={12} />
            </button>
          </div>
          <p className="max-h-28 overflow-auto whitespace-pre-wrap font-medium text-ink leading-5 [overflow-wrap:anywhere]">
            {t.goal}
          </p>
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
            {t.model && <span className="truncate text-ink-muted text-sm">{t.model}</span>}
            {t.textOnly && <WorkBudget key={t.id} team={t} busy={disabled} send={send} />}
          </div>
        </div>
        <Button disabled={disabled} onClick={follow}>
          <CalendarClock size={14} />
          交付后跟进
        </Button>
        {t.job ? (
          <Button
            disabled={disabled}
            onClick={() => void send({ op: "pause", id: t.id, job: t.job ?? "" })}
          >
            <Pause size={13} />
            暂停本轮
          </Button>
        ) : !t.active && t.textOnly && t.done < t.total && canStart ? (
          <Button
            disabled={disabled}
            variant="primary"
            onClick={() => void send({ op: "run", id: t.id, version: t.version })}
          >
            <Play size={13} />
            {t.phase === "planned" ? "运行全部" : "继续剩余步骤"}
          </Button>
        ) : null}
      </div>
      {!t.textOnly && t.done < t.total && (
        <p className="px-4 py-2.5 text-ink-2 text-sm leading-5 [overflow-wrap:anywhere]">
          涉及工具或文件。请先核实执行记录，再到对话中选择工作代理或恢复任务。查看命令为{" "}
          <code>/team show {t.id}</code>
        </p>
      )}
      {!t.active && last?.state === "limited" && (
        <p className="px-4 py-2.5 text-ink-2 text-sm">
          上一轮已用完 {last.limit} 次调用，进度已保存。继续时会开启新一轮额度。
        </p>
      )}
      {t.error && <p className="px-4 py-2 text-warning-text">{t.error}</p>}
    </Group>
  );
}

export function TeamsPage() {
  const model = useApp((s) => s.status?.herder.ref);
  const connected = useApp((s) => s.connected);
  const [view, setView] = useState<WorkBoardView>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [planning, setPlanning] = useState<string>();
  const [directory, setDirectory] = useState<"all" | "questions">();
  const [focusId, setFocusId] = useState(0);
  const [review, setReview] = useState<Team>();
  const [dialog, setDialog] = useState<WorkEdit>();
  const [designer, setDesigner] = useState<{ team?: Team; goal?: string }>();
  const [link, setLink] = useState<{ team: Team; view: TreeView }>();
  const ticket = useRef(0);
  const editing = useRef(false);
  const target = useRef<{ id?: string; key?: string }>(useApp.getState().openTeam ?? {});
  useEffect(() => {
    useApp.setState({ openTeam: undefined });
  }, []);
  async function follow(selected: Team) {
    setBusy(true);
    const view = await call((h) => h.treeView());
    setBusy(false);
    if (view?.calendar) setLink({ team: selected, view });
    else if (view) useApp.getState().toast("请先启动本机信箱。");
  }
  const refresh = useCallback(async (next?: Partial<FindTeam>) => {
    if (document.hidden || editing.current) return;
    const generation = ++ticket.current;
    const selection = next ?? target.current;
    try {
      const page = await host().workBoard({
        op: "inspect",
        ...(selection.id ? { id: selection.id } : {}),
        ...(selection.key ? { key: selection.key } : {}),
      });
      if (generation !== ticket.current) return;
      if (next) {
        setFocusId((x) => x + 1);
        if (
          next.code &&
          ((page.selected?.detail.questionId ?? page.selected?.detail.draft?.id) !== next.code ||
            page.selected?.detail.key !== next.key)
        )
          useApp.getState().toast("该事项已经更新，正在显示最新进度。", "info");
      }
      target.current = page.selected
        ? { id: page.selected.id, ...(selection.key ? { key: page.selected.detail.key } : {}) }
        : {};
      setView(page);
      setError(undefined);
    } catch (e) {
      if (generation !== ticket.current) return;
      setError(errorText(e));
      target.current = {};
    }
  }, []);
  const active = !!view?.selected?.active;
  useEffect(() => {
    if (!connected) return;
    const update = () => void refresh();
    update();
    const timer = window.setInterval(update, active ? 1200 : 7000);
    window.addEventListener("focus", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      ticket.current++;
      window.clearInterval(timer);
      window.removeEventListener("focus", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, [connected, active, refresh]);
  async function send(action: WorkBoardAction) {
    if (editing.current || !connected) return;
    editing.current = true;
    setBusy(true);
    const generation = ++ticket.current;
    const request = action.op === "draft" ? { ...action, job: crypto.randomUUID() } : action;
    if (request.op === "draft") setPlanning(request.job);
    const result = await call((h) => h.workBoard(request));
    setPlanning(undefined);
    editing.current = false;
    setBusy(false);
    if (generation !== ticket.current) return;
    if (result && "stopped" in result && result.stopped) {
      useApp.getState().toast("已停止拆解，目标仍可编辑。", "info");
      void refresh();
      return;
    }
    if (!result) {
      void refresh();
      return;
    }
    const selected = result.selected;
    target.current = selected
      ? {
          id: selected.id,
          ...(action.op === "run" && !action.through ? {} : { key: selected.detail.key }),
        }
      : {};
    setView(result);
    setError(undefined);
    setReview(undefined);
    setDialog(undefined);
    setDesigner(undefined);
  }
  const disabled = busy || !connected;
  const team = view?.selected;
  const pick = (key: string) => {
    if (team) void refresh({ id: team.id, key });
  };
  return (
    <div className="flex min-w-0 flex-col gap-4">
      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg bg-warning-soft px-3 py-2 text-warning-text"
        >
          <AlertTriangle size={14} />
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{error}</span>
          <Button size="sm" onClick={() => void refresh({})}>
            重新加载
          </Button>
        </div>
      )}
      {!view && !error && (
        <div className="flex items-center gap-2 text-ink-muted">
          <Loader2 className="animate-spin" size={15} />
          正在读取团队进度…
        </div>
      )}
      {view && !team && (
        <EmptyTeam
          disabled={disabled}
          create={(initial) => setDialog({ kind: "draft", initial })}
          inbox={() => setDirectory("questions")}
        />
      )}
      {view && team && (
        <>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <div className="min-w-48 flex-1">
              <select
                aria-label="选择团队任务"
                className={inputClass}
                disabled={busy}
                value={team.id}
                onChange={(e) => void refresh({ id: e.target.value })}
              >
                {view.runs.map((r) => (
                  <option key={r.id} value={r.id}>
                    {titles[r.phase]} · {r.title.slice(0, 50)} · {r.id.slice(0, 6)}
                  </option>
                ))}
              </select>
            </div>
            <Button
              size="sm"
              variant="ghost"
              aria-label="查找任务"
              title="查找任务"
              disabled={disabled}
              onClick={() => setDirectory("all")}
            >
              <Search size={15} />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              aria-label="刷新团队进度"
              disabled={disabled}
              onClick={() => void refresh()}
            >
              <RefreshCw size={14} />
            </Button>
            <Button disabled={disabled} onClick={() => setDirectory("questions")}>
              <MessageCircleQuestion size={14} />
              待我处理
            </Button>
            {team.textOnly && (
              <Button disabled={disabled} onClick={() => setDesigner({ team })}>
                <Copy size={14} />
                复用分工
              </Button>
            )}
            <Button
              disabled={disabled || view.planning}
              onClick={() => setDialog({ kind: "draft" })}
            >
              <Plus size={14} />
              新建团队任务
            </Button>
          </div>
          <TeamHeader
            team={team}
            disabled={disabled}
            send={send}
            pick={pick}
            follow={() => void follow(team)}
          />
          <div className="grid items-start gap-4 min-[1230px]:grid-cols-[minmax(0,1.9fr)_minmax(340px,1fr)]">
            <WorkGraph team={team} pick={pick} />
            <WorkDetails
              key={`${team.id}:${focusId}`}
              team={team}
              pick={pick}
              busy={disabled}
              review={() => setReview(team)}
              toggleReview={(required) =>
                void send({
                  op: "setReview",
                  id: team.id,
                  version: team.version,
                  key: team.detail.key,
                  required,
                })
              }
              edit={(kind) => setDialog({ kind, team })}
            />
          </div>
        </>
      )}
      {directory && (
        <WorkDirectory
          initial={directory}
          close={() => setDirectory(undefined)}
          choose={(choice) => {
            setDirectory(undefined);
            void refresh(choice);
          }}
          plan={(id) => useApp.setState({ page: "tree", openPlan: id })}
        />
      )}
      {link && (
        <PlanEditor
          edit={{
            kind: "new",
            source: {
              id: link.team.id,
              goal: link.team.goal,
              key: link.team.detail.key,
              steps: link.team.steps,
            },
          }}
          view={link.view}
          busy={disabled}
          selected={link.view.now}
          close={() => {
            if (!busy) setLink(undefined);
          }}
          send={async (change) => {
            if (disabled || change.op !== "create") return false;
            setBusy(true);
            const result = await call((h) =>
              h.treeView({ op: "calendar", change: { op: "future", change } }),
            );
            setBusy(false);
            if (!result) return false;
            const id = result.calendar?.future.plans[0]?.id;
            if (id) useApp.setState({ page: "tree", openPlan: id });
            return true;
          }}
        />
      )}
      {designer && (
        <WorkDesigner
          source={designer}
          busy={busy}
          offline={!connected}
          close={() => setDesigner(undefined)}
          save={send}
        />
      )}
      {review && (
        <WorkReview
          team={review}
          save={send}
          stale={team?.version !== review.version}
          offline={!connected}
          busy={busy}
          close={() => setReview(undefined)}
        />
      )}
      {dialog && (
        <WorkDialog
          edit={dialog}
          stale={dialog.kind !== "draft" && team?.version !== dialog.team.version}
          offline={!connected}
          stopDraft={
            planning
              ? () => void call((h) => h.workBoard({ op: "cancelDraft", job: planning }))
              : undefined
          }
          design={(goal) => {
            setDialog(undefined);
            setDesigner({ goal });
          }}
          busy={busy}
          close={() => setDialog(undefined)}
          save={send}
          model={model}
        />
      )}
    </div>
  );
}
