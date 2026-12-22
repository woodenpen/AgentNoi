import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes, randomInt } from "node:crypto";
import type {
  Channel,
  ChannelBinding,
  ChannelCapability,
  InboundSink,
  MessageRef,
  SetupUI,
  View,
} from "@agentherd/protocol";
import { ReplyLimiter } from "@tencent-connect/qqbot-nodejs/protocol";
import { type QQCredentials, type QQGateway, type QQMessage, qqGateway } from "./gateway.ts";
import { type QQChoice, qqParts, renderQQ } from "./text.ts";

export { type QQCredentials, type QQGateway, type QQMessage, scanQQ } from "./gateway.ts";

type Pairing = {
  code: string;
  expires: number;
  done: (binding: ChannelBinding) => void;
  fail: (error: Error) => void;
};

export type QQConnection = "online" | "reconnecting" | "failed";
export const QQ_PAIR_MS = 5 * 60_000;
const REPLY_WINDOW_MS = 5 * 60_000;

export class QQChannel implements Channel {
  readonly id = "qqbot";
  readonly capabilities: ChannelCapability[] = ["free-text"];
  private readonly gateway: QQGateway;
  private readonly credentials: QQCredentials;
  private readonly connection: (state: QQConnection) => void;
  private readonly seen = new Set<string>();
  private readonly reply = new AsyncLocalStorage<{ id: string; until: number }>();
  private readonly replies = new ReplyLimiter({ ttlMs: REPLY_WINDOW_MS, maxTrackedMessages: 512 });
  private readonly cards = new Map<string, { code: string; choices: QQChoice[] }>();
  private pairing: Pairing | undefined;
  private proofId: string | undefined;
  private sink: InboundSink | undefined;
  private owner: string | undefined;
  private running = false;
  private stopped = false;
  private online = false;

  constructor(
    credentials: QQCredentials,
    connection: (state: QQConnection) => void,
    gateway = qqGateway(credentials),
  ) {
    this.credentials = credentials;
    this.gateway = gateway;
    this.connection = connection;
  }

