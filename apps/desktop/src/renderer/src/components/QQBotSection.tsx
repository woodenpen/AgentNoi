import type { QQBotAction, QQBotState } from "@agentherd/host/api";
import { Check, Loader2, MessagesSquare, QrCode } from "lucide-react";
import { useEffect, useState } from "react";
import { call, useApp } from "../store";
import { Modal } from "./Modal";
import { Button, Group, IconTile, Row, Section } from "./ui";

const labels: Record<QQBotState["phase"], string> = {
  idle: "用 QQ 私聊助手",
  scanning: "等待 QQ 扫码",
  connecting: "正在连接 QQ",
  pairing: "等待私聊确认",
  connected: "已连接 QQ 机器人",
  paused: "已暂停 QQ 接收",
  failed: "QQ 连接失败",
};

export function QQBotSection() {
  const connected = useApp((s) => s.connected);
  const state = useApp((s) => s.qqBot);
  const [dialog, setDialog] = useState<"dsh" | "setup" | undefined>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!connected) return;
    const previous = useApp.getState().qqBot;
    void call((host) => host.qqBot()).then((qqBot) => {
      if (qqBot && useApp.getState().qqBot === previous) useApp.setState({ qqBot });
    });
  }, [connected]);

  if (!state) return null;
  const { phase, bound, message, source } = state;
  const active = phase === "connected";
  const pending = !bound && (phase === "scanning" || phase === "pairing" || phase === "connecting");

  async function change(action: QQBotAction) {
    setBusy(true);
    await call((host) => host.qqBot(action));
    setBusy(false);
  }

  function link(action: "scan" | "dsh") {
    setDialog("setup");
    void change(action);
  }

  function close() {
    if (dialog === "setup" && !bound) void change("cancel");
    setDialog(undefined);
  }

  return (
    <Section title="QQ 机器人 · 可选">
      <Group>
        <Row
          icon={
            <IconTile tone={active ? "green" : "blue"}>
              <MessagesSquare size={15} strokeWidth={1.75} />
            </IconTile>
          }
          title={labels[phase]}
          description={
            message ??
            (bound
              ? `${source === "dsh" ? "DSH 桌面版" : "QQ Bot"} · ${state.appId}`
              : "发送任务、查看结果，在私聊里回复助手的提问。")
          }
          trailing={
            bound ? (
              <>
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() =>
                    void change(phase === "paused" || phase === "failed" ? "resume" : "pause")
                  }
                >
                  {phase === "paused" ? "恢复连接" : phase === "failed" ? "重新连接" : "暂停接收"}
                </Button>
                <Button variant="ghost" disabled={busy} onClick={() => void change("disconnect")}>
                  解除绑定
                </Button>
              </>
            ) : pending ? (
              <Button variant="secondary" onClick={() => setDialog("setup")}>
                继续绑定
              </Button>
            ) : (
              <>
                <Button variant="secondary" disabled={busy} onClick={() => setDialog("dsh")}>
                  复用 DSH
                </Button>
                <Button variant="primary" disabled={busy} onClick={() => link("scan")}>
                  <QrCode size={13} />
                  扫码绑定
                </Button>
              </>
            )
          }
        />
        {bound && source === "dsh" && (
          <Row
            description={
              phase === "paused"
                ? "现在可以在 DSH 中启用同一个机器人。恢复前请先暂停 DSH 的 QQ 插件。"
                : "要切回 DSH，请先在这里暂停接收，再启用 DSH 的 QQ 插件。"
            }
          />
        )}
      </Group>
      {dialog === "dsh" && (
        <Modal
          title="复用 DSH 的 QQ 机器人"
          description="先暂停 DSH 的 QQ 插件或退出 DSH，避免两个助手同时回复。"
          onClose={close}
          footer={
            <>
              <Button variant="ghost" onClick={close}>
                取消
              </Button>
              <Button variant="primary" onClick={() => link("dsh")}>
                已暂停，开始配对
              </Button>
            </>
          }
        >
          <p className="text-ink-2 leading-6">
            AgentNoi 以只读方式使用本机 DSH 桌面版的机器人凭据。配对成功后，只有你确认的 QQ
            账号能通过私聊操作助手。
          </p>
        </Modal>
      )}
      {dialog === "setup" && (
        <Modal title="绑定 QQ 机器人" onClose={close}>
          <div className="flex flex-col items-center gap-4 py-5 text-center" aria-live="polite">
            {phase === "scanning" && state.qrDataUrl ? (
              <>
                <img
                  src={state.qrDataUrl}
                  alt="QQ 绑定二维码"
                  className="h-48 w-48 rounded-lg border border-line bg-paper p-2 [image-rendering:pixelated]"
                />
                <p>用手机 QQ 扫码，选择供 AgentNoi 使用的机器人。</p>
              </>
            ) : phase === "pairing" ? (
              <>
                <p>向机器人（应用 {state.appId}）私聊发送下方整行文字</p>
                <code className="selectable rounded-lg bg-inset px-5 py-3 font-semibold text-ink text-xl tracking-wider">
                  {state.code}
                </code>
                <p className="text-ink-muted text-sm">
                  配对码 5 分钟内有效。请勿发到群聊或转给他人。
                </p>
                <p className="text-ink-2 text-sm">
                  配对后，桌面助手的新回复、任务报告和普通确认请求也会发到这条私聊。
                </p>
              </>
            ) : active ? (
              <>
                <IconTile tone="green">
                  <Check size={17} />
                </IconTile>
                <p>已连接。试试在 QQ 私聊里发送「/team list」查看任务。</p>
                <Button onClick={close}>完成</Button>
              </>
            ) : phase === "failed" ? (
              <>
                <p className="text-danger-text">{message}</p>
                <Button variant="secondary" onClick={close}>
                  返回设置
                </Button>
              </>
            ) : (
              <>
                <Loader2 size={22} className="animate-spin text-ink-muted" />
                正在连接 QQ…
              </>
            )}
          </div>
        </Modal>
      )}
    </Section>
  );
}
