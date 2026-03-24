import { existsSync, readFileSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import { describe, test, expect } from "vitest";

const __dirname2 = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname2, "..");

describe("T01: Project scaffold", () => {
  test("src-tauri directory exists with Cargo.toml", () => {
    expect(existsSync(resolve(root, "src-tauri/Cargo.toml"))).toBe(true);
  });

  test("src-tauri/tauri.conf.json exists with correct product name", () => {
    const conf = JSON.parse(
      readFileSync(resolve(root, "src-tauri/tauri.conf.json"), "utf-8")
    );
    expect(conf.productName).toBe("墨工坊");
  });

  test("React frontend src directory exists", () => {
    expect(existsSync(resolve(root, "src"))).toBe(true);
    expect(existsSync(resolve(root, "index.html"))).toBe(true);
    expect(existsSync(resolve(root, "vite.config.ts"))).toBe(true);
  });

  test("sidecar directory exists with package.json and entry", () => {
    expect(existsSync(resolve(root, "sidecar/package.json"))).toBe(true);
    expect(existsSync(resolve(root, "sidecar/src/index.ts"))).toBe(true);
    expect(existsSync(resolve(root, "sidecar/tsconfig.json"))).toBe(true);
    expect(existsSync(resolve(root, "sidecar/jest.config.js"))).toBe(true);
  });

  test("sidecar package.json has correct dependencies", () => {
    const pkg = JSON.parse(
      readFileSync(resolve(root, "sidecar/package.json"), "utf-8")
    );
    expect(pkg.dependencies["better-sqlite3"]).toBeDefined();
    expect(pkg.devDependencies["jest"]).toBeDefined();
    expect(pkg.devDependencies["ts-jest"]).toBeDefined();
    expect(pkg.devDependencies["typescript"]).toBeDefined();
  });

  test("root package.json has Tauri and React dependencies", () => {
    const pkg = JSON.parse(
      readFileSync(resolve(root, "package.json"), "utf-8")
    );
    expect(pkg.dependencies["react"]).toBeDefined();
    expect(pkg.dependencies["react-dom"]).toBeDefined();
    expect(pkg.dependencies["@tauri-apps/api"]).toBeDefined();
    expect(pkg.devDependencies["@tauri-apps/cli"]).toBeDefined();
  });

  test("tests directory exists", () => {
    expect(existsSync(resolve(root, "tests"))).toBe(true);
  });
});
