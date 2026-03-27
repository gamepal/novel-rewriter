import { useState, useEffect, useRef } from "react";
import {
  useImportStore,
  type ReplacementRule,
} from "../store/useImportStore";
import { useAppStore } from "../store/useAppStore";
import { useSettingsStore } from "../store/useSettingsStore";
import { importFile } from "../api/commands";
import { getCurrentWebview } from "@tauri-apps/api/webview";

export default function Step1Import() {
  const {
    novels,
    selectedNovelIdx,
    disclaimerChecked,
    addNovel,
    removeNovel,
    selectNovel,
    updateConfig,
    deleteChapter,
    setDisclaimerChecked,
  } = useImportStore();
  const { setStep, openSettings } = useAppStore();
  const { apiKeyMasked } = useSettingsStore();
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const importingRef = useRef(false);

  const selectedNovel = novels[selectedNovelIdx];

  const handleImport = async (filePath: string, fileName: string) => {
    if (useImportStore.getState().novels.length >= 5) {
      setError("最多支持 5 本，请先移除已有书籍");
      return;
    }
    setImporting(true);
    importingRef.current = true;
    setError(null);
    try {
      const result = await importFile(filePath);
      const totalWords = result.totalWords;
      const avgWordsPerChapter =
        result.chapters.length > 0
          ? Math.round(totalWords / result.chapters.length)
          : 0;
      addNovel({ fileName, chapters: result.chapters, totalWords, avgWordsPerChapter });
      // Auto-select the newly added novel
      selectNovel(useImportStore.getState().novels.length - 1);
    } catch (err) {
      setError(`导入失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setImporting(false);
      importingRef.current = false;
    }
  };

  // Tauri drag-drop
  useEffect(() => {
    let unlistenFn: (() => void) | null = null;
    let mounted = true;
    getCurrentWebview()
      .onDragDropEvent(async (event) => {
        if (event.payload.type === "enter" || event.payload.type === "over") setDragOver(true);
        else if (event.payload.type === "leave") setDragOver(false);
        else if (event.payload.type === "drop") {
          setDragOver(false);
          if (importingRef.current) return;
          for (const filePath of event.payload.paths) {
            if (filePath.toLowerCase().endsWith(".txt")) {
              const fileName = filePath.split(/[/\\]/).pop() ?? filePath;
              await handleImport(filePath, fileName);
            }
          }
        }
      })
      .then((fn) => { if (mounted) unlistenFn = fn; else fn(); });
    return () => { mounted = false; unlistenFn?.(); };
  }, []);

  const handleFileClick = async () => {
    try {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const selected = await open({
        multiple: true,
        filters: [{ name: "文本文件", extensions: ["txt"] }],
      });
      if (selected) {
        const paths = Array.isArray(selected) ? selected : [selected];
        for (const filePath of paths) {
          const fileName = filePath.split(/[/\\]/).pop() ?? filePath;
          await handleImport(filePath, fileName);
        }
      }
    } catch (err) {
      setError(`打开文件对话框失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  // Pre-start validation
  const hasApiKey = !!apiKeyMasked;
  const hasOverlong = novels.some((n) => n.chapters.some((ch) => ch.words > 4000));
  const hasEmptyNewTitle = novels.some((n) => !n.config.newTitle.trim());
  const hasIncompleteRules = novels.some((n) =>
    [...n.config.characterRules, ...n.config.vocabularyRules].some(
      (r) => r.from.trim() && !r.to.trim()
    )
  );
  const hasChapters = novels.every((n) => n.chapters.length >= 1);
  const canStart = hasApiKey && novels.length > 0 && !hasOverlong && !hasEmptyNewTitle
    && !hasIncompleteRules && hasChapters && disclaimerChecked;

  const validationMessages: string[] = [];
  if (!hasApiKey) validationMessages.push("未配置 API Key");
  if (novels.length === 0) validationMessages.push("未导入小说");
  if (hasOverlong) validationMessages.push("存在超长章节（>4000字），请拆分或删除");
  if (hasEmptyNewTitle) validationMessages.push("改写书名不能为空");
  if (hasIncompleteRules) validationMessages.push("替换规则中存在原词已填、新词为空的不完整行");
  if (!hasChapters) validationMessages.push("章节数必须 >= 1");
  if (!disclaimerChecked) validationMessages.push("请勾选使用声明");

  return (
    <div className="step-page">
      <h2>步骤 1 · 导入 &amp; 配置</h2>

      {/* Guide banner */}
      {novels.length === 0 && !hasApiKey && (
        <div className="tip-banner warning" onClick={openSettings} style={{ cursor: "pointer" }}>
          尚未配置 API Key，请先点击此处或右上角「系统设置」完成配置。
        </div>
      )}

      {/* File drop zone */}
      <div
        className={`drop-zone${dragOver ? " drag-over" : ""}`}
        onClick={handleFileClick}
        data-testid="drop-zone"
      >
        {importing ? <p>正在导入...</p> : (
          <>
            <p>拖拽 .txt 文件到此处，或点击选择文件</p>
            <p className="hint">支持 1-5 本，自动识别 GBK/UTF-8 编码</p>
          </>
        )}
      </div>

      {error && (
        <div style={{ color: "#991b1b", background: "#fee2e2", padding: "8px 12px", borderRadius: "6px", fontSize: "14px", marginBottom: "12px" }}>
          {error}
        </div>
      )}

      {/* Novel tabs */}
      {novels.length > 0 && (
        <div className="novel-tabs">
          {novels.map((novel, idx) => (
            <div
              key={novel.fileName + idx}
              className={`novel-tab ${idx === selectedNovelIdx ? "active" : ""}`}
              onClick={() => selectNovel(idx)}
            >
              <span className="novel-tab-name">{novel.config.newTitle || novel.fileName}</span>
              <span className="novel-tab-stats">{novel.chapters.length}章 · {novel.totalWords.toLocaleString()}字</span>
              <button className="novel-tab-remove" onClick={(e) => { e.stopPropagation(); removeNovel(idx); }}>x</button>
            </div>
          ))}
        </div>
      )}

      {/* Selected novel config */}
      {selectedNovel && (
        <div className="novel-config-panel">
          {/* 列 B: 改写配置 */}
          <div className="config-section">
            <h3>改写配置</h3>
            <div className="config-row">
              <label className="config-label">原书名</label>
              <input className="config-input" value={selectedNovel.config.origTitle}
                onChange={(e) => updateConfig(selectedNovelIdx, { origTitle: e.target.value })} />
            </div>
            <div className="config-row">
              <label className="config-label">改写书名 <span className="required">*</span></label>
              <input className="config-input" placeholder="必填，用于导出文件名"
                value={selectedNovel.config.newTitle}
                onChange={(e) => updateConfig(selectedNovelIdx, { newTitle: e.target.value })} />
            </div>
            <div className="config-row">
              <label className="config-label">改写强度</label>
              <select className="config-select" value={selectedNovel.config.level}
                onChange={(e) => updateConfig(selectedNovelIdx, { level: e.target.value as any })}>
                <option value="light">轻度（10%偏差）</option>
                <option value="medium">中度（15%偏差）</option>
                <option value="heavy">重度（20%偏差）</option>
              </select>
            </div>
            <div className="config-row">
              <label className="config-label">改写约束</label>
              <div className="config-toggles">
                <label className="toggle-label">
                  <input type="checkbox" checked={selectedNovel.config.keepWordCount}
                    onChange={(e) => updateConfig(selectedNovelIdx, { keepWordCount: e.target.checked })} />
                  保持字数
                </label>
                <label className="toggle-label">
                  <input type="checkbox" checked={selectedNovel.config.keepPlot}
                    onChange={(e) => updateConfig(selectedNovelIdx, { keepPlot: e.target.checked })} />
                  保留剧情
                </label>
                <label className="toggle-label">
                  <input type="checkbox" checked={selectedNovel.config.keepStyle}
                    onChange={(e) => updateConfig(selectedNovelIdx, { keepStyle: e.target.checked })} />
                  保持风格
                </label>
              </div>
            </div>
            <div className="config-row">
              <label className="config-label">全局故事背景（选填，限1000字）</label>
              <textarea className="config-textarea" rows={3} maxLength={1000}
                placeholder="世界观、人物设定、功法体系等"
                value={selectedNovel.config.synopsis}
                onChange={(e) => updateConfig(selectedNovelIdx, { synopsis: e.target.value })} />
              <span className="char-count">{selectedNovel.config.synopsis.length}/1000</span>
            </div>
          </div>

          {/* 列 C: 替换规则 */}
          <div className="config-section">
            <h3>替换规则</h3>
            <RulesEditor
              label="人物替换"
              rules={selectedNovel.config.characterRules}
              onChange={(rules) => updateConfig(selectedNovelIdx, { characterRules: rules })}
            />
            <RulesEditor
              label="词汇替换（地名、门派、功法等）"
              rules={selectedNovel.config.vocabularyRules}
              onChange={(rules) => updateConfig(selectedNovelIdx, { vocabularyRules: rules })}
            />
          </div>

          {/* Chapter list with delete */}
          <div className="config-section">
            <h3>章节列表（{selectedNovel.chapters.length}章）</h3>
            <div className="chapter-list-scroll">
              <table className="chapter-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>章节标题</th>
                    <th>字数</th>
                    <th>状态</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedNovel.chapters.map((ch, cIdx) => (
                    <tr key={cIdx} className={ch.words > 4000 ? "chapter-warn" : ""}>
                      <td>{cIdx + 1}</td>
                      <td>{ch.title}</td>
                      <td>{ch.words.toLocaleString()}</td>
                      <td>{ch.words > 4000 && <span className="warn-badge">超长</span>}</td>
                      <td>
                        <button className="delete-chapter-btn"
                          onClick={() => deleteChapter(selectedNovelIdx, cIdx)}>
                          删除
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 列 D: Validation + Disclaimer + Start */}
      {novels.length > 0 && (
        <div className="start-section">
          {/* Validation messages */}
          {validationMessages.length > 0 && (
            <div className="validation-list">
              {validationMessages.map((msg, i) => (
                <div key={i} className="validation-item">{msg}</div>
              ))}
            </div>
          )}

          {/* Disclaimer */}
          <label className="disclaimer-label">
            <input type="checkbox" checked={disclaimerChecked}
              onChange={(e) => setDisclaimerChecked(e.target.checked)} />
            我确认拥有上传文本的合法处理权限，并了解 AI 改写结果需经人工审核后使用。
          </label>

          <button className="next-step-btn" disabled={!canStart}
            onClick={() => setStep(2)} style={{ marginTop: 12 }}>
            下一步：改写处理 &rarr;
          </button>
        </div>
      )}
    </div>
  );
}

/* Replacement rules editor component */
function RulesEditor({
  label,
  rules,
  onChange,
}: {
  label: string;
  rules: ReplacementRule[];
  onChange: (rules: ReplacementRule[]) => void;
}) {
  const addRule = () => onChange([...rules, { from: "", to: "" }]);
  const removeRule = (idx: number) => onChange(rules.filter((_, i) => i !== idx));
  const updateRule = (idx: number, field: "from" | "to", value: string) =>
    onChange(rules.map((r, i) => (i === idx ? { ...r, [field]: value } : r)));

  return (
    <div className="rules-editor">
      <div className="rules-header">
        <span className="rules-label">{label}</span>
        <button className="rules-add-btn" onClick={addRule}>+ 添加</button>
      </div>
      {rules.length === 0 && (
        <p className="rules-empty">暂无规则，点击「+ 添加」新增</p>
      )}
      {rules.map((rule, idx) => (
        <div key={idx} className="rule-row">
          <input className="rule-input" placeholder="原词" value={rule.from}
            onChange={(e) => updateRule(idx, "from", e.target.value)} />
          <span className="rule-arrow">&rarr;</span>
          <input className="rule-input" placeholder="新词" value={rule.to}
            onChange={(e) => updateRule(idx, "to", e.target.value)} />
          <button className="rule-remove-btn" onClick={() => removeRule(idx)}>x</button>
        </div>
      ))}
    </div>
  );
}
