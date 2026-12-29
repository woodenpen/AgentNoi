import type { QQBotAction, QQBotState } from "@agentherd/host/api";
import { Check, Loader2, MessagesSquare, QrCode } from "lucide-react";
import { useEffect, useRef, useState } from "react";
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

function ManualSetup({
  busy,
  onSubmit,
  scan,
}: {
  busy: boolean;
  onSubmit: (action: QQBotAction) => void;
  scan: () => void;
}) {
  const id = useRef<HTMLInputElement>(null);
  const secret = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  return (
    <form
      className="flex flex-col gap-4 py-4"
      autoComplete="off"
      onSubmit={(event) => {
        event.preventDefault();
        const appId = id.current?.value.trim() ?? "";
        const appSecret = secret.current?.value.trim() ?? "";
        if (!/^\d{1,32}$/.test(appId) || !/^\S{1,512}$/.test(appSecret)) {
          setError("请填写数字 AppID 和有效的 AppSecret。");
          return;
        }
        if (secret.current) secret.current.value = "";
        onSubmit({ kind: "manual", appId, appSecret });
      }}
    >
      <p className="text-ink-2 leading-6">
        请填写为 AgentNoi 单独注册的机器人信息。两个助手同时在线时，请各用一个机器人。
      </p>
      <label className="flex flex-col gap-1.5 font-medium text-ink">
        AppID
        <input
          ref={id}
          required
          inputMode="numeric"
          maxLength={32}
          placeholder="机器人应用 ID"
          className="h-9 rounded-md border border-line bg-inset px-3 font-mono text-md"
        />
      </label>
      <label className="flex flex-col gap-1.5 font-medium text-ink">
        AppSecret
        <input
          ref={secret}
          required
          type="password"
          maxLength={512}
          spellCheck={false}
          autoComplete="new-password"
          placeholder="机器人密钥"
          className="h-9 rounded-md border border-line bg-inset px-3 font-mono text-md"
        />
      </label>
      {error && (
        <p className="text-danger-text text-sm" role="alert">
          {error}
        </p>
      )}
      <p className="text-ink-muted text-sm">
        私聊配对成功后才在本机保存密钥。请勿将密钥发送到聊天中。
      </p>
      <div className="flex items-center justify-end gap-2">
        <Button type="button" variant="secondary" disabled={busy} onClick={scan}>
          <QrCode size={13} />
          扫码绑定
        </Button>
        <Button type="submit" variant="primary" disabled={busy}>
          连接机器人
        </Button>
      </div>
    </form>
  );
}

export function QQBotSection() {
  const connected = useApp((s) => s.connected);
  const state = useApp((s) => s.qqBot);
  const [dialog, setDialog] = useState<"manual" | "setup" | undefined>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!connected) return;
    const previous = useApp.getState().qqBot;
    void call((host) => host.qqBot()).then((qqBot) => {
      if (qqBot && useApp.getState().qqBot === previous) useApp.setState({ qqBot });
    });
  }, [connected]);

  if (!state) return null;
  const { phase, bound, message } = state;
  const active = phase === "connected";
  const pending = !bound && (phase === "scanning" || phase === "pairing" || phase === "connecting");

  async function change(action: QQBotAction) {
    setBusy(true);
    await call((host) => host.qqBot(action));
    setBusy(false);
  }

  function manual() {
    if (!bound && dialog === "setup") void change("cancel");
    setDialog("manual");
  }

  function link(action: QQBotAction) {
    setDialog("setup");
    void change(action);
  }

  function close() {
    if (dialog === "setup" && !bound) void change("cancel");
    setDialog(undefined);
  }

  return (
    <Section title="QQ 机器人">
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
              ? `QQ Bot · ${state.appId}`
              : "绑定专属机器人，用 QQ 私聊交代任务、接收结果和回复提问。")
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
                <Button variant="secondary" disabled={busy} onClick={manual}>
                  手动填写
                </Button>
                <Button variant="primary" disabled={busy} onClick={() => link("scan")}>
                  <QrCode size={13} />
                  扫码绑定
                </Button>
              </>
            )
          }
        />
      </Group>
      {dialog === "manual" && (
        <Modal title="手动填写 QQ 机器人" onClose={close}>
          <ManualSetup busy={busy} scan={() => link("scan")} onSubmit={link} />
        </Modal>
      )}
      {dialog === "setup" && (
        <Modal
          title={
            phase === "scanning"
              ? "扫码绑定 QQ 机器人"
              : phase === "pairing"
                ? "验证 QQ 私聊"
                : "绑定 QQ 机器人"
          }
          onClose={close}
          footer={
            !bound && (phase === "scanning" || phase === "failed") ? (
              <>
                <Button variant="secondary" disabled={busy} onClick={() => link("scan")}>
                  <QrCode size={13} />
                  {phase === "scanning" ? "刷新二维码" : "重新扫码"}
                </Button>
                <Button variant="secondary" disabled={busy} onClick={manual}>
                  手动填写
                </Button>
              </>
            ) : undefined
          }
        >
          <div className="flex flex-col items-center gap-4 py-5 text-center" aria-live="polite">
            {phase === "scanning" && state.qrDataUrl ? (
              <>
                <img
                  src={state.qrDataUrl}
                  alt="QQ 绑定二维码"
                  className="h-56 w-56 rounded-lg border border-line bg-white p-2 [image-rendering:pixelated]"
                />
                <p className="font-medium text-ink">用手机 QQ 扫码，选择 AgentNoi 专属机器人</p>
                <p className="text-ink-muted text-sm">
                  二维码过期后会自动刷新。扫码后还需通过私聊确认身份。
                </p>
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
                  返回应用连接
                </Button>
              </>
            ) : (
              <>
                <Loader2 size={22} className="animate-spin text-ink-muted" />
                {phase === "scanning" ? "正在获取二维码…" : "正在连接 QQ…"}
              </>
            )}
          </div>
        </Modal>
      )}
    </Section>
  );
}
