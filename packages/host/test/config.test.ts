import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { serviceKey } from "@agentherd/herder";
import { describe, expect, it } from "vitest";
import {
  configPath,
  feishuSecrets,
  hostSecrets,
  readConfig,
  secretFile,
  secretsPath,
  writeConfig,
} from "../src/config.ts";

it("uses the host default for an unknown calendar locale without rewriting the settings", () => {
  const home = mkdtempSync(join(tmpdir(), "noi-locale-"));
  try {
    const raw = JSON.stringify({ locale: "zh", mode: "assist" });
    writeFileSync(configPath(home), raw);
    expect(readConfig(home)).toEqual({ mode: "assist" });
    expect(readFileSync(configPath(home), "utf8")).toBe(raw);
    writeConfig(home, { locale: "en" });
    expect(readConfig(home).locale).toBe("en");
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

describe("secretFile", () => {
  it("binds a local key file only to the built-in provider without copying it", () => {
    const home = mkdtempSync(join(tmpdir(), "noi-key-test-"));
    try {
      const path = join(home, "external");
      const marker = ["sk", "synthetic", "testing", "only"].join("-");
      writeFileSync(path, marker + "\r\n");
      const env = { NOI_DEEPSEEK_KEY_FILE: path };
      const secrets = hostSecrets(home, env);
      const service = {
        id: "cloud",
        name: "Model",
        kind: "builtin" as const,
        provider: "deepseek",
        models: ["deepseek-flash"],
      };
      expect(env).toEqual({});
      expect(serviceKey(service, secrets, {})).toBe(marker);
      expect(serviceKey({ ...service, provider: "other" }, secrets, {})).toBeUndefined();
      expect(
        serviceKey(
          { ...service, kind: "openai-compatible", baseUrl: "https://example.invalid" },
          secrets,
          {},
        ),
      ).toBeUndefined();
      expect(serviceKey({ ...service, auth: "subscription" }, secrets, {})).toBeUndefined();
      expect(secrets.get("model:cloud")).toBeUndefined();
      expect(JSON.stringify(secrets)).not.toContain(marker);
      expect(existsSync(secretsPath(home))).toBe(false);
      expect(existsSync(configPath(home))).toBe(false);
      for (const file of [home, "relative", join(home, "missing")]) {
        expect(hostSecrets(home, { NOI_DEEPSEEK_KEY_FILE: file }).builtinKey).toBeUndefined();
      }
      writeFileSync(path, marker + "\nextra");
      expect(hostSecrets(home, { NOI_DEEPSEEK_KEY_FILE: path }).builtinKey).toBeUndefined();
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  it("keeps secrets in secrets.json with mode 600, apart from config.json", async () => {
    const home = join(mkdtempSync(join(tmpdir(), "ah-")), "home");
    writeConfig(home, { mode: "assist" });
    const store = secretFile(home);
    expect(store.get("model:deepseek")).toBeUndefined();
    store.set("model:deepseek", "sk-1");
    await feishuSecrets(home).saveSecret("cli_x", "app-secret");
    expect(store.get("model:deepseek")).toBe("sk-1");
    expect(await feishuSecrets(home).getSecret("cli_x")).toBe("app-secret");
    if (process.platform !== "win32") {
      expect(statSync(secretsPath(home)).mode & 0o777).toBe(0o600);
      expect(statSync(home).mode & 0o777).toBe(0o700);
    }
    expect(readFileSync(configPath(home), "utf8")).not.toContain("sk-1");
    store.delete("model:deepseek");
    expect(store.get("model:deepseek")).toBeUndefined();
    expect(JSON.parse(readFileSync(secretsPath(home), "utf8"))).toEqual({
      "feishu:cli_x": "app-secret",
    });
  });

  it("says how to fix a missing App Secret", async () => {
    const home = mkdtempSync(join(tmpdir(), "ah-"));
    await expect(feishuSecrets(home).getSecret("cli_y")).rejects.toThrow(
      'no App Secret for cli_y; run "agentherd setup feishu"',
    );
  });
});
