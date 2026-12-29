// The desktop owns the conversation. QQ follows new deliveries and can be paused independently.
import { createHash } from "node:crypto";
import { QQChannel, type QQCredentials, type QQGateway, scanQQ } from "@agentherd/channel-qqbot";
import type { SecretStore } from "@agentherd/core";
import type { InboundSink, MessageRef, View } from "@agentherd/protocol";
import QRCode from "qrcode";
import type { QQBotAction, QQBotState } from "./api.ts";
import { type CliConfig, readConfig, writeConfig } from "./config.ts";

type Saved = NonNullable<CliConfig["qqBot"]>;
type Source = Saved["source"];

export interface QQOptions {
  home: string;
  secrets: SecretStore;
  changed: (state: QQBotState) => void;
  gateway?: (credentials: QQCredentials) => QQGateway;
  scan?: typeof scanQQ;
}

/** Identify an app without copying its login or reading any other client's profile. */
export function qqAppFingerprint(id: string): string {
  return createHash("sha256")
    .update(
      `qqbot:${String(id)
        .trim()
        .replace(/^0+(?=\d)/, "")}`,
    )
    .digest("hex");
}

function dedicated(source: unknown): source is Source {
  return source === "scan" || source === "manual";
}

const idle: QQBotState = { phase: "idle", bound: false };

export class QQLink {
  private readonly opts: QQOptions;
  private state: QQBotState = idle;
  private sink: InboundSink | undefined;
  private run: AbortController | undefined;
  private channel: QQChannel | undefined;
  private readonly refs = new Map<string, MessageRef>();
  private pending = Promise.resolve();

  constructor(opts: QQOptions) {
    this.opts = opts;
  }

  /** Snapshot before waiting on another transport, so a new pairing cannot receive old work. */
  get session(): AbortSignal | undefined {
    return this.state.phase === "connected" ? this.run?.signal : undefined;
  }

  start(sink: InboundSink): void {
    this.sink = sink;
    const { qqBot: saved, ...config } = readConfig(this.opts.home);
    if (!saved) return;
    // A previously shared bot belongs to its original client. Never resume or import it.
    if (!dedicated(saved.source)) {
      const id = saved.binding?.data?.appId;
      if (id)
        config.qqReservedApps = [
          ...new Set([...(config.qqReservedApps ?? []), qqAppFingerprint(id)]),
        ];
      writeConfig(this.opts.home, config);
      this.set(idle);
      return;
    }
    if (saved.paused) this.set({ ...this.summary(saved), phase: "paused" });
    else this.connect(saved.source, saved);
  }

  stop(): void {
    this.sink = undefined;
    this.close();
    this.set(idle);
  }

  private close(): void {
    this.run?.abort();
    this.run = undefined;
    void this.channel?.stop();
    this.channel = undefined;
    this.refs.clear();
    this.pending = Promise.resolve();
  }

  private set(state: QQBotState): void {
    this.state = state;
    this.opts.changed(state);
  }

  private summary(saved: Saved): QQBotState {
    return {
      phase: "connecting",
      bound: true,
      source: saved.source,
      appId: saved.binding.data.appId ?? "",
    };
  }

  control(action?: QQBotAction): QQBotState {
    if (!action) return this.state;
    const { qqBot: saved, ...config } = readConfig(this.opts.home);
    if (action === "disconnect") {
      this.close();
      writeConfig(this.opts.home, config);
      this.set(idle);
      if (saved && dedicated(saved.source))
        this.opts.secrets.delete(`qqbot:${saved.binding.data.appId}`);
    } else if (action === "cancel" && !saved) {
      this.close();
      this.set(idle);
    } else if (action === "pause" && saved) {
      writeConfig(this.opts.home, { ...config, qqBot: { ...saved, paused: true } });
      this.close();
      this.set({ ...this.summary(saved), phase: "paused" });
    } else if (action === "resume" && saved && dedicated(saved.source) && this.sink) {
      writeConfig(this.opts.home, { ...config, qqBot: { ...saved, paused: false } });
      this.connect(saved.source, saved);
    } else if (action === "scan" && !saved && this.sink) {
      this.connect("scan");
    } else if (typeof action === "object" && action.kind === "manual" && !saved && this.sink) {
      const appId = typeof action.appId === "string" ? action.appId.trim() : "";
      const appSecret = typeof action.appSecret === "string" ? action.appSecret.trim() : "";
      if (
        !/^\d{1,32}$/.test(appId) ||
        !/^\S{1,512}$/.test(appSecret) ||
        appSecret.startsWith("${")
      ) {
        this.close();
        this.set({
          phase: "failed",
          bound: false,
          source: "manual",
          message: "请填写数字 AppID 和有效的 AppSecret。",
        });
      } else {
        this.connect("manual", undefined, { appId, appSecret });
      }
    }
    return this.state;
  }

