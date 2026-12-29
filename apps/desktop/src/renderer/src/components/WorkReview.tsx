import type { WorkBoardAction } from "@agentherd/host/api";
import { Check, RotateCcw } from "lucide-react";
import { useState } from "react";
import { Modal } from "./Modal";
import { Button, Field, inputClass } from "./ui";
import type { Team } from "./workLayout";

export function WorkReview({
  team,
  busy,
  stale,
  offline,
  save,
  close,
}: {
  team: Team;
  busy: boolean;
  stale: boolean;
  offline: boolean;
  save: (action: WorkBoardAction) => Promise<void>;
  close: () => void;
}) {
  const d = team.detail,
    draft = d.draft;
  const previous = draft?.text ?? d.output ?? "";
  const [value, setValue] = useState(previous);
  const changed = value.trim() !== previous;
  const step = team.steps.find((s) => s.key === d.key);
  const affected = draft
    ? []
    : team.steps.filter((s) => s.key !== d.key && d.affected.includes(s.key));
  const invalid = affected.filter(
    (s) => s.state === "done" || s.reviewing || s.question || s.saved,
  );
  const submit = async () => {
    const target = { id: team.id, version: team.version, key: d.key, text: value.trim() };
    await save(draft ? { op: "accept", draft: draft.id, ...target } : { op: "correct", ...target });
  };
  return (
    <Modal
      wide
      title={draft ? "核对草稿" : "更正交付内容"}
      onClose={() => {
        if (!busy) close();
      }}
      footer={
        <>
          <Button
            variant="link"
            className="mr-auto"
            disabled={busy || !changed}
            onClick={() => setValue(previous)}
          >
            <RotateCcw size={13} />
            恢复原文
          </Button>
          <Button disabled={busy} variant="ghost" onClick={close}>
            取消
          </Button>
          <Button
            disabled={busy || stale || offline || !value.trim() || (!draft && !changed)}
            variant="primary"
            onClick={() => void submit()}
          >
            <Check size={14} />
            {draft ? "确认交付" : "确认更正"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1 leading-5 [overflow-wrap:anywhere]">
          <p className="font-medium">{step?.task}</p>
          <p className="text-ink-muted text-sm">交付要求 · {step?.deliverable}</p>
        </div>
        <Field
          label={draft ? "确认前可以直接修改正文" : "更正后的正文"}
          hint={`${value.length} / 12000 字 · 请勿填写密码或密钥`}
        >
          <textarea
            aria-label="核对交付正文"
            className={inputClass}
            rows={8}
            maxLength={12000}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            disabled={busy}
          />
        </Field>
        {changed && (
          <details className="text-ink-2 text-sm">
            <summary className="cursor-pointer">对照原文</summary>
            <p className="mt-2 max-h-32 overflow-auto whitespace-pre-wrap leading-5 [overflow-wrap:anywhere]">
              {previous}
            </p>
          </details>
        )}
        {invalid.length > 0 && (
          <div className="flex flex-col gap-1.5 rounded-md bg-warning-soft p-3 text-sm text-warning-text">
            <p className="font-medium">这 {invalid.length} 个下游步骤的旧结果和补充信息将失效</p>
            {invalid.map((s) => (
              <p className="truncate" key={s.key} title={s.task}>
                {s.key} · {s.task}
              </p>
            ))}
          </div>
        )}
        <div className="rounded-md bg-inset p-3 text-ink-2 text-sm leading-5">
          {draft ? "确认后，团队才会使用这份内容。" : "保存后会替换原文，并据此更新交接摘要。"}
          团队需要你手动继续。已经委托的交付后跟进会按约定检查新版。
        </div>
        {offline && (
          <p role="alert" className="text-warning-text">
            连接已断开，可继续编辑。恢复连接后再核对。
          </p>
        )}
        {stale && (
          <p role="alert" className="text-warning-text">
            团队已更新，请重新打开核对。
          </p>
        )}
      </div>
    </Modal>
  );
}
