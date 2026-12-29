import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FakeChannel } from "@agentherd/channel-fake";
import type { QQGateway } from "@agentherd/channel-qqbot";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readConfig, secretFile } from "../src/config.ts";
import { Host, type HostOptions } from "../src/host.ts";
import { DESKTOP_BINDING, DesktopChannel, PetFeed } from "../src/pet.ts";
import { QQLink, qqAppFingerprint } from "../src/qqbot.ts";

class Gateway implements QQGateway {
  events!: Parameters<QQGateway["run"]>[0];
  sent: { owner: string; text: string; replyTo: string | undefined }[] = [];
  stopped = false;
  refuse = false;

  run(events: Parameters<QQGateway["run"]>[0]): Promise<void> {
    this.events = events;
    events.online(true);
    return new Promise(() => {});
  }
  stop() {
    this.stopped = true;
  }
  async send(owner: string, text: string, replyTo?: string) {
    if (this.refuse) throw new Error("sensitive transport detail");
    this.sent.push({ owner, text, replyTo });
    return String(this.sent.length);
  }
  say(content: string, messageId: string, senderId = "owner") {
    return this.events.message({ kind: "c2c", content, messageId, senderId });
  }
}

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const marker = "synthetic-credential";
const manual = { kind: "manual", appId: "123456", appSecret: marker } as const;
function fixture() {
  const home = mkdtempSync(join(tmpdir(), "noi-qq-"));
  cleanups.push(async () => rmSync(home, { recursive: true, force: true }));
  const desktop = join(home, ".dsh", "profiles", "desktop");
  mkdirSync(desktop, { recursive: true });
  const file = join(desktop, "cordis.patch.yml");
  const yaml = `- id: im-qqbot\n  config:\n    appId: "demo"\n    appSecret: "${marker}"\n`;
  writeFileSync(file, yaml);
  const gateways: Gateway[] = [];
  const gateway = () => {
    const bot = new Gateway();
    gateways.push(bot);
    return bot;
  };
  const secrets = secretFile(home);
  const create = async (qq?: HostOptions["qq"]) => {
    const host = new Host({
      home,
      userHome: home,
      env: {},
      secrets,
      profiles: () => [],
      createChannel: () => new FakeChannel(),
      qq: { gateway, ...qq },
    });
    cleanups.push(() => host.stop());
    await host.start();
    return host;
  };
  function current() {
    const bot = gateways.at(-1);
    if (!bot) throw new Error("Expected a live gateway");
    return bot;
  }
  return { home, file, yaml, secrets, gateway, gateways, current, create };
}

async function proof(host: Host): Promise<string> {
  await vi.waitFor(() => expect(host.qqBot().phase).toBe("pairing"));
  const code = host.qqBot().code;
  if (!code) throw new Error("Missing pairing proof");
  return code;
}

