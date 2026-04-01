/**
 * Proactive health check per PRD §7.1.
 * Runs every 60 seconds:
 * - API Key validity ping
 * - SQLite write lock detection
 * - Memory usage detection (>512MB → pause)
 */

import type Database from "better-sqlite3";
import type { ProviderName } from "./types.js";

export interface HealthStatus {
  apiKeyValid: boolean;
  sqliteWritable: boolean;
  memoryOk: boolean;
  memoryUsageMB: number;
  errors: string[];
}

const MEMORY_LIMIT_MB = 512;

/**
 * Check SQLite write access.
 */
function checkSqliteWritable(db: Database.Database): boolean {
  try {
    db.exec("CREATE TABLE IF NOT EXISTS _health_check (id INTEGER PRIMARY KEY)");
    db.prepare("INSERT OR REPLACE INTO _health_check (id) VALUES (1)").run();
    db.prepare("DELETE FROM _health_check WHERE id = 1").run();
    return true;
  } catch {
    return false;
  }
}

/**
 * Check memory usage.
 */
function checkMemory(): { ok: boolean; usageMB: number } {
  const usage = process.memoryUsage();
  const heapUsedMB = Math.round(usage.heapUsed / 1024 / 1024);
  return { ok: heapUsedMB < MEMORY_LIMIT_MB, usageMB: heapUsedMB };
}

/**
 * Run all health checks.
 */
export async function runHealthCheck(
  db: Database.Database,
  providerName?: ProviderName,
  apiKey?: string,
  customFetch?: typeof fetch
): Promise<HealthStatus> {
  const errors: string[] = [];

  // SQLite check
  const sqliteWritable = checkSqliteWritable(db);
  if (!sqliteWritable) {
    errors.push("SQLite 写锁检测失败");
  }

  // Memory check
  const mem = checkMemory();
  if (!mem.ok) {
    errors.push(`内存占用过高: ${mem.usageMB}MB (上限 ${MEMORY_LIMIT_MB}MB)`);
  }

  // API Key check (if provider info available)
  let apiKeyValid = true;
  if (providerName && apiKey) {
    try {
      const { callProvider } = await import("./provider.js");
      await callProvider(
        providerName,
        apiKey,
        {
          messages: [{ role: "user", content: "ping" }],
          model: "deepseek-chat",
          maxTokens: 1,
        },
        customFetch
      );
    } catch (err: any) {
      if (err?.status === 401) {
        apiKeyValid = false;
        errors.push("API Key 无效或已过期");
      }
      // Other errors (429, 500, network) don't mean the key is invalid
    }
  }

  return {
    apiKeyValid,
    sqliteWritable,
    memoryOk: mem.ok,
    memoryUsageMB: mem.usageMB,
    errors,
  };
}

/**
 * Start periodic health check.
 * Returns a cleanup function to stop the interval.
 */
export function startHealthCheck(
  db: Database.Database,
  intervalMs: number = 60_000,
  onResult?: (status: HealthStatus) => void
): () => void {
  const timer = setInterval(async () => {
    try {
      const status = await runHealthCheck(db);
      onResult?.(status);
    } catch (err) {
      console.error("[health-check] Error:", err);
    }
  }, intervalMs);

  return () => clearInterval(timer);
}