  private connect(source: Source, saved?: Saved, entered?: QQCredentials): void {
    this.close();
    const run = new AbortController();
    this.run = run;
    let base: QQBotState = saved
      ? this.summary(saved)
      : { phase: "connecting", source, bound: false };
    this.set(base);
    const fail = (message: string) => {
      if (run.signal.aborted) return;
      this.close();
      this.set({ ...base, phase: "failed", message });
    };
    const open = async () => {
      const account = entered ?? (await this.credentials(source, run.signal, saved));
      if (run.signal.aborted) return;
      if (!account || (saved && saved.binding.data.appId !== account.appId)) {
        fail("找不到本机的机器人凭据，请解除绑定后重新连接。");
        return;
      }
      if (readConfig(this.opts.home).qqReservedApps?.includes(qqAppFingerprint(account.appId))) {
        fail("这个机器人已留给其他应用。请为 AgentNoi 选择另一个机器人。");
        return;
      }
      this.set({ ...base, appId: account.appId });
      const channel = new QQChannel(
        account,
        (state) => {
          if (run.signal.aborted) return;
          if (state === "failed") {
            fail("QQ 连接中断，请检查网络和机器人凭据后重试。");
            return;
          }
          this.set({ ...base, phase: state === "online" ? "connected" : "connecting" });
        },
        this.opts.gateway?.(account),
      );
      this.channel = channel;
      let binding = saved?.binding;
      if (!binding) {
        binding = await channel.setup({
          showQrCode: () => {},
          showStatus: (code) => {
            if (!run.signal.aborted)
              this.set({ ...base, phase: "pairing", appId: account.appId, code });
          },
        });
        if (run.signal.aborted) return;
        const paired = { binding, source };
        this.opts.secrets.set(`qqbot:${account.appId}`, account.appSecret);
        try {
          writeConfig(this.opts.home, { ...readConfig(this.opts.home), qqBot: paired });
        } catch (error) {
          this.opts.secrets.delete(`qqbot:${account.appId}`);
          throw error;
        }
        base = this.summary(paired);
      }
      const owner = binding.ownerId;
      await channel.start(binding, (input) => {
        if (run.signal.aborted || input.from !== owner) return;
        return this.sink?.(input);
      });
    };
    void open().catch(() =>
      fail(
        this.state.phase === "pairing"
          ? "配对已过期或中断，请重新连接并发送新的配对码。"
          : "无法连接 QQ，请检查网络和机器人配置后重试。",
      ),
    );
  }

  private async credentials(
    source: Source,
    signal: AbortSignal,
    saved?: Saved,
  ): Promise<QQCredentials | undefined> {
    if (saved) {
      const appId = saved.binding.data.appId;
      const appSecret = this.opts.secrets.get(`qqbot:${appId}`);
      return appId && appSecret ? { appId, appSecret } : undefined;
    }
    if (source !== "scan") return undefined;
    const scanning: QQBotState = { phase: "scanning", bound: false, source };
    this.set(scanning);
    let version = 0;
    const show = (url: string | undefined) => {
      if (signal.aborted) return;
      const id = ++version;
      this.set(scanning);
      if (!url) return;
      void QRCode.toDataURL(url, { width: 320, margin: 2 })
        .then((qrDataUrl) => {
          if (!signal.aborted && id === version && this.state.phase === "scanning")
            this.set({ ...scanning, qrDataUrl });
        })
        .catch(() => {});
    };
    return (this.opts.scan ?? scanQQ)(show, signal);
  }

  /** Copy new views in order. A failed phone delivery cannot stall the local inbox. */
  deliver(ref: MessageRef, view: View, update = false): void {
    const channel = this.channel;
    if (!channel || this.state.phase !== "connected" || (update && view.kind === "board")) return;
    const key = `${ref.channelId}:${ref.id}`;
    this.pending = this.pending
      .then(async () => {
        if (channel !== this.channel) return;
        if (update) {
          const delivered = this.refs.get(key);
          if (!delivered) return;
          await channel.update(delivered, view);
        } else {
          const sent = await channel.send(view);
          if (channel !== this.channel) return;
          this.refs.set(key, sent);
          if (this.refs.size > 512) this.refs.delete(this.refs.keys().next().value ?? "");
        }
        if (channel === this.channel && this.state.message) {
          const { message, ...ok } = this.state;
          this.set(ok);
        }
      })
      .catch(() => {
        if (channel === this.channel && this.state.phase === "connected")
          this.set({
            ...this.state,
            message: "有消息未送达 QQ。可回到桌面查看完整结果，或在私聊中查询进度。",
          });
      });
  }
}
