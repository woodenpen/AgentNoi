import type { WorkBoardAction } from "@agentherd/host/api";
import { Loader2 } from "lucide-react";
import { useState } from "react";
import { Modal } from "./Modal";
import { Badge, Button, Field, inputClass } from "./ui";
import type { DetailAction } from "./WorkDetails";
import type { Team } from "./workLayout";

export type WorkEdit = { kind: "draft"; initial?: string } | { kind: DetailAction; team: Team };
export const example =
  "为一个 60 分钟的读书会设计活动议程。两名子代理分别准备时间表和讨论题，最后一名检查时长并整合成一页主持稿。参与者是 12 名新成员。";
const title = {
  draft: "新建团队任务",
  revise: "调整这一步",
  through: "只运行到这一步",
  answer: "补充信息",
};
const confirm = {
  draft: "生成分工",
  revise: "确认调整",
  through: "运行选中分支",
  answer: "保存回答",
};

export function WorkDialog({
  edit,
  busy,
  stale,
  offline,
  stopDraft,
  close,
  save,
  model,
  design,
}: {
  edit: WorkEdit;
  stale: boolean;
  offline: boolean;
  stopDraft: (() => void) | undefined;
  busy: boolean;
  close: () => void;
  save: (action: WorkBoardAction) => Promise<void>;
  model?: string | undefined;
  design: (goal: string) => void;
}) {
  const [value, setValue] = useState(edit.kind === "draft" ? (edit.initial ?? "") : "");
  const { kind } = edit;
  const t = edit.kind === "draft" ? undefined : edit.team;
  const step = t?.steps.find((s) => s.key === t.detail.key);
  const keys = kind === "through" ? t?.detail.remaining : t?.detail.affected;
  const keep = t?.steps.filter((s) => s.state === "done" && !keys?.includes(s.key)) ?? [];
  function submit() {
    if (!t) {
      void save({ op: "draft", goal: value.trim() });
      return;
    }
    const target = { id: t.id, version: t.version };
    const key = t.detail.key;
    if (kind === "through") void save({ op: "run", ...target, through: key });
    else if (kind === "revise") void save({ op: "revise", ...target, key, note: value.trim() });
    else if (t.detail.questionId)
      void save({ op: "answer", ...target, key, code: t.detail.questionId, note: value.trim() });
  }
  return (
    <Modal
      title={title[kind]}
      onClose={() => {
        if (!busy) close();
      }}
      wide
      footer={
        <>
          {kind === "draft" && (
            <Button
              variant="link"
              className="mr-auto"
              disabled={busy}
              onClick={() => design(value)}
            >
              自定义分工
            </Button>
          )}
          {stopDraft ? (
            <Button variant="ghost" disabled={offline} onClick={stopDraft}>
              停止拆解
            </Button>
          ) : (
            <Button variant="ghost" disabled={busy} onClick={close}>
              取消
            </Button>
          )}
          <Button
            variant="primary"
            disabled={busy || offline || stale || (kind !== "through" && !value.trim())}
            onClick={submit}
          >
            {busy && <Loader2 size={13} className="animate-spin" />}
            {busy && kind === "draft" ? "正在拆解目标…" : confirm[kind]}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 pt-2">
        {offline ? (
          <p role="alert" className="text-warning-text">
            已断开连接，请在恢复连接后再保存。
          </p>
        ) : (
          stale && (
            <p role="alert" className="text-warning-text">
              团队已更新。可先复制输入的内容，再重新打开这一步。
            </p>
          )
        )}
        {step && (
          <p className="text-ink-2 leading-5 [overflow-wrap:anywhere]">
            <span className="mr-2 font-mono text-ink-muted text-sm">{step.key}</span>
            {step.task}
          </p>
        )}
        {kind === "answer" && (
          <p className="whitespace-pre-wrap rounded-lg bg-inset p-3 [overflow-wrap:anywhere]">
            {t?.detail.problem}
          </p>
        )}
        {kind !== "through" && (
          <Field
            label={
              kind === "draft" ? "希望团队交付什么？" : kind === "revise" ? "新的要求" : "你的回答"
            }
            hint={
              kind === "answer" ? "这条回答只交给当前步骤。保存后可自行选择何时继续。" : undefined
            }
          >
            <textarea
              rows={kind === "draft" ? 5 : 3}
              disabled={busy}
              className={inputClass}
              maxLength={kind === "draft" ? 4000 : kind === "revise" ? 1500 : 1200}
              placeholder={
                kind === "draft"
                  ? "写清目标、已知条件和交付形式，团队会先给你一张分工图。"
                  : kind === "revise"
                    ? "说明哪项条件变了，哪些要求仍需保留。"
                    : "填写缺少的事实，请勿输入密钥或密码。"
              }
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
          </Field>
        )}
        {kind === "draft" && (
          <>
            {!value && (
              <Button
                className="self-start"
                size="sm"
                variant="link"
                onClick={() => setValue(example)}
              >
                填入读书会示例
              </Button>
            )}
            <p className="rounded-lg bg-inset p-3 text-ink-2 text-sm leading-5">
              由 {model ?? "主管模型"}{" "}
              拆解目标并保存分工。你确认后才会执行。这里仅生成文字，需要操作文件或工具时请在对话里交代。
            </p>
          </>
        )}
        {t && keys && (kind === "through" || kind === "revise") && (
          <div className="flex flex-col gap-2 rounded-lg bg-inset p-3">
            <div className="font-medium text-ink-2">
              {kind === "through" ? `将运行 ${keys.length} 步` : `将更新 ${keys.length} 步`} · 保留{" "}
              {keep.length} 项已有交付
            </div>
            {t.steps
              .filter((s) => keys.includes(s.key))
              .map((s) => (
                <div key={s.key} className="flex items-start gap-2 text-sm">
                  <span className="shrink-0 font-mono text-ink-muted">{s.key}</span>
                  <span className="line-clamp-2 flex-1 [overflow-wrap:anywhere]">{s.task}</span>
                  {kind === "revise" && (
                    <Badge tone={s.key === step?.key ? "blue" : "gray"}>
                      {s.key === step?.key
                        ? "直接修改"
                        : s.needs.some((k) => keys.includes(k))
                          ? "依赖交付"
                          : "查阅过原文"}
                    </Badge>
                  )}
                </div>
              ))}
            {kind === "revise" && (
              <p className="text-sm text-warning-text leading-5">
                确认后，受影响步骤的旧交付、问题和补充回答将失效，其他分支保留。不会自动运行。
                {t.detail.review.length > 0 ? "涉及已尝试的工具操作，请先核实再决定是否重试。" : ""}
              </p>
            )}
            {kind === "through" && (
              <p className="text-ink-muted text-sm leading-5">
                只运行目标步骤和必要的前置步骤。遇到缺失信息时会停在对应步骤。
              </p>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
