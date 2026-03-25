import { useState } from "react";
import { useProcessStore } from "../store/useProcessStore";

export default function Step3Export() {
  const { chapters, totalPromptTokens, totalCompletionTokens } =
    useProcessStore();
  const [exportMode, setExportMode] = useState<"all" | "done_only">("all");

  const doneCount = chapters.filter((c) => c.status === "done").length;
  const reviewCount = chapters.filter((c) => c.status === "review").length;
  const errorCount = chapters.filter((c) => c.status === "error").length;
  const skippedCount = chapters.filter((c) => c.status === "skipped").length;

  const totalOrigWords = chapters.reduce((s, c) => s + c.origWords, 0);
  const totalNewWords = chapters
    .filter((c) => c.status === "done" || c.status === "review")
    .reduce((s, c) => s + c.newWords, 0);

  const reviewChapters = chapters.filter((c) => c.status === "review");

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
        onClick={() => {
          // In production, calls Tauri save dialog + export command
        }}
      >
        导出 .txt 文件
      </button>
    </div>
  );
}
