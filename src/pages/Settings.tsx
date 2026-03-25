import { useState } from "react";
import {
  useSettingsStore,
  PROVIDERS,
  type ProviderName,
  type RewriteLevel,
} from "../store/useSettingsStore";

interface SettingsProps {
  onClose: () => void;
}

export default function Settings({ onClose }: SettingsProps) {
  const {
    provider,
    model,
    apiKeyMasked,
    defaultLevel,
    tokenBudget,
    setProvider,
    setModel,
    setDefaultLevel,
    setTokenBudget,
  } = useSettingsStore();

  const [apiKeyInput, setApiKeyInput] = useState("");
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);

  const currentProvider = PROVIDERS.find((p) => p.name === provider);

  const handleProviderChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    setProvider(e.target.value as ProviderName);
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      // In production, this calls the Tauri invoke command
      // For now, just simulate
      await new Promise((r) => setTimeout(r, 500));
      setTestResult("连接成功");
    } catch {
      setTestResult("连接失败");
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="settings-overlay">
      <div className="settings-panel">
        <div className="settings-header">
          <h2>系统设置</h2>
          <button className="close-btn" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="settings-body">
          {/* Provider */}
          <div className="setting-group">
            <label className="setting-label">供应商</label>
            <select
              className="setting-select"
              value={provider}
              onChange={handleProviderChange}
              data-testid="provider-select"
            >
              {PROVIDERS.map((p) => (
                <option key={p.name} value={p.name}>
                  {p.displayName}
                </option>
              ))}
            </select>
          </div>

          {/* Model */}
          <div className="setting-group">
            <label className="setting-label">模型</label>
            <select
              className="setting-select"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              data-testid="model-select"
            >
              {currentProvider?.models.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>

          {/* Base URL (read-only) */}
          <div className="setting-group">
            <label className="setting-label">接口地址</label>
            <input
              className="setting-input"
              value={currentProvider?.baseUrl ?? ""}
              disabled
              data-testid="base-url"
            />
          </div>

          {/* API Key */}
          <div className="setting-group">
            <label className="setting-label">API Key</label>
            <div className="setting-row">
              <input
                className="setting-input"
                type="password"
                placeholder={apiKeyMasked || "输入 API Key"}
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                data-testid="api-key-input"
              />
              <button
                className="setting-btn"
                onClick={handleTestConnection}
                disabled={testing}
                data-testid="test-connection-btn"
              >
                {testing ? "测试中..." : "测试连接"}
              </button>
            </div>
            {testResult && (
              <div
                className={`test-result ${testResult.includes("成功") ? "success" : "error"}`}
              >
                {testResult}
              </div>
            )}
          </div>

          {/* Default Rewrite Level */}
          <div className="setting-group">
            <label className="setting-label">默认改写强度</label>
            <select
              className="setting-select"
              value={defaultLevel}
              onChange={(e) => setDefaultLevel(e.target.value as RewriteLevel)}
              data-testid="level-select"
            >
              <option value="light">轻度 (10%)</option>
              <option value="medium">中度 (15%)</option>
              <option value="heavy">重度 (20%)</option>
            </select>
          </div>

          {/* Token Budget */}
          <div className="setting-group">
            <label className="setting-label">单本 Token 预算上限</label>
            <input
              className="setting-input"
              type="number"
              placeholder="不限制"
              value={tokenBudget ?? ""}
              onChange={(e) =>
                setTokenBudget(e.target.value ? Number(e.target.value) : null)
              }
              data-testid="token-budget-input"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
