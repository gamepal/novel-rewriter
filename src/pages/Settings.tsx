import { useState } from "react";
import {
  useSettingsStore,
  PROVIDERS,
  type ProviderName,
  type RewriteLevel,
} from "../store/useSettingsStore";
import { testConnection, setConfig } from "../api/commands";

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
    chaptersPerSubmit,
    batchConcurrency,
    setProvider,
    setModel,
    setDefaultLevel,
    setTokenBudget,
    setChaptersPerSubmit,
    setBatchConcurrency,
    setApiKeyMasked,
  } = useSettingsStore();

  const [apiKeyInput, setApiKeyInput] = useState("");
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const currentProvider = PROVIDERS.find((p) => p.name === provider);

  const handleProviderChange = async (e: React.ChangeEvent<HTMLSelectElement>) => {
    const newProvider = e.target.value as ProviderName;
    setProvider(newProvider);
    // Persist provider selection and load its masked key
    try {
      await setConfig("selectedProvider", newProvider);
      const { getAllConfigMasked } = await import("../api/commands");
      const all = await getAllConfigMasked();
      const masked = all[`apiKey:${newProvider}`];
      if (masked && !masked.includes("解密失败")) {
        setApiKeyMasked(masked);
      } else {
        setApiKeyMasked("");
      }
    } catch { /* ignore */ }
    setTestResult(null);
  };

  const handleSaveApiKey = async () => {
    if (!apiKeyInput.trim()) return;
    setSaving(true);
    try {
      await setConfig(`apiKey:${provider}`, apiKeyInput.trim());
      setApiKeyMasked(
        apiKeyInput.slice(0, 4) + "****" + apiKeyInput.slice(-4)
      );
      setTestResult(`Key 已保存（${provider}）`);
      setApiKeyInput("");
    } catch (err) {
      setTestResult(
        `保存失败：${err instanceof Error ? err.message : String(err)}`
      );
    } finally {
      setSaving(false);
    }
  };

  const handleTestConnection = async () => {
    if (!apiKeyInput.trim() && !apiKeyMasked) {
      setTestResult("请先输入 API Key");
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      // Always save first before testing, so the key is persisted
      if (apiKeyInput.trim()) {
        await setConfig(`apiKey:${provider}`, apiKeyInput.trim());
        setApiKeyMasked(
          apiKeyInput.slice(0, 4) + "****" + apiKeyInput.slice(-4)
        );
      }
      const keyToTest = apiKeyInput.trim() || "";
      const result = await testConnection(provider, keyToTest);
      if (result.success) {
        setTestResult("连接成功，Key 已保存");
        setApiKeyInput("");
      } else {
        setTestResult(`连接失败：${result.error ?? "未知错误"}（Key 已保存，可稍后重试）`);
        if (apiKeyInput.trim()) setApiKeyInput("");
      }
    } catch (err) {
      setTestResult(
        `连接失败：${err instanceof Error ? err.message : String(err)}`
      );
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="settings-overlay" onClick={(e) => {
      if (e.target === e.currentTarget) onClose();
    }}>
      <div className="settings-panel">
        <div className="settings-header">
          <h2>系统设置</h2>
          <button className="close-btn" onClick={onClose} aria-label="关闭设置">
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
                onClick={handleSaveApiKey}
                disabled={testing || saving || !apiKeyInput.trim()}
              >
                {saving ? "保存中..." : "保存"}
              </button>
              <button
                className="setting-btn"
                onClick={handleTestConnection}
                disabled={testing || saving}
                data-testid="test-connection-btn"
              >
                {testing ? "测试中..." : "测试连接"}
              </button>
            </div>
            {testResult && (
              <div
                className={`test-result ${testResult.includes("成功") || testResult.includes("已保存") ? "success" : "error"}`}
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
              <option value="light">轻度 (8%)</option>
              <option value="medium">中度 (12%)</option>
              <option value="heavy">重度 (18%)</option>
            </select>
          </div>

          {/* Chapters per submit */}
          <div className="setting-group">
            <label className="setting-label">单次提交章节数</label>
            <input
              className="setting-input"
              type="number"
              min="1"
              max="100"
              value={chaptersPerSubmit}
              onChange={(e) => setChaptersPerSubmit(Number(e.target.value) || 20)}
              data-testid="chapters-per-submit-input"
            />
            <span className="setting-hint">范围 1–100，默认 20</span>
          </div>

          {/* Batch concurrency */}
          <div className="setting-group">
            <label className="setting-label">批次多本并发数</label>
            <input
              className="setting-input"
              type="number"
              min="1"
              max="5"
              value={batchConcurrency}
              onChange={(e) => setBatchConcurrency(Number(e.target.value) || 5)}
              data-testid="batch-concurrency-input"
            />
            <span className="setting-hint">范围 1–5，默认 5（全并发）</span>
          </div>

          {/* Token Budget */}
          <div className="setting-group">
            <label className="setting-label">单本 Token 预算上限</label>
            <input
              className="setting-input"
              type="number"
              min="0"
              placeholder="不限制"
              value={tokenBudget ?? ""}
              onChange={(e) => {
                const val = e.target.value ? Number(e.target.value) : null;
                setTokenBudget(val !== null && val < 0 ? 0 : val);
              }}
              data-testid="token-budget-input"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