describe("E2E-NOI-QQBOT", () => {
  it("shares the owner's local tree and sends a new notice outside the QQ reply", async () => {
    const f = fixture();
    const host = await f.create();
    host.qqBot(manual);
    const code = await proof(host);
    const bot = f.current();
    await bot.say(code, "pair");
    await vi.waitFor(() => expect(host.qqBot().phase).toBe("connected"));
    await bot.say("/team tree remind 5s Private test", "other", "visitor");
    await bot.say("/team tree remind 5s Check the list", "set");
    await vi.waitFor(() => expect(bot.sent.at(-1)?.replyTo).toBe("set"));
    expect(host.treeView().rules).toMatchObject([{ kind: "remind", note: "Check the list" }]);
    expect(host.treeView({ op: "pause" }).rules[0]?.intent).toBe("paused");
    expect(host.treeView({ op: "resume" }).paused).toBe(false);
    await host.petSay("/team tree why");
    expect(JSON.stringify(host.pet())).toContain("Check the list");
    expect(JSON.stringify(host.pet())).not.toContain("Private test");
    await vi.waitFor(
      () => {
        const notices = bot.sent.filter((s) => s.text.startsWith("提醒 · "));
        expect(notices).toEqual([
          { owner: "owner", text: "提醒 · Check the list", replyTo: undefined },
        ]);
      },
      { timeout: 8500 },
    );
    expect(readFileSync(f.file, "utf8")).toBe(f.yaml);
  }, 15000);

  it("pairs a dedicated bot manually, pauses, restores the owner and unlinks independently", async () => {
    const t = fixture();
    const host = await t.create();
    expect(host.qqBot().phase).toBe("idle");
    expect(t.gateways).toHaveLength(0);
    await host.petSay("/help");
    host.qqBot(manual);
    const code = await proof(host);
    const first = t.current();
    expect(readConfig(t.home).qqBot).toBeUndefined();
    expect(t.secrets.get("qqbot:123456")).toBeUndefined();
    expect(JSON.stringify(host.qqBot())).not.toContain(marker);
    await first.say("status", "unpaired");
    expect(first.sent).toEqual([]);
    await first.say(code, "proof");
    await vi.waitFor(() => expect(host.qqBot().phase).toBe("connected"));
    expect(host.qqBot()).toMatchObject({ phase: "connected", bound: true, source: "manual" });
    expect(t.secrets.get("qqbot:123456")).toBe(marker);
    expect(JSON.stringify(readConfig(t.home))).not.toContain(marker);
    expect(JSON.stringify(host.pet())).not.toContain(code);
    expect(first.sent).toHaveLength(1);
    await first.say("status", "query");
    await vi.waitFor(() =>
      expect(first.sent.at(-1)).toMatchObject({
        owner: "owner",
        text: "当前没有任务。",
        replyTo: "query",
      }),
    );
    expect(
      host
        .pet()
        .cards.some(
          (card) => card.owner && card.view.kind === "text" && card.view.text === "status",
        ),
    ).toBe(true);
    host.setupFeishu();
    await vi.waitFor(() => expect(host.status().channel.connected).toBe(true));
    expect(host.qqBot("pause").phase).toBe("paused");
    expect(first.stopped).toBe(true);
    await first.say("status", "late");
    expect(first.sent).toHaveLength(2);
    expect(host.status().channel.connected).toBe(true);
    await host.stop();
    const restarted = await t.create();
    expect(restarted.qqBot().phase).toBe("paused");
    expect(t.gateways).toHaveLength(1);
    restarted.qqBot("resume");
    await vi.waitFor(() => expect(restarted.qqBot().phase).toBe("connected"));
    const second = t.current();
    await second.say("/team list", "query", "stranger");
    expect(second.sent).toEqual([]);
    await second.say("/team list", "query");
    await vi.waitFor(() => expect(second.sent[0]?.replyTo).toBe("query"));
    expect(restarted.qqBot("disconnect").phase).toBe("idle");
    expect(t.secrets.get("qqbot:123456")).toBeUndefined();
    expect(readConfig(t.home).qqBot).toBeUndefined();
    expect(restarted.status().channel.connected).toBe(true);
    expect(readFileSync(t.file, "utf8")).toBe(t.yaml);
    expect((await restarted.petSay("status")).connected).toBe(true);
  });

  it("stores scanned secrets only after proof, reconnects, and keeps the desktop working on send failure", async () => {
    const t = fixture();
    const host = await t.create({
      scan: async () => ({ appId: "demo", appSecret: marker, userOpenid: "owner" }),
    });
    host.qqBot("scan");
    const code = await proof(host);
    const bot = t.current();
    await bot.say(code, "bad", "other");
    expect(host.qqBot().phase).toBe("pairing");
    expect(t.secrets.get("qqbot:demo")).toBeUndefined();
    await bot.say(code, "ok");
    await vi.waitFor(() => expect(host.qqBot().phase).toBe("connected"));
    expect(t.secrets.get("qqbot:demo")).toBe(marker);
    expect(JSON.stringify(readConfig(t.home))).not.toContain(marker);
    await host.stop();
    const restarted = await t.create();
    await vi.waitFor(() => expect(restarted.qqBot().phase).toBe("connected"));
    const next = t.current();
    next.refuse = true;
    await restarted.petSay("/team list");
    await vi.waitFor(() => expect(restarted.qqBot().message).toContain("未送达"));
    expect(JSON.stringify(restarted.qqBot())).not.toContain("sensitive");
    expect(restarted.pet().connected).toBe(true);
    next.refuse = false;
    await next.say("status", "new");
    await vi.waitFor(() => expect(next.sent.at(-1)?.text).toBe("当前没有任务。"));
    restarted.qqBot("disconnect");
    expect(t.secrets.get("qqbot:demo")).toBeUndefined();
    expect(next.stopped).toBe(true);
  });

  it("retires shared bindings before startup and blocks the original app on both setup paths", async () => {
    const t = fixture();
    writeFileSync(
      join(t.home, "config.json"),
      JSON.stringify({
        qqBot: {
          source: "dsh",
          binding: { channelId: "qqbot", ownerId: "owner", data: { appId: manual.appId } },
        },
      }),
    );
    const host = await t.create({ scan: async () => ({ appId: manual.appId, appSecret: marker }) });
    expect(host.qqBot().phase).toBe("idle");
    expect(readConfig(t.home).qqBot).toBeUndefined();
    expect(readConfig(t.home).qqReservedApps).toEqual([qqAppFingerprint(manual.appId)]);
    expect(host.qqBot("resume").phase).toBe("idle");
    expect(Reflect.apply(host.qqBot, host, ["dsh"])).toMatchObject({ phase: "idle" });
    expect(host.qqBot(manual).phase).toBe("failed");
    expect(host.qqBot().message).toContain("其他应用");
    expect(host.qqBot({ ...manual, appId: `0${manual.appId}` }).phase).toBe("failed");
    host.qqBot("scan");
    await vi.waitFor(() => expect(host.qqBot().phase).toBe("failed"));
    expect(t.gateways).toHaveLength(0);
    expect(t.secrets.get("qqbot:123456")).toBeUndefined();
    expect(readFileSync(t.file, "utf8")).toBe(t.yaml);
    host.qqBot({ ...manual, appId: "987654" });
    await proof(host);
    expect(t.gateways).toHaveLength(1);
    host.qqBot("cancel");
    expect(t.current().stopped).toBe(true);
    expect(t.secrets.get("qqbot:987654")).toBeUndefined();
  });

  it("rejects invalid manual input and retires old scans before refreshing or switching methods", async () => {
    const t = fixture();
    const finish: Array<() => void> = [];
    const signals: AbortSignal[] = [];
    const host = await t.create({
      scan: (show, signal) =>
        new Promise((resolve) => {
          signals.push(signal);
          show(`https://example.test/scan/${signals.length}`);
          finish.push(() => resolve({ appId: "demo", appSecret: marker }));
        }),
    });
    expect(host.qqBot({ ...manual, appId: "bad" }).phase).toBe("failed");
    expect(host.qqBot({ ...manual, appSecret: " " }).phase).toBe("failed");
    host.qqBot("scan");
    await vi.waitFor(() => expect(host.qqBot().qrDataUrl).toMatch(/^data:image\/png/));
    const firstQr = host.qqBot().qrDataUrl;
    host.qqBot("scan");
    expect(signals[0]?.aborted).toBe(true);
    await vi.waitFor(() => expect(host.qqBot().qrDataUrl).toMatch(/^data:image\/png/));
    expect(host.qqBot().qrDataUrl).not.toBe(firstQr);
    host.qqBot(manual);
    expect(signals[1]?.aborted).toBe(true);
    for (const done of finish) done();
    await proof(host);
    expect(t.gateways).toHaveLength(1);
    expect(host.qqBot()).toMatchObject({ source: "manual", appId: manual.appId });
    host.qqBot("cancel");
    expect(host.qqBot().phase).toBe("idle");
    expect(JSON.stringify(host.qqBot())).not.toContain(marker);
    expect(readConfig(t.home).qqBot).toBeUndefined();
  });

  it("keeps receipt-only requests on the primary channel and rejects late companion events", async () => {
    const t = fixture();
    const link = new QQLink({
      home: t.home,
      secrets: t.secrets,
      gateway: t.gateway,
      changed() {},
    });
    const desktop = new DesktopChannel(new PetFeed({ changed() {} }), () => {}, undefined, link);
    const sink = vi.fn();
    await desktop.start(DESKTOP_BINDING, sink);
    link.control(manual);
    await vi.waitFor(() => expect(link.control().code).toBeTruthy());
    const bot = t.current();
    const code = link.control().code;
    if (!code) throw new Error("Missing pairing proof");
    await bot.say(code, "bind");
    await vi.waitFor(() => expect(link.control().phase).toBe("connected"));
    await expect(
      desktop.send({ kind: "text", text: "restricted" }, "paired-owner"),
    ).rejects.toThrow();
    const primary = new FakeChannel();
    await desktop.connect(primary, { channelId: primary.id, ownerId: "other-id", data: {} });
    const card = await desktop.send({ kind: "text", text: "restricted" }, "paired-owner");
    await desktop.update(card, { kind: "text", text: "restricted update" });
    await bot.say("status", "message");
    expect(sink).toHaveBeenCalledWith(
      expect.objectContaining({ from: DESKTOP_BINDING.ownerId }),
      "companion",
    );
    expect(bot.sent).toHaveLength(1);
    link.control("disconnect");
    await bot.say("late", "late");
    expect(sink).toHaveBeenCalledOnce();
    await desktop.stop();
  });
});
