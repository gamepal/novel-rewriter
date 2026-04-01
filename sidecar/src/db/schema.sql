-- 墨工坊 SQLite Schema
-- WAL mode must be enabled at connection time: PRAGMA journal_mode=WAL;

-- 系统配置（K-V 存储）
CREATE TABLE IF NOT EXISTS configs (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- 批次
CREATE TABLE IF NOT EXISTS batches (
  id            TEXT PRIMARY KEY,
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  current_index INTEGER NOT NULL DEFAULT 0,
  total_novels  INTEGER NOT NULL DEFAULT 0
);

-- 书级任务
CREATE TABLE IF NOT EXISTS novels (
  id                       TEXT PRIMARY KEY,
  batch_id                 TEXT NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  sort_order               INTEGER NOT NULL DEFAULT 0,
  orig_title               TEXT NOT NULL,
  new_title                TEXT NOT NULL DEFAULT '',
  total_chapters           INTEGER NOT NULL DEFAULT 0,
  status                   TEXT NOT NULL DEFAULT 'queued'
    CHECK (status IN (
      'queued','processing','reprocessing',
      'paused_user','paused_ratelimit','paused_ratelimit_daily',
      'paused_auth','paused_error','paused_budget',
      'stopping','stopped','done'
    )),
  rerun_queue              TEXT NOT NULL DEFAULT '[]',
  consecutive_error_count  INTEGER NOT NULL DEFAULT 0,
  token_budget             INTEGER,
  config_snapshot          TEXT NOT NULL DEFAULT '{}',
  done_count               INTEGER NOT NULL DEFAULT 0,
  review_final_count       INTEGER NOT NULL DEFAULT 0,
  error_count              INTEGER NOT NULL DEFAULT 0,
  skipped_count            INTEGER NOT NULL DEFAULT 0,
  total_prompt_tokens      INTEGER NOT NULL DEFAULT 0,
  total_completion_tokens  INTEGER NOT NULL DEFAULT 0,
  rolling_context          TEXT NOT NULL DEFAULT '{}'
);

CREATE INDEX IF NOT EXISTS idx_novels_batch ON novels(batch_id);

-- 章节
CREATE TABLE IF NOT EXISTS chapters (
  chapter_id         TEXT PRIMARY KEY,
  novel_id           TEXT NOT NULL REFERENCES novels(id) ON DELETE CASCADE,
  source_chapter_id  TEXT,
  derived_from       TEXT NOT NULL DEFAULT '[]',
  idx                INTEGER NOT NULL,
  orig_title         TEXT NOT NULL DEFAULT '',
  preprocessed_title TEXT NOT NULL DEFAULT '',
  orig_body          TEXT NOT NULL DEFAULT '',
  preprocessed_body  TEXT NOT NULL DEFAULT '',
  orig_words         INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_chapters_novel ON chapters(novel_id);
CREATE INDEX IF NOT EXISTS idx_chapters_novel_idx ON chapters(novel_id, idx);

-- 改写结果
CREATE TABLE IF NOT EXISTS results (
  chapter_id          TEXT PRIMARY KEY REFERENCES chapters(chapter_id) ON DELETE CASCADE,
  novel_id            TEXT NOT NULL REFERENCES novels(id) ON DELETE CASCADE,
  new_body            TEXT NOT NULL DEFAULT '',
  new_words           INTEGER NOT NULL DEFAULT 0,
  word_diff_pct       REAL NOT NULL DEFAULT 0,
  status              TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','processing','done','review_final','error','skipped')),
  request_retry_count INTEGER NOT NULL DEFAULT 0,
  regen_retry_count   INTEGER NOT NULL DEFAULT 0,
  stop_reason         TEXT,
  prompt_tokens       INTEGER NOT NULL DEFAULT 0,
  completion_tokens   INTEGER NOT NULL DEFAULT 0,
  error               TEXT,
  failure_type        TEXT
    CHECK (failure_type IS NULL OR failure_type IN (
      'max_tokens','empty','truncated','api_error','word_count','quality'
    )),
  quality_flags       TEXT NOT NULL DEFAULT '[]',
  possibly_affected   INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_results_novel ON results(novel_id);
CREATE INDEX IF NOT EXISTS idx_results_status ON results(novel_id, status);

-- 任务事件日志
CREATE TABLE IF NOT EXISTS task_events (
  id            TEXT PRIMARY KEY,
  novel_task_id TEXT NOT NULL REFERENCES novels(id) ON DELETE CASCADE,
  chapter_id    TEXT,
  event_type    TEXT NOT NULL
    CHECK (event_type IN (
      'chapter_started','chapter_succeeded','chapter_review_final',
      'chapter_failed','chapter_skipped','chapter_regen_error',
      'novel_paused','novel_resumed','novel_stopped','novel_completed',
      'export_requested'
    )),
  timestamp     TEXT NOT NULL DEFAULT (datetime('now')),
  meta          TEXT DEFAULT '{}'
);

CREATE INDEX IF NOT EXISTS idx_events_novel ON task_events(novel_task_id);
CREATE INDEX IF NOT EXISTS idx_events_chapter ON task_events(chapter_id);