  /** A bot credential identifies the app. A short-lived private message proves the owner. */
  async setup(ui: SetupUI): Promise<ChannelBinding> {
    if (this.running || this.stopped) throw new Error("QQ pairing is unavailable");
    const code = `NOI ${randomInt(1_000_000_000, 10_000_000_000)}`;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      return await new Promise<ChannelBinding>((done, fail) => {
        this.pairing = { code, expires: Date.now() + QQ_PAIR_MS, done, fail };
        timeout = setTimeout(() => {
          fail(new Error("QQ pairing expired"));
          void this.stop();
        }, QQ_PAIR_MS);
        timeout.unref?.();
        this.open(() => ui.showStatus(code));
      });
    } finally {
      clearTimeout(timeout);
      this.pairing = undefined;
    }
  }

  async start(binding: ChannelBinding, sink: InboundSink): Promise<void> {
    if (
      this.stopped ||
      this.pairing ||
      !binding.ownerId ||
      binding.channelId !== this.id ||
      binding.data.appId !== this.credentials.appId ||
      (this.owner && this.owner !== binding.ownerId)
    )
      throw new Error("Invalid QQ binding");
    this.owner = binding.ownerId;
    this.sink = sink;
    if (!this.running) this.open();
    else if (this.online) {
      this.connection("online");
      if (this.proofId) {
        void this.gateway
          .send(binding.ownerId, "已连接 AgentNoi。发送 /team list 查看任务。", this.proofId)
          .catch(() => {});
        this.proofId = undefined;
      }
    }
  }

  private open(showCode?: () => void): void {
    this.running = true;
    const failed = () => {
      if (this.stopped) return;
      this.online = false;
      this.connection("failed");
      void this.stop();
    };
    void this.gateway
      .run({
        online: (ready) => {
          if (this.stopped) return;
          this.online = ready;
          if (this.pairing) {
            if (ready) showCode?.();
          } else if (this.sink) {
            this.connection(ready ? "online" : "reconnecting");
          }
        },
        message: (event) => this.receive(event),
      })
      .then(failed, failed);
  }

  async stop(): Promise<void> {
    if (this.stopped) return;
    this.stopped = true;
    this.online = false;
    this.sink = undefined;
    this.pairing?.fail(new Error("QQ pairing stopped"));
    this.cards.clear();
    this.gateway.stop();
  }

  private async receive({
    kind,
    senderId,
    messageId,
    content,
    attachments,
  }: QQMessage): Promise<void> {
    if (
      !this.online ||
      this.stopped ||
      kind !== "c2c" ||
      attachments?.length ||
      typeof senderId !== "string" ||
      !senderId.trim() ||
      typeof messageId !== "string" ||
      !messageId.trim() ||
      typeof content !== "string" ||
      !content.trim()
    )
      return;
    const text = content.trim();
    const pair = this.pairing;
    if (pair) {
      if (this.owner || Date.now() >= pair.expires || text !== pair.code) return;
      if (this.credentials.userOpenid && senderId !== this.credentials.userOpenid) return;
      this.owner = senderId;
      this.proofId = messageId;
      this.seen.add(messageId);
      pair.done({ channelId: this.id, ownerId: senderId, data: { appId: this.credentials.appId } });
      return;
    }
    if (
      !this.sink ||
      senderId !== this.owner ||
      this.seen.has(messageId) ||
      /^NOI\s+\d+$/i.test(text)
    )
      return;
    this.seen.add(messageId);
    if (this.seen.size > 1024) this.seen.delete(this.seen.values().next().value ?? "");
    const sink = this.sink;
    await this.reply.run({ id: messageId, until: Date.now() + REPLY_WINDOW_MS }, async () => {
      const selected = /^选\s+([a-f0-9]{8})\s+(\d+)$/i.exec(text);
      if (selected) {
        for (const [id, card] of this.cards) {
          if (card.code !== selected[1]?.toUpperCase()) continue;
          const choice = card.choices[Number(selected[2]) - 1];
          if (!choice) break;
          this.cards.delete(id);
          await sink({ kind: "action", from: senderId, ...choice });
          return;
        }
        await this.gateway.send(senderId, "选项已失效，请查看最新消息或在桌面确认。", messageId);
        return;
      }
      await sink({
        kind: "message",
        from: senderId,
        text,
        ref: { channelId: this.id, id: messageId },
      });
    });
  }

  async send(view: View, delivery?: "paired-owner"): Promise<MessageRef> {
    if (delivery === "paired-owner") throw new Error("This approval requires its original channel");
    const id = await this.deliver(view);
    return { channelId: this.id, id };
  }

  /** QQ plain text cannot edit a posted message. Invalidate the old choices before the next send. */
  async update(ref: MessageRef, view: View): Promise<void> {
    if (ref.channelId !== this.id) return;
    this.cards.delete(ref.id);
    await this.deliver(view, ref.id);
  }

  private async deliver(view: View, originalId?: string): Promise<string> {
    const owner = this.owner;
    if (!owner || !this.sink || !this.online) throw new Error("QQ is offline");
    const code = randomBytes(4).toString("hex").toUpperCase();
    const { text, choices } = renderQQ(view, code);
    const reply = this.reply.getStore();
    let id = originalId;
    for (const part of qqParts(text)) {
      if (!this.online || this.stopped) throw new Error("QQ is offline");
      const msgId =
        reply && reply.until > Date.now() && this.replies.checkLimit(reply.id).allowed
          ? reply.id
          : undefined;
      const sent = await this.gateway.send(owner, part, msgId);
      if (msgId) this.replies.record(msgId);
      id ??= sent;
    }
    if (!id || this.stopped) throw new Error("No QQ delivery receipt");
    if (choices.length) {
      this.cards.set(id, { code, choices });
      if (this.cards.size > 100) this.cards.delete(this.cards.keys().next().value ?? "");
    }
    return id;
  }

  async pin(): Promise<void> {
    // The owner can request a fresh board with "status".
  }
}
