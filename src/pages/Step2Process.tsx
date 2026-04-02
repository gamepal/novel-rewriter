import { useEffect, useState } from "react";
import { useProcessStore, type NovelProcessStatus } from "../store/useProcessStore";
import { useImportStore } from "../store/useImportStore";
import { useSettingsStore } from "../store/useSettingsStore";
import { useAppStore } from "../store/useAppStore";
import {
  createBatch,
  startBatch,
  pauseNovel,
  resumeNovel,
  stopNovel,
  onProgress,
  onNovelStatus,
  onBatchNovelChange,
  onBatchError,
  getChapterContent,
  listNovelChapters,
  listResumableBatches,
  dismissBatch,
  type ChapterContent,
  type ResumableBatch,
} from "../api/commands";

const STATUS_ICONS: Record<string, string> = {
  pending: "○",
  processing: "◉",
  done: "●",
  review_final: "◆",
  error: "✕",
  skipped: "—",
};

const STATUS_LABELS: Record<string, string> = {
  queued: "等待中",
  processing: "处理中",
  reprocessing: "重新处理中",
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

const PAUSED_ADVICE: Partial<Record<NovelProcessStatus, string>> = {
  paused_user: "点击「继续」恢复处理",
  paused_ratelimit: "请等待频率限制窗口重置后继续",
  paused_ratelimit_daily: "今日额度已用完，请明天继续",
  paused_auth: "请检查 API Key 是否正确或余额是否充足",
  paused_error: "连续 5 章出错，请检查配置后继续",
  paused_budget: "Token 预算已用完，可调整预算后继续",
};

function isPaused(status: NovelProcessStatus | null): boolean {
  return status?.startsWith("paused_") ?? false;
}

export default function Step2Process() {
  const {
    novelId,
    novelStatus,
    chapters,
    selectedChapterId,
    totalPromptTokens,
    totalCompletionTokens,
    totalNovels,
    batchNovelInfos,
    setNovelId,
    setNovelStatus,
    setChapters,
    selectChapter,
    updateChapter,
    setTokenCounts,
    setBatchInfo,
    setCurrentNovelIndex,
    updateBatchNovelStatus,
  } = useProcessStore();

  // Content loading for compare view
  const [chapterContent, setChapterContent] = useState<ChapterContent | null>(null);
  const [contentLoading, setContentLoading] = useState(false);

  // Load content when chapter is selected
  useEffect(() => {
    if (!selectedChapterId) {
      setChapterContent(null);
      return;
    }
    let cancelled = false;
    setContentLoading(true);
    getChapterContent(selectedChapterId)
      .then((content) => { if (!cancelled) setChapterContent(content); })
      .catch(() => { if (!cancelled) setChapterContent(null); })
      .finally(() => { if (!cancelled) setContentLoading(false); });
    return () => { cancelled = true; };
  }, [selectedChapterId]);

  const [batchError, setBatchError] = useState<string | null>(null);

  // Resume detection: check for interrupted batches on mount
  const [resumableBatches, setResumableBatches] = useState<ResumableBatch[]>([]);
  const [resumeLoading, setResumeLoading] = useState(false);

  useEffect(() => {
    if (novelId) return; // already in a session
    let cancelled = false;
    listResumableBatches()
      .then((batches) => { if (!cancelled) setResumableBatches(batches); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [novelId]);

  const handleResumeBatch = async (batch: ResumableBatch) => {
    setResumeLoading(true);
    setBatchError(null);
    selectChapter(null); // Reset stale chapter selection
    try {
      // Restore process store state from the batch
      setBatchInfo(
        batch.batchId,
        batch.novels.map((n) => ({
          novelId: n.novelId,
          title: n.title,
          status: n.status,
        }))
      );

      // Pick the first resumable novel to show initially
      const firstResumable = batch.novels.find(
        (n) => n.status === "queued" || n.status.startsWith("paused_")
      ) ?? batch.novels[0];

      setNovelId(firstResumable.novelId);
      setNovelStatus("processing");
      setTokenCounts(firstResumable.totalPromptTokens, firstResumable.totalCompletionTokens);

      // Load chapters for the viewed novel
      const chapterList = await listNovelChapters(firstResumable.novelId);
      setChapters(
        chapterList.map((ch) => ({
          chapterId: ch.chapterId,
          idx: ch.idx,
          title: ch.title,
          origWords: ch.origWords,
          newWords: ch.newWords,
          status: (ch.status as import("../store/useProcessStore").ChapterStatus) ?? "pending",
          qualityFlags: ch.qualityFlags ?? [],
        }))
      );

      // Start batch processing — handles both queued and paused novels
      await startBatch(batch.batchId);
    } catch (err) {
      console.error("[Step2] handleResumeBatch error:", err);
      setBatchError(`恢复失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setResumeLoading(false);
    }
  };

  const handleDismissBatch = async (batchId: string) => {
    try {
      await dismissBatch(batchId);
      setResumableBatches((prev) => prev.filter((b) => b.batchId !== batchId));
    } catch {
      // ignore
    }
  };

  // Subscribe to backend events
  useEffect(() => {
    let unsubProgress: (() => void) | null = null;
    let unsubStatus: (() => void) | null = null;
    let unsubBatchError: (() => void) | null = null;
    let unsubNovelChange: (() => void) | null = null;
    let mounted = true;

    (async () => {
      const unsub1 = await onProgress((event) => {
        if (!mounted) return;
        const store = useProcessStore.getState();
        // Only update chapters/tokens for the currently viewed novel
        if (event.novelId !== store.novelId) return;
        if (event.chapterId && event.data) {
          const d = event.data as Record<string, unknown>;
          const updates: Partial<import("../store/useProcessStore").ChapterInfo> = {};
          if (d.status != null) updates.status = d.status as import("../store/useProcessStore").ChapterStatus;
          if (d.newWords != null) updates.newWords = d.newWords as number;
          if (d.qualityFlags != null) updates.qualityFlags = d.qualityFlags as string[];
          updateChapter(event.chapterId, updates);
          const currentSelected = store.selectedChapterId;
          if (event.chapterId === currentSelected) {
            const cid = event.chapterId;
            getChapterContent(cid).then((content) => {
              if (mounted && useProcessStore.getState().selectedChapterId === cid) {
                setChapterContent(content);
              }
            }).catch(() => {});
          }
        }
        if (event.data?.totalPromptTokens != null) {
          setTokenCounts(
            event.data.totalPromptTokens as number,
            event.data.totalCompletionTokens as number
          );
        }
      });
      if (mounted) unsubProgress = unsub1; else unsub1();

      const unsub2 = await onNovelStatus((event) => {
        if (!mounted) return;
        // Update per-novel status in batch info
        updateBatchNovelStatus(event.novelId, event.status);
        // Only update the main novelStatus if this event is for the viewed novel
        const store = useProcessStore.getState();
        if (event.novelId === store.novelId) {
          setNovelStatus(event.status as NovelProcessStatus);
        }
      });
      if (mounted) unsubStatus = unsub2; else unsub2();

      const unsub3 = await onBatchError((event) => {
        if (!mounted) return;
        setBatchError(event.error);
      });
      if (mounted) unsubBatchError = unsub3; else unsub3();

      const unsub4 = await onBatchNovelChange(async (event) => {
        if (!mounted) return;
        // Update per-novel status to processing
        updateBatchNovelStatus(event.novelId, "processing");
        setCurrentNovelIndex(event.currentIndex);
      });
      if (mounted) unsubNovelChange = unsub4; else unsub4();
    })();

    return () => {
      mounted = false;
      unsubProgress?.();
      unsubStatus?.();
      unsubBatchError?.();
      unsubNovelChange?.();
    };
  }, [updateChapter, setNovelStatus, setTokenCounts, setNovelId, setChapters, setCurrentNovelIndex, setBatchInfo, updateBatchNovelStatus]);

  const doneCount = chapters.filter((c) => c.status === "done").length;
  const reviewCount = chapters.filter((c) => c.status === "review_final").length;
  const errorCount = chapters.filter((c) => c.status === "error").length;
  const totalCount = chapters.length;

  const selectedChapter = chapters.find(
    (c) => c.chapterId === selectedChapterId
  );

  // Switch to a different novel in the batch
  const switchToNovel = async (targetNovelId: string) => {
    if (targetNovelId === novelId) return;
    setNovelId(targetNovelId);
    setChapterContent(null);
    setContentLoading(false);
    // Find and apply the novel's tracked status
    const info = batchNovelInfos.find((n) => n.novelId === targetNovelId);
    setNovelStatus((info?.status as NovelProcessStatus) ?? "processing");
    setTokenCounts(0, 0);
    try {
      const chapterList = await listNovelChapters(targetNovelId);
      setChapters(
        chapterList.map((ch) => ({
          chapterId: ch.chapterId,
          idx: ch.idx,
          title: ch.title,
          origWords: ch.origWords,
          newWords: ch.newWords,
          status: (ch.status as import("../store/useProcessStore").ChapterStatus) ?? "pending",
          qualityFlags: ch.qualityFlags ?? [],
        }))
      );
    } catch {
      // will update via progress events
    }
  };

  const canPause = novelStatus === "processing";
  const canResume = isPaused(novelStatus);
  const canStop = novelStatus === "processing" || isPaused(novelStatus);

  const handlePause = async () => {
    if (novelId && canPause) {
      try { await pauseNovel(novelId); } catch { /* handled by event */ }
    }
  };

  const handleResume = async () => {
    if (novelId && canResume) {
      try { await resumeNovel(novelId); } catch { /* handled by event */ }
    }
  };

  const handleStop = async () => {
    if (novelId && canStop) {
      try { await stopNovel(novelId); } catch { /* handled by event */ }
    }
  };

  const { novels } = useImportStore();
  const { provider, model, apiKeyMasked, tokenBudget } = useSettingsStore();
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);

  const handleStartBatch = async () => {
    if (novels.length === 0 || !apiKeyMasked) return;
    setStarting(true);
    setStartError(null);
    setBatchError(null);
    try {
      const batchNovels = novels.map((n) => {
        const allRules = [...n.config.characterRules, ...n.config.vocabularyRules]
          .filter((r) => r.from.trim() && r.to.trim());
        return {
          fileName: n.fileName,
          origTitle: n.config.origTitle,
          newTitle: n.config.newTitle || n.fileName,
          configSnapshot: {
            provider,
            model,
            level: n.config.level,
            keepWordCount: n.config.keepWordCount,
            keepPlot: n.config.keepPlot,
            keepStyle: n.config.keepStyle,
            rules: allRules,
            preprocessedSynopsis: n.config.synopsis || undefined,
          },
          tokenBudget: tokenBudget ?? undefined,
          chapters: n.chapters,
        };
      });
      const result = await createBatch(batchNovels);
      if (!result?.novels?.length) {
        throw new Error("创建批次失败：未返回小说数据");
      }
      // Store batch info for progress tracking (with initial status)
      setBatchInfo(
        result.batchId,
        result.novels.map((n, i) => ({
          novelId: n.novelId,
          title: batchNovels[i].newTitle || batchNovels[i].fileName,
          status: "queued",
        }))
      );
      setCurrentNovelIndex(0);
      selectChapter(null); // Reset stale chapter selection
      // Set first novel as active with real DB chapter IDs
      const firstNovel = result.novels[0];
      const realChapters = (firstNovel.chapters ?? []).map((ch) => ({
        chapterId: ch.chapterId,
        idx: ch.idx,
        title: ch.title,
        origWords: ch.origWords,
        newWords: 0,
        status: "pending" as const,
        qualityFlags: [] as string[],
      }));
      setChapters(realChapters);
      setNovelId(firstNovel.novelId);
      setNovelStatus("queued");
      // Start processing
      await startBatch(result.batchId);
      setNovelStatus("processing");
    } catch (err) {
      console.error("[Step2] handleStartBatch error:", err);
      const msg = `启动失败：${err instanceof Error ? err.message : String(err)}`;
      setStartError(msg);
      setBatchError(msg);
    } finally {
      setStarting(false);
    }
  };

  if (!novelId) {
    const hasNovels = novels.length > 0;
    const hasApiKey = !!apiKeyMasked;

    return (
      <div className="step-page">
        <h2>步骤 2 · 改写处理</h2>

        {/* Resume interrupted tasks */}
        {resumableBatches.length > 0 && (
          <div style={{ marginBottom: 20 }}>
            {resumableBatches.map((batch) => {
              const resumableNovels = batch.novels.filter(
                (n) => n.status === "queued" || n.status.startsWith("paused_")
              );
              const doneNovels = batch.novels.filter((n) => n.status === "done");
              const totalChapters = batch.novels.reduce((s, n) => s + n.totalChapters, 0);
              const doneChapters = batch.novels.reduce((s, n) => s + n.doneCount + n.reviewFinalCount + n.skippedCount, 0);
              return (
                <div
                  key={batch.batchId}
                  style={{
                    padding: "14px 18px",
                    background: "#fffbeb",
                    border: "1px solid #fbbf24",
                    borderRadius: 8,
                    marginBottom: 10,
                  }}
                >
                  <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 6, color: "#92400e" }}>
                    发现未完成的任务
                  </div>
                  <div style={{ fontSize: 13, color: "#78350f", marginBottom: 8 }}>
                    {batch.novels.map((n) => (
                      <div key={n.novelId} style={{ display: "flex", gap: 8, alignItems: "center", padding: "2px 0" }}>
                        <span style={{ fontWeight: 500 }}>{n.title}</span>
                        <span style={{ fontSize: 12, color: "#a16207" }}>
                          {n.doneCount}/{n.totalChapters} 章完成
                          {n.status.startsWith("paused_") && ` · ${STATUS_LABELS[n.status] ?? n.status}`}
                          {n.status === "queued" && " · 等待中"}
                          {n.status === "done" && " · 已完成"}
                          {n.status === "stopped" && " · 已停止"}
                        </span>
                      </div>
                    ))}
                  </div>
                  <div style={{ fontSize: 12, color: "#a16207", marginBottom: 10 }}>
                    总进度：{doneChapters}/{totalChapters} 章 · {resumableNovels.length} 本可继续 · {doneNovels.length} 本已完成
                  </div>
                  <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                    <button
                      className="next-step-btn"
                      disabled={resumeLoading}
                      onClick={() => handleResumeBatch(batch)}
                      style={{ fontSize: 14, padding: "8px 24px" }}
                    >
                      {resumeLoading ? "正在恢复..." : "继续任务"}
                    </button>
                    <button
                      className="action-btn stop-btn"
                      disabled={resumeLoading}
                      onClick={() => handleDismissBatch(batch.batchId)}
                      style={{ fontSize: 13, padding: "6px 16px" }}
                    >
                      移除
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {batchError && (
          <div className="tip-banner warning" style={{ marginBottom: 12 }}>
            {batchError}
          </div>
        )}

        {!hasNovels ? (
          <div className="empty-guide">
            <div className="empty-guide-icon">&#9998;</div>
            <div className="empty-guide-title">{resumableBatches.length > 0 ? "或导入新的小说" : "尚未导入小说"}</div>
            <div className="empty-guide-desc">
              请先在「步骤 1」中导入 .txt 小说文件，然后回到此页面开始处理。
            </div>
            <button className="next-step-btn" style={{ marginTop: 24 }} onClick={() => useAppStore.getState().setStep(1)}>
              &larr; 返回步骤 1 导入文件
            </button>
          </div>
        ) : (
          <>
            {/* Ready to start */}
            <div className="tip-banner info">
              已导入 {novels.length} 本小说，确认以下配置后点击「开始改写」。
              改写过程将由 AI 自动逐章处理，支持暂停、继续和停止。
            </div>

            {!hasApiKey && (
              <div className="tip-banner warning" onClick={() => useAppStore.getState().openSettings()} style={{ cursor: "pointer" }}>
                尚未配置 API Key，请先点击此处完成配置。
              </div>
            )}

            {/* Config summary */}
            <div className="config-summary">
              <div className="config-summary-title">任务摘要</div>
              <div className="config-summary-grid">
                <div className="config-item">
                  <span className="config-label">供应商 / 模型</span>
                  <span className="config-value">{provider} / {model}</span>
                </div>
                <div className="config-item">
                  <span className="config-label">Token 预算</span>
                  <span className="config-value">{tokenBudget ? tokenBudget.toLocaleString() : "不限制"}</span>
                </div>
              </div>
              {novels.map((n, i) => (
                <div key={i} style={{ marginTop: 10, padding: "8px 0", borderTop: "1px solid #f3f4f6", fontSize: 13 }}>
                  <strong>{n.config.newTitle || n.fileName}</strong>
                  {" · "}{n.chapters.length}章 · {n.totalWords.toLocaleString()}字
                  {" · "}{{light:"轻度",medium:"中度",heavy:"重度"}[n.config.level]}
                  {" · "}{[...n.config.characterRules, ...n.config.vocabularyRules].filter(r=>r.from&&r.to).length}条替换规则
                </div>
              ))}
              <div className="config-actions">
                <button className="setting-btn" onClick={() => useAppStore.getState().setStep(1)}>
                  返回修改配置
                </button>
              </div>
            </div>

            {/* Novels to process */}
            <div className="novel-list" style={{ marginTop: 16 }}>
              {novels.map((novel, idx) => (
                <div key={novel.fileName + idx} className="novel-card">
                  <div className="novel-info">
                    <span className="novel-name">{novel.fileName}</span>
                    <span className="novel-stats">
                      {novel.chapters.length} 章 · {novel.totalWords.toLocaleString()} 字
                    </span>
                  </div>
                </div>
              ))}
            </div>

            {startError && (
              <div className="tip-banner warning" style={{ marginTop: 12 }}>
                {startError}
              </div>
            )}

            {/* Start button */}
            <div style={{ marginTop: 24, display: "flex", gap: 12 }}>
              <button
                className="next-step-btn"
                disabled={starting || !hasApiKey}
                onClick={handleStartBatch}
                style={{ fontSize: 16, padding: "12px 32px" }}
              >
                {starting ? "正在启动..." : "开始改写"}
              </button>
              <button className="action-btn" onClick={() => useAppStore.getState().setStep(1)}>
                &larr; 返回修改
              </button>
            </div>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="step-page step2-layout">
      {/* Header: status + progress */}
      <div className="process-header" data-testid="process-header">
        <div className="novel-status">
          {totalNovels > 1 && (
            <span style={{ fontSize: 13, color: "#6b7280", marginRight: 8 }}>
              {batchNovelInfos.find((n) => n.novelId === novelId)?.title ?? ""}
            </span>
          )}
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
          {reviewCount > 0 && (
            <span className="review-count">{reviewCount} 待审</span>
          )}
          {errorCount > 0 && (
            <span className="error-count">{errorCount} 错误</span>
          )}
        </div>
        <div className="token-stats" data-testid="token-stats">
          Tokens: {(totalPromptTokens + totalCompletionTokens).toLocaleString()}
        </div>
      </div>

      {/* Batch error */}
      {batchError && (
        <div className="tip-banner warning">
          批处理错误：{batchError}
        </div>
      )}

      {/* Pause advice */}
      {novelStatus && PAUSED_ADVICE[novelStatus] && (
        <div
          style={{
            padding: "8px 14px",
            background: "#fef3c7",
            borderRadius: "6px",
            fontSize: "13px",
            color: "#92400e",
            marginBottom: "12px",
          }}
        >
          {PAUSED_ADVICE[novelStatus]}
        </div>
      )}

      <div className="process-content">
        {/* Left: chapter list */}
        <div className="chapter-sidebar" data-testid="chapter-sidebar">
          {/* Batch progress indicator — clickable tabs */}
          {totalNovels > 1 && (
            <div
              className="batch-progress"
              data-testid="batch-progress"
              style={{
                padding: "8px 12px",
                background: "#f0f9ff",
                borderRadius: "6px",
                fontSize: "13px",
                color: "#1e40af",
                marginBottom: "8px",
              }}
            >
              <div style={{ fontWeight: 500, marginBottom: 4 }}>
                批次进度：{totalNovels} 本
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                {batchNovelInfos.map((info, i) => {
                  const isViewed = info.novelId === novelId;
                  const statusIcon =
                    info.status === "done" ? "●" :
                    info.status === "processing" || info.status === "reprocessing" ? "◉" :
                    info.status?.startsWith("paused_") ? "◆" :
                    info.status === "stopped" || info.status === "stopping" ? "✕" :
                    "○";
                  const statusLabel =
                    info.status === "done" ? "完成" :
                    info.status === "processing" || info.status === "reprocessing" ? "处理中" :
                    info.status === "stopped" || info.status === "stopping" ? "已停止" :
                    info.status?.startsWith("paused_") ? "已暂停" :
                    "排队中";
                  return (
                    <div
                      key={info.novelId}
                      onClick={() => switchToNovel(info.novelId)}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 6,
                        fontWeight: isViewed ? 600 : 400,
                        color: isViewed ? "#1e40af" : "#6b7280",
                        background: isViewed ? "#dbeafe" : "transparent",
                        padding: "3px 6px",
                        borderRadius: 4,
                        fontSize: 12,
                        cursor: "pointer",
                        transition: "background 0.15s",
                      }}
                      onMouseEnter={(e) => { if (!isViewed) e.currentTarget.style.background = "#eff6ff"; }}
                      onMouseLeave={(e) => { if (!isViewed) e.currentTarget.style.background = "transparent"; }}
                    >
                      <span>{statusIcon}</span>
                      <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {info.title || `Book ${i + 1}`}
                      </span>
                      <span style={{ fontSize: 11, opacity: 0.7, flexShrink: 0 }}>
                        {statusLabel}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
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
              {ch.qualityFlags?.length > 0 && (
                <span
                  className="quality-flag"
                  title={ch.qualityFlags.join(", ")}
                >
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
                  原文 {chapterContent?.origWords ?? selectedChapter.origWords} 字 / 改写{" "}
                  {chapterContent?.newWords ?? selectedChapter.newWords} 字
                </span>
              </div>
              <div className="compare-panels">
                <div className="panel-left">
                  <h4>替换后原文</h4>
                  <div className="text-content">
                    {contentLoading
                      ? "加载中..."
                      : chapterContent?.origBody || "暂无内容"}
                  </div>
                </div>
                <div className="panel-right">
                  <h4>改写结果</h4>
                  <div className="text-content">
                    {contentLoading
                      ? "加载中..."
                      : selectedChapter.status === "pending"
                        ? "等待处理..."
                        : selectedChapter.status === "processing"
                          ? "正在改写中..."
                          : chapterContent?.newBody || "暂无结果"}
                  </div>
                </div>
              </div>
            </>
          ) : (
            <div className="empty-state">选择左侧章节查看对比</div>
          )}
        </div>
      </div>

      {/* Done hint */}
      {novelStatus === "done" && (
        <div className="tip-banner success">
          {totalNovels > 1 ? "本书" : "全部章节"}处理完成！点击右侧按钮前往导出页面下载结果。
        </div>
      )}
      {totalNovels > 1 && batchNovelInfos.length > 0 && batchNovelInfos.every(
        (n) => n.status === "done" || n.status === "stopped"
      ) && (
        <div className="tip-banner success">
          批次内所有小说已处理完毕！
        </div>
      )}

      {/* Bottom: action buttons */}
      <div className="process-actions" data-testid="process-actions">
        <button
          className="action-btn pause-btn"
          disabled={!canPause}
          onClick={handlePause}
        >
          暂停
        </button>
        <button
          className="action-btn resume-btn"
          disabled={!canResume}
          onClick={handleResume}
        >
          继续
        </button>
        <button
          className="action-btn stop-btn"
          disabled={!canStop}
          onClick={handleStop}
        >
          停止
        </button>
        {(novelStatus === "done" || novelStatus === "stopped" || (
          totalNovels > 1 && batchNovelInfos.every(
            (n) => n.status === "done" || n.status === "stopped"
          )
        )) && (
          <button
            className="next-step-btn"
            onClick={() => useAppStore.getState().setStep(3)}
            style={{ marginLeft: "auto" }}
          >
            下一步：导出结果 &rarr;
          </button>
        )}
      </div>
    </div>
  );
}
