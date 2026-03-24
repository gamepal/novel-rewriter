import { readFileSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import { describe, test, expect } from "vitest";

const __dirname2 = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname2, "..");

describe("T04: Tauri permissions configuration", () => {
  test("capabilities/default.json has fs permissions", () => {
    const caps = JSON.parse(
      readFileSync(
        resolve(root, "src-tauri/capabilities/default.json"),
        "utf-8"
      )
    );
    expect(caps.permissions).toContain("fs:default");
    expect(caps.permissions).toContain("fs:allow-read-text-file");
    expect(caps.permissions).toContain("fs:allow-write-text-file");
  });

  test("capabilities/default.json has dialog permissions", () => {
    const caps = JSON.parse(
      readFileSync(
        resolve(root, "src-tauri/capabilities/default.json"),
        "utf-8"
      )
    );
    expect(caps.permissions).toContain("dialog:default");
    expect(caps.permissions).toContain("dialog:allow-open");
    expect(caps.permissions).toContain("dialog:allow-save");
  });

  test("capabilities/default.json has shell permissions for sidecar", () => {
    const caps = JSON.parse(
      readFileSync(
        resolve(root, "src-tauri/capabilities/default.json"),
        "utf-8"
      )
    );
    expect(caps.permissions).toContain("shell:default");
    expect(caps.permissions).toContain("shell:allow-execute");
    expect(caps.permissions).toContain("shell:allow-spawn");
  });

  test("Cargo.toml has required plugin dependencies", () => {
    const cargo = readFileSync(
      resolve(root, "src-tauri/Cargo.toml"),
      "utf-8"
    );
    expect(cargo).toContain("tauri-plugin-fs");
    expect(cargo).toContain("tauri-plugin-dialog");
    expect(cargo).toContain("tauri-plugin-shell");
  });

  test("lib.rs registers all plugins", () => {
    const lib = readFileSync(
      resolve(root, "src-tauri/src/lib.rs"),
      "utf-8"
    );
    expect(lib).toContain("tauri_plugin_fs::init()");
    expect(lib).toContain("tauri_plugin_dialog::init()");
    expect(lib).toContain("tauri_plugin_shell::init()");
  });

  test("package.json has Tauri plugin npm packages", () => {
    const pkg = JSON.parse(
      readFileSync(resolve(root, "package.json"), "utf-8")
    );
    expect(pkg.dependencies["@tauri-apps/plugin-fs"]).toBeDefined();
    expect(pkg.dependencies["@tauri-apps/plugin-dialog"]).toBeDefined();
    expect(pkg.dependencies["@tauri-apps/plugin-shell"]).toBeDefined();
  });
});
