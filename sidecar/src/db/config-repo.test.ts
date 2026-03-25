import { describe, test, expect, beforeEach, afterEach } from "@jest/globals";
import { createDatabase } from "./index.js";
import { ConfigRepo, maskValue } from "./config-repo.js";
import { unlinkSync, existsSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import { randomUUID } from "crypto";
import type Database from "better-sqlite3";

const __dirname2 = dirname(fileURLToPath(import.meta.url));

let dbPath: string;
let db: Database.Database;
let configRepo: ConfigRepo;

beforeEach(() => {
  dbPath = resolve(__dirname2, `../../test-${randomUUID()}.db`);
  db = createDatabase(dbPath);
  configRepo = new ConfigRepo(db, "test-passphrase");
});

afterEach(() => {
  db.close();
  for (const suffix of ["", "-wal", "-shm"]) {
    const f = dbPath + suffix;
    if (existsSync(f)) unlinkSync(f);
  }
});

describe("ConfigRepo", () => {
  test("set and get plain config", () => {
    configRepo.set("provider", "anthropic");
    expect(configRepo.get("provider")).toBe("anthropic");
  });

  test("set and get encrypted apiKey", () => {
    const apiKey = "sk-ant-api03-abcdefghijklmnop";
    configRepo.set("apiKey", apiKey);
    expect(configRepo.get("apiKey")).toBe(apiKey);

    // Raw DB value should NOT be the plaintext
    const raw = db
      .prepare("SELECT value FROM configs WHERE key = ?")
      .get("apiKey") as { value: string };
    expect(raw.value).not.toBe(apiKey);
    expect(raw.value).toContain(":"); // iv:authTag:ciphertext format
  });

  test("getMasked returns masked apiKey", () => {
    configRepo.set("apiKey", "sk-ant-api03-abcdefghijklmnop");
    const masked = configRepo.getMasked("apiKey");
    expect(masked).toContain("****");
    expect(masked).not.toContain("abcdefghijklmnop");
  });

  test("getMasked returns plain value for non-sensitive keys", () => {
    configRepo.set("provider", "openai");
    expect(configRepo.getMasked("provider")).toBe("openai");
  });

  test("provider-specific apiKey storage", () => {
    configRepo.setProviderApiKey("anthropic", "sk-ant-key-1234");
    configRepo.setProviderApiKey("openai", "sk-openai-key-5678");

    expect(configRepo.getProviderApiKey("anthropic")).toBe("sk-ant-key-1234");
    expect(configRepo.getProviderApiKey("openai")).toBe("sk-openai-key-5678");

    // Masked
    expect(configRepo.getProviderApiKeyMasked("anthropic")).toContain("****");
    expect(configRepo.getProviderApiKeyMasked("openai")).toContain("****");
  });

  test("overwrite existing config", () => {
    configRepo.set("model", "claude-3.5-sonnet");
    configRepo.set("model", "claude-opus-4");
    expect(configRepo.get("model")).toBe("claude-opus-4");
  });

  test("delete config", () => {
    configRepo.set("temp", "value");
    configRepo.delete("temp");
    expect(configRepo.get("temp")).toBeUndefined();
  });

  test("has returns correct boolean", () => {
    expect(configRepo.has("missing")).toBe(false);
    configRepo.set("exists", "yes");
    expect(configRepo.has("exists")).toBe(true);
  });

  test("listKeys", () => {
    configRepo.set("b_key", "val");
    configRepo.set("a_key", "val");
    configRepo.set("apiKey", "secret");
    const keys = configRepo.listKeys();
    expect(keys).toEqual(["a_key", "apiKey", "b_key"]);
  });

  test("getAllMasked masks sensitive values", () => {
    configRepo.set("provider", "anthropic");
    configRepo.set("apiKey", "sk-ant-api03-abcdefghijklmnop");
    configRepo.set("model", "claude-opus-4");

    const all = configRepo.getAllMasked();
    expect(all.provider).toBe("anthropic");
    expect(all.model).toBe("claude-opus-4");
    expect(all.apiKey).toContain("****");
    expect(all.apiKey).not.toContain("abcdefghijklmnop");
  });

  test("get returns undefined for non-existent key", () => {
    expect(configRepo.get("nonexistent")).toBeUndefined();
  });

  test("getMasked returns undefined for non-existent key", () => {
    expect(configRepo.getMasked("nonexistent")).toBeUndefined();
  });
});

describe("maskValue", () => {
  test("masks long strings", () => {
    expect(maskValue("sk-ant-api03-1234")).toBe("sk-****1234");
  });

  test("masks short strings", () => {
    expect(maskValue("short")).toBe("****");
  });

  test("masks exactly 8 char strings", () => {
    expect(maskValue("12345678")).toBe("****");
  });

  test("masks 9 char strings", () => {
    expect(maskValue("123456789")).toBe("123****6789");
  });
});
