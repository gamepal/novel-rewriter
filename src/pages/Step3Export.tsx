import { useState } from "react";
import { useProcessStore } from "../store/useProcessStore";
import { useImportStore } from "../store/useImportStore";
import { exportNovel } from "../api/commands";

export default function Step3Export() {
  const { novelId, chapters, totalPromptTokens, totalCompletionTokens } =
    useProcessStore();
  const { novels } = useImportStore();
  const currentNovel = novels[0];
  const exportFileName = currentNovel?.config?.newTitle
    ? `${currentNovel.config.newTitle}_改写版.txt`
    : "改写版.txt";
  const [exportMode, setExportMode] = useState<"all" | "done_only">("all");
  const [exporting, setExporting] = useState(false);
  const [exportResult, setExportResult] = useState<string | null>(null);

  const doneCount = chapters.filter((c) => c.status === "done").length;
  const reviewCount = chapters.filter((c) => c.status === "review_final").length;
  const errorCount = chapters.filter((c) => c.status === "error").length;
  const skippedCount = chapters.filter((c) => c.status === "skipped").length;

  const totalOrigWords = chapters.reduce((s, c) => s + c.origWords, 0);
  const totalNewWords = chapters
    .filter((c) => c.status === "done" || c.status === "review_final")
    .reduce((s, c) => s + c.newWords, 0);

  const reviewChapters = chapters.filter((c) => c.status === "review_final");

  const handleExport = async () => {
    if (!novelId) return;
    setExporting(true);
    setExportResult(null);
    try {
      const { save } = await import("@tauri-apps/plugin-dialog");
      const outputPath = await save({
        filters: [{ name: "文本文件", extensions: ["txt"] }],
        defaultPath: exportFileName,
      });
      if (!outputPath) {
        setExporting(false);
        return;
      }
      await exportNovel(novelId, outputPath, exportMode);
      setExportResult("导出成功");
    } catch (err) {
      setExportResult(
        `导出失败：${err instanceof Error ? err.message : String(err)}`
      );
    } finally {
      setExporting(false);
    }
  };

  if (!novelId) {
    return (
      <div className="step-page">
        <h2>步骤 3 · 导出</h2>
        <div className="empty-guide">
          <div className="empty-guide-icon">&#128196;</div>
          <div className="empty-guide-title">暂无可导出的内容</div>
          <div className="empty-guide-desc">
            请先在「步骤 2」中完成改写处理，处理完成后回到此页面导出结果。
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="step-page">
      <h2>步骤 3 · 导出</h2>

      {/* Stats */}
      <div className="export-stats" data-testid="export-stats">
        <div className="stat-card">
          <span className="stat-value">{doneCount}</span>
          <span className="stat-label">完成</span>
        </div>
        <div className="stat-card">
          <span className="stat-value">{reviewCount}</span>
          <span className="stat-label">待审核</span>
        </div>
        <div className="stat-card">
          <span className="stat-value">{errorCount}</span>
          <span className="stat-label">错误</span>
        </div>
        <div className="stat-card">
          <span className="stat-value">{skippedCount}</span>
          <span className="stat-label">跳过</span>
        </div>
      </div>

      {/* Word count comparison */}
      <div className="word-comparison" data-testid="word-comparison">
        <p>
          原文总字数：{totalOrigWords.toLocaleString()} 字 / 改写总字数：
          {totalNewWords.toLocaleString()} 字
        </p>
        <p>
          总 Token 消耗：
          {(totalPromptTokens + totalCompletionTokens).toLocaleString()}
        </p>
      </div>

      {/* Review chapters */}
      {reviewChapters.length > 0 && (
        <div className="review-list" data-testid="review-list">
          <h3>待审核章节</h3>
          <ul>
            {reviewChapters.map((ch) => (
              <li key={ch.chapterId}>
                #{ch.idx + 1} {ch.title} — 偏差{" "}
                {ch.origWords > 0
                  ? (
                      ((ch.newWords - ch.origWords) / ch.origWords) *
                      100
                    ).toFixed(1)
                  : "?"}
                %
                {ch.qualityFlags.length > 0 && (
                  <span className="quality-badges">
                    {ch.qualityFlags.map((f) => (
                      <span key={f} className="quality-badge">
                        {f}
                      </span>
                    ))}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Export options */}
      <div className="export-options" data-testid="export-options">
        <label>
          <input
            type="radio"
            value="all"
            checked={exportMode === "all"}
            onChange={() => setExportMode("all")}
          />
          全部（含 review/error 占位）
        </label>
        <label>
          <input
            type="radio"
            value="done_only"
            checked={exportMode === "done_only"}
            onChange={() => setExportMode("done_only")}
          />
          仅已完成
        </label>
      </div>

      <button
        className="export-btn"
        data-testid="export-btn"
        disabled={exporting || !novelId}
        onClick={handleExport}
      >
        {exporting ? "导出中..." : "导出 .txt 文件"}
      </button>

      {exportResult && (
        <div
          style={{
            marginTop: "12px",
            padding: "8px 12px",
            borderRadius: "6px",
            fontSize: "14px",
            background: exportResult.includes("成功") ? "#d1fae5" : "#fee2e2",
            color: exportResult.includes("成功") ? "#065f46" : "#991b1b",
          }}
        >
          {exportResult}
        </div>
      )}
    </div>
  );
}
