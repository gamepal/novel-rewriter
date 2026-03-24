import { existsSync, readFileSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import { describe, test, expect } from "vitest";

const __dirname2 = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname2, "..");

describe("T03: Frontend layout configuration", () => {
  test("Zustand store exists", () => {
    expect(existsSync(resolve(root, "src/store/useAppStore.ts"))).toBe(true);
  });

  test("Zustand store exports useAppStore with correct interface", () => {
    const content = readFileSync(
      resolve(root, "src/store/useAppStore.ts"),
      "utf-8"
    );
    expect(content).toContain("currentStep");
    expect(content).toContain("settingsOpen");
    expect(content).toContain("setStep");
    expect(content).toContain("openSettings");
    expect(content).toContain("closeSettings");
  });

  test("Step pages exist (Step1Import, Step2Process, Step3Export)", () => {
    expect(existsSync(resolve(root, "src/pages/Step1Import.tsx"))).toBe(true);
    expect(existsSync(resolve(root, "src/pages/Step2Process.tsx"))).toBe(true);
    expect(existsSync(resolve(root, "src/pages/Step3Export.tsx"))).toBe(true);
  });

  test("Settings page exists", () => {
    expect(existsSync(resolve(root, "src/pages/Settings.tsx"))).toBe(true);
  });

  test("StepIndicator component exists with 3 steps", () => {
    const content = readFileSync(
      resolve(root, "src/components/StepIndicator.tsx"),
      "utf-8"
    );
    expect(content).toContain("导入 & 配置");
    expect(content).toContain("改写处理");
    expect(content).toContain("导出");
  });

  test("App.tsx uses Zustand store and renders layout", () => {
    const content = readFileSync(resolve(root, "src/App.tsx"), "utf-8");
    expect(content).toContain("useAppStore");
    expect(content).toContain("StepIndicator");
    expect(content).toContain("Settings");
    expect(content).toContain("墨工坊");
    expect(content).toContain("系统设置");
  });

  test("package.json has zustand dependency", () => {
    const pkg = JSON.parse(
      readFileSync(resolve(root, "package.json"), "utf-8")
    );
    expect(pkg.dependencies["zustand"]).toBeDefined();
  });

  test("Step type is 1 | 2 | 3", () => {
    const content = readFileSync(
      resolve(root, "src/store/useAppStore.ts"),
      "utf-8"
    );
    expect(content).toContain("Step = 1 | 2 | 3");
  });
});
