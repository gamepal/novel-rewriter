/**
 * IT-08 API Key 不暴露
 */
import { describe, test, expect, afterEach } from "@jest/globals";
import { randomUUID } from "crypto";
import { createDatabase } from "../../src/db/index.js";
import { ConfigRepo, maskValue } from "../../src/db/config-repo.js";
import { unlinkSync, existsSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname2 = dirname(fileURLToPath(import.meta.url));
const cleanupPaths: string[] = [];

function tmpDb() {
  const p = resolve(__dirname2, `../../test-sec-${randomUUID()}.db`);
  cleanupPaths.push(p);
  return p;
}

afterEach(() => {
  for (const p of cleanupPaths) {
    for (const suffix of ["", "-wal", "-shm"]) {
      const f = p + suffix;
      if (existsSync(f)) unlinkSync(f);
    }
  }
  cleanupPaths.length = 0;
});

describe("IT-08 API Key 不暴露", () => {
  test("TC-IT-08-01 存储接口返回掩码", () => {
    const db = createDatabase(tmpDb());
    const configRepo = new ConfigRepo(db);

    configRepo.setProviderApiKey("deepseek", "sk-e61db081520f4670a54dfedd31e52217");
    const masked = configRepo.getProviderApiKeyMasked("deepseek");

    expect(masked).toBeDefined();
    expect(masked).not.toBe("sk-e61db081520f4670a54dfedd31e52217");
    expect(masked).toMatch(/^sk-\*{4}2217$/);
    db.close();
  });

  test("TC-IT-08-02 日志不含 API Key 明文", () => {
    const db = createDatabase(tmpDb());
    const configRepo = new ConfigRepo(db);
    const key = "sk-e61db081520f4670a54dfedd31e52217";

    configRepo.setProviderApiKey("deepseek", key);

    // Get all masked config - this is what would appear in logs/UI
    const allMasked = configRepo.getAllMasked();
    for (const [, value] of Object.entries(allMasked)) {
      expect(value).not.toBe(key);
      expect(value).not.toContain("e61db081520f4670a54dfedd31e52217");
    }

    // Raw DB value should be encrypted, not plaintext
    const rawRow = db
      .prepare("SELECT value FROM configs WHERE key = ?")
      .get("apiKey:deepseek") as { value: string } | undefined;
    expect(rawRow?.value).not.toBe(key);
    expect(rawRow?.value).toContain(":"); // iv:authTag:ciphertext format
    db.close();
  });

  test("TC-IT-08-03 不同供应商 Key 独立存储", () => {
    const db = createDatabase(tmpDb());
    const configRepo = new ConfigRepo(db);

    configRepo.setProviderApiKey("anthropic", "sk-ant-key-1234");
    configRepo.setProviderApiKey("deepseek", "sk-ds-key-5678");

    const antKey = configRepo.getProviderApiKey("anthropic");
    const dsKey = configRepo.getProviderApiKey("deepseek");

    expect(antKey).toBe("sk-ant-key-1234");
    expect(dsKey).toBe("sk-ds-key-5678");

    // They don't interfere
    expect(antKey).not.toBe(dsKey);
    db.close();
  });
});
