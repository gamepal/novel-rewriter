import { existsSync, readFileSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import { describe, test, expect } from "vitest";
import { execSync } from "child_process";

const __dirname2 = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname2, "..");
const sidecar = resolve(root, "sidecar");

describe("T02: Sidecar configuration", () => {
  test("sidecar package.json has correct scripts", () => {
    const pkg = JSON.parse(
      readFileSync(resolve(sidecar, "package.json"), "utf-8")
    );
    expect(pkg.scripts.build).toBe("tsc");
    expect(pkg.scripts.dev).toContain("tsx");
    expect(pkg.scripts.test).toContain("jest");
  });

  test("sidecar tsconfig.json has strict mode enabled", () => {
    const tsconfig = JSON.parse(
      readFileSync(resolve(sidecar, "tsconfig.json"), "utf-8")
    );
    expect(tsconfig.compilerOptions.strict).toBe(true);
    expect(tsconfig.compilerOptions.target).toBe("ES2022");
  });

  test("sidecar jest.config.js exists and uses ts-jest", () => {
    expect(existsSync(resolve(sidecar, "jest.config.js"))).toBe(true);
    const content = readFileSync(resolve(sidecar, "jest.config.js"), "utf-8");
    expect(content).toContain("ts-jest");
  });

  test("sidecar entry point exists", () => {
    expect(existsSync(resolve(sidecar, "src/index.ts"))).toBe(true);
  });

  test("sidecar node_modules installed", () => {
    expect(existsSync(resolve(sidecar, "node_modules"))).toBe(true);
  });

  test("sidecar jest tests pass", () => {
    // execSync throws on non-zero exit code, so if it doesn't throw, tests passed
    execSync(
      'npx --node-options="--experimental-vm-modules" jest --config jest.config.js',
      { cwd: sidecar, encoding: "utf-8", timeout: 30000, stdio: "pipe" }
    );
  }, 30000);
});
