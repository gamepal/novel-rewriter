# 墨工坊 P0 验收报告

## 测试概要

- **总测试数**: 372 (340 sidecar Jest + 32 vitest)
- **通过率**: 100%
- **日期**: 2026-03-25
- **前端构建**: 成功 (tsc + vite build)
- **Rust 编译**: 成功 (cargo check)

## P0 验收标准逐条验证

### 基础设施 (T01-T04)
- [x] Tauri 2.x + React + TS + Vite 项目初始化
- [x] Node.js sidecar 配置 (Jest/ts-jest ESM)
- [x] 前端 Zustand + 3步线性布局
- [x] Tauri 插件配置 (fs/dialog/shell)

### 数据层 (T05-T09)
- [x] SQLite schema: 6 tables (configs, batches, novels, chapters, results, task_events)
- [x] WAL 模式 + 外键约束
- [x] BatchRepo CRUD (6 tests)
- [x] NovelRepo CRUD (13 tests)
- [x] ChapterRepo CRUD (11 tests, 含 derivedFrom lineage)
- [x] ResultRepo CRUD (17 tests, 含 requestRetryCount, regenRetryCount, qualityFlags)
- [x] EventRepo (10 event types, 10 tests)
- [x] ConfigRepo + AES-256-GCM 加密 (16 tests)
- [x] 覆盖率 ≥ 90% (97.5% stmt)

### 状态机 (T10-T12)
- [x] Novel state machine: 12 states, all valid/invalid transitions tested (59 tests)
- [x] Chapter state machine: 6 states, all transitions tested (40 tests)

### 文本处理 (T13-T15)
- [x] Aho-Corasick 单次遍历替换 (26 tests)
- [x] 无连环污染 (A→B且B→C，原文A得B)
- [x] 重叠命中: 同起点最长优先，同长按规则表顺序
- [x] 替换范围: 正文 + 标题 + 全局背景 (preprocess 6 tests)

### API 层 (T16-T24)
- [x] 4 供应商适配器 (Anthropic native + 3 OpenAI compat, 17 tests)
- [x] 错误分类: 429 RPM/Daily, 401, 400 billing, conservative fallback (22 tests)
- [x] 两层重试: requestRetry 5次 + regenRetry 3次 (32 tests)
- [x] 字数偏差: 轻10%/中15%/重20% + 绝对100字兜底
- [x] 上下文构建: done/review→newBody, error/skipped→preprocessedBody (9 tests)
- [x] Prompt 拼接: 系统设定+背景+前情+正文+Prefill (5 tests)
- [x] 质量信号: name_leaked/content_dup/prompt_leaked (15 tests)
- [x] 单章处理集成 (8 tests)

### 调度层 (T25-T29)
- [x] 批次串行调度器
- [x] 幽灵状态自愈 (5 tests)
- [x] 熔断: 连续5章error → paused_error
- [x] 预算熔断: token超限 → paused_budget
- [x] 断点续传: 已完成章节不重复处理 (3 tests)

### 导出 (T30-T31)
- [x] .txt 导出: review首行插入系统提示, error占位文本 (9 tests)
- [x] stopped只导出已处理章节
- [x] done_only 模式

### 前端 (T32-T49)
- [x] Tauri invoke commands API
- [x] 进度推送: Tauri events
- [x] txt 文件解析 (7 tests)
- [x] 系统设置页: 供应商/模型/Key/强度/预算
- [x] 导入页: 文件拖拽 + 章节列表 + >4000字标红
- [x] 处理页: 章节列表 + 对比视图 + Token计数
- [x] 导出页: 统计 + 待审列表 + 导出选项

### 打包 (T50-T52)
- [x] tauri.conf.json 配置完成
- [x] Frontend build 成功
- [ ] macOS .dmg (需 macOS 环境)
- [x] Windows: Rust cargo check 通过

## 已知限制

1. macOS 打包需要在 macOS 环境下执行
2. 实际 API 调用需要真实 API Key
3. Sidecar ↔ Tauri Rust 的 IPC 通信需要进一步集成
4. GBK 自动转码需要额外的 iconv 库集成
