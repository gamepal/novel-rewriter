import { useProcessStore } from "../store/useProcessStore";

const STATUS_ICONS: Record<string, string> = {
  pending: "○",
  processing: "◉",
  done: "●",
  review: "◆",
  error: "✕",
  skipped: "—",
};

const STATUS_LABELS: Record<string, string> = {
  queued: "等待中",
  processing: "处理中",
  paused_user: "已暂停（用户）",
  paused_ratelimit: "已暂停（频率限制）",
  paused_ratelimit_daily: "已暂停（每日限额）",
  paused_auth: "已暂停（鉴权失败）",
  paused_error: "已暂停（连续错误）",
  paused_budget: "已暂停（预算超限）",
  stopping: "正在停止",
  stopped: "已停止",
  done: "已完成",
};

export default function Step2Process() {
  const {
    novelStatus,
    chapters,
    selectedChapterId,
    totalPromptTokens,
    totalCompletionTokens,
    selectChapter,
  } = useProcessStore();

  const doneCount = chapters.filter((c) => c.status === "done").length;
  const reviewCount = chapters.filter((c) => c.status === "review").length;
  const errorCount = chapters.filter((c) => c.status === "error").length;
  const totalCount = chapters.length;

  const selectedChapter = chapters.find(
    (c) => c.chapterId === selectedChapterId
  );

  return (
    <div className="step-page step2-layout">
      {/* Header: status + progress */}
      <div className="process-header" data-testid="process-header">
        <div className="novel-status">
          {novelStatus && (
            <span className={`status-badge status-${novelStatus}`}>
              {STATUS_LABELS[novelStatus] ?? novelStatus}
            </span>
          )}
        </div>
        <div className="progress-stats">
          <span>
            {doneCount}/{totalCount} 完成
          </span>
          {reviewCount > 0 && <span className="review-count">{reviewCount} 待审</span>}
          {errorCount > 0 && <span className="error-count">{errorCount} 错误</span>}
        </div>
        <div className="token-stats" data-testid="token-stats">
          Tokens: {(totalPromptTokens + totalCompletionTokens).toLocaleString()}
        </div>
      </div>

      <div className="process-content">
        {/* Left: chapter list */}
        <div className="chapter-sidebar" data-testid="chapter-sidebar">
          {chapters.map((ch) => (
            <div
              key={ch.chapterId}
              className={`chapter-item ${ch.chapterId === selectedChapterId ? "selected" : ""} status-${ch.status}`}
              onClick={() => selectChapter(ch.chapterId)}
            >
              <span className="chapter-status-icon">
                {STATUS_ICONS[ch.status] ?? "?"}
              </span>
              <span className="chapter-title">{ch.title}</span>
              <span className="chapter-words">{ch.origWords}</span>
              {ch.qualityFlags.length > 0 && (
                <span className="quality-flag" title={ch.qualityFlags.join(", ")}>
                  !
                </span>
              )}
            </div>
          ))}
        </div>

        {/* Right: compare view */}
        <div className="compare-view" data-testid="compare-view">
          {selectedChapter ? (
            <>
              <div className="compare-header">
                <span>{selectedChapter.title}</span>
                <span>
                  原文 {selectedChapter.origWords} 字 / 改写{" "}
                  {selectedChapter.newWords} 字
                </span>
              </div>
              <div className="compare-panels">
                <div className="panel-left">
                  <h4>替换后原文</h4>
                  <div className="text-content">
                    {/* Content loaded lazily */}
                  </div>
                </div>
                <div className="panel-right">
                  <h4>改写结果</h4>
                  <div className="text-content">
                    {/* Content loaded lazily */}
                  </div>
                </div>
              </div>
            </>
          ) : (
            <div className="empty-state">选择左侧章节查看对比</div>
          )}
        </div>
      </div>

      {/* Bottom: action buttons */}
      <div className="process-actions" data-testid="process-actions">
        <button className="action-btn pause-btn">暂停</button>
        <button className="action-btn resume-btn">继续</button>
        <button className="action-btn stop-btn">停止</button>
      </div>
    </div>
  );
}
