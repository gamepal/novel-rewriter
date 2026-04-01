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
  type ChapterContent,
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
    currentNovelIndex,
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
        if (event.chapterId && event.data) {
          const d = event.data as Record<string, unknown>;
          updateChapter(event.chapterId, {
            status: d.status as import("../store/useProcessStore").ChapterStatus | undefined,
            newWords: (d.newWords as number) ?? undefined,
            qualityFlags: (d.qualityFlags as string[]) ?? undefined,
          });
          const currentSelected = useProcessStore.getState().selectedChapterId;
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
        setNovelStatus(event.status as NovelProcessStatus);
      });
      if (mounted) unsubStatus = unsub2; else unsub2();

      const unsub3 = await onBatchError((event) => {
        if (!mounted) return;
        setBatchError(event.error);
      });
      if (mounted) unsubBatchError = unsub3; else unsub3();

      const unsub4 = await onBatchNovelChange(async (event) => {
        if (!mounted) return;
        setCurrentNovelIndex(event.currentIndex);
        // Auto-switch to the new novel's view
        const store = useProcessStore.getState();
        if (event.novelId !== store.novelId) {
          setNovelId(event.novelId);
          setNovelStatus("processing");
          setTokenCounts(0, 0);
          try {
            const chapterList = await listNovelChapters(event.novelId);
            if (!mounted) return;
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
            // chapters will update via progress events
          }
        }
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
  }, [updateChapter, setNovelStatus, setTokenCounts, setNovelId, setChapters, setCurrentNovelIndex, setBatchInfo]);

  const doneCount = chapters.filter((c) => c.status === "done").length;
  const reviewCount = chapters.filter((c) => c.status === "review_final").length;
  const errorCount = chapters.filter((c) => c.status === "error").length;
  const totalCount = chapters.length;

  const selectedChapter = chapters.find(
    (c) => c.chapterId === selectedChapterId
  );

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
      // Store batch info for progress tracking
      setBatchInfo(
        result.batchId,
        result.novels.map((n, i) => ({
          novelId: n.novelId,
          title: batchNovels[i].newTitle || batchNovels[i].fileName,
        }))
      );
      setCurrentNovelIndex(0);
      // Set first novel as active with real DB chapter IDs
      const firstNovel = result.novels[0];
      setNovelId(firstNovel.novelId);
      setNovelStatus("queued");
      // Initialize chapter list with real IDs from database
      const realChapters = firstNovel.chapters.map((ch) => ({
        chapterId: ch.chapterId,
        idx: ch.idx,
        title: ch.title,
        origWords: ch.origWords,
        newWords: 0,
        status: "pending" as const,
        qualityFlags: [] as string[],
      }));
      setChapters(realChapters);
      // Start processing
      await startBatch(result.batchId);
      setNovelStatus("processing");
    } catch (err) {
      setStartError(`启动失败：${err instanceof Error ? err.message : String(err)}`);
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

        {!hasNovels ? (
          <div className="empty-guide">
            <div className="empty-guide-icon">&#9998;</div>
            <div className="empty-guide-title">尚未导入小说</div>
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
          {/* Batch progress indicator */}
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
                  const isActive = i === currentNovelIndex;
                  const statusIcon =
                    info.status === "done" ? "●" :
                    info.status === "processing" ? "◉" :
                    info.status?.startsWith("paused_") ? "◆" :
                    info.status === "stopped" ? "✕" :
                    "○";
                  return (
                    <div
                      key={i}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 6,
                        fontWeight: isActive ? 600 : 400,
                        color: isActive ? "#1e40af" : "#6b7280",
                        fontSize: 12,
                        cursor: "pointer",
                      }}
                    >
                      <span>{statusIcon}</span>
                      <span>{info.title || `Book ${i + 1}`}</span>
                      {info.status && (
                        <span style={{ fontSize: 11, opacity: 0.7 }}>
                          ({info.status === "done" ? "完成" :
                            info.status === "processing" ? "处理中" :
                            info.status === "stopped" ? "已停止" :
                            info.status?.startsWith("paused_") ? "已暂停" :
                            "排队中"})
                        </span>
                      )}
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
              {ch.qualityFlags.length > 0 && (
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
          全部章节处理完成！点击右侧按钮前往导出页面下载结果。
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
        {(novelStatus === "done" || novelStatus === "stopped") && (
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
