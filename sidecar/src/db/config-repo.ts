import type Database from "better-sqlite3";
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "crypto";

/**
 * Check if a config key should be encrypted.
 * All keys starting with "apiKey" are considered sensitive.
 */
function isSensitive(key: string): boolean {
  return key === "apiKey" || key.startsWith("apiKey:") || key.startsWith("apiKey_");
}

const ALGORITHM = "aes-256-gcm";
const SALT = "ink-workshop-salt-v1"; // Fixed salt for key derivation

/**
 * Derive a 256-bit encryption key from a passphrase.
 * In production, the passphrase comes from Tauri's app data or OS keychain.
 * For local single-user use, we derive from a machine-specific secret.
 */
function deriveKey(passphrase: string): Buffer {
  return scryptSync(passphrase, SALT, 32);
}

function encrypt(plaintext: string, passphrase: string): string {
  const key = deriveKey(passphrase);
  const iv = randomBytes(16);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  let encrypted = cipher.update(plaintext, "utf8", "hex");
  encrypted += cipher.final("hex");
  const authTag = cipher.getAuthTag().toString("hex");
  // Format: iv:authTag:ciphertext
  return `${iv.toString("hex")}:${authTag}:${encrypted}`;
}

function decrypt(ciphertext: string, passphrase: string): string {
  const key = deriveKey(passphrase);
  const [ivHex, authTagHex, encrypted] = ciphertext.split(":");
  const iv = Buffer.from(ivHex, "hex");
  const authTag = Buffer.from(authTagHex, "hex");
  const decipher = createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);
  let decrypted = decipher.update(encrypted, "hex", "utf8");
  decrypted += decipher.final("utf8");
  return decrypted;
}

/**
 * Mask a sensitive value for display (e.g., "sk-abcdefgh1234" → "sk-****1234")
 */
export function maskValue(value: string): string {
  if (value.length <= 8) return "****";
  return value.slice(0, 3) + "****" + value.slice(-4);
}

export class ConfigRepo {
  private passphrase: string;

  constructor(
    private db: Database.Database,
    passphrase: string = "ink-workshop-default-key"
  ) {
    this.passphrase = passphrase;
  }

  get(key: string): string | undefined {
    const row = this.db
      .prepare("SELECT value FROM configs WHERE key = ?")
      .get(key) as { value: string } | undefined;
    if (!row) return undefined;
    if (isSensitive(key)) {
      try {
        return decrypt(row.value, this.passphrase);
      } catch {
        return undefined;
      }
    }
    return row.value;
  }

  /**
   * Get a masked version of a sensitive value for frontend display.
   * Returns undefined if key is not set.
   */
  getMasked(key: string): string | undefined {
    const value = this.get(key);
    if (!value) return undefined;
    if (isSensitive(key)) {
      return maskValue(value);
    }
    return value;
  }

  set(key: string, value: string): void {
    const storedValue = isSensitive(key)
      ? encrypt(value, this.passphrase)
      : value;
    this.db
      .prepare(
        "INSERT INTO configs (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
      )
      .run(key, storedValue);
  }

  delete(key: string): void {
    this.db.prepare("DELETE FROM configs WHERE key = ?").run(key);
  }

  has(key: string): boolean {
    const row = this.db
      .prepare("SELECT 1 FROM configs WHERE key = ?")
      .get(key);
    return row !== undefined;
  }

  /**
   * Get all config keys (does not return values for safety).
   */
  listKeys(): string[] {
    const rows = this.db
      .prepare("SELECT key FROM configs ORDER BY key")
      .all() as { key: string }[];
    return rows.map((r) => r.key);
  }

  /**
   * Get all configs as a map. Sensitive values are masked.
   */
  getAllMasked(): Record<string, string> {
    const rows = this.db
      .prepare("SELECT key, value FROM configs ORDER BY key")
      .all() as { key: string; value: string }[];
    const result: Record<string, string> = {};
    for (const row of rows) {
      if (isSensitive(row.key)) {
        try {
          const decrypted = decrypt(row.value, this.passphrase);
          result[row.key] = maskValue(decrypted);
        } catch {
          result[row.key] = "****（解密失败）";
        }
      } else {
        result[row.key] = row.value;
      }
    }
    return result;
  }

  /**
   * Store provider-specific API key.
   * Key format: "apiKey:{provider}" (e.g., "apiKey:anthropic")
   */
  setProviderApiKey(provider: string, apiKey: string): void {
    this.set(`apiKey:${provider}`, apiKey);
  }

  getProviderApiKey(provider: string): string | undefined {
    return this.get(`apiKey:${provider}`);
  }

  getProviderApiKeyMasked(provider: string): string | undefined {
    return this.getMasked(`apiKey:${provider}`);
  }
}
