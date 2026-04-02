# 墨工坊 · 长文本精修工具 v4.7

## 技术栈

- 桌面框架：Tauri 2.x（Rust 主进程 + WebView 前端）
- 前端：React 18 + Vite + TypeScript + Zustand
- 后端逻辑：Node.js sidecar（AI 调用 / 串行调度 / SQLite）
- 数据库：SQLite（better-sqlite3，WAL 模式，必须启用）
- 测试：Vitest（前端）+ Jest（sidecar）
- 打包：tauri build → macOS .dmg / Windows .msi

## 目录结构

```
src-tauri/          Rust 主进程
sidecar/
  src/
    db/             数据库 CRUD
    engine/
      replacer.ts   Aho-Corasick 替换引擎
      scheduler.ts  调度器（单本严格串行，批次多本并发）
      processor.ts  单章处理流程
      context.ts    滚动结构化摘要（人物状态表 + 剧情摘要）
      quality.ts    自动质量门禁（regenRetry x5）
      checkpoint.ts 章节级检查点读写
    providers/      三家供应商 API 适配
    routes/         REST API
  __tests__/
src/                React 前端
  components/
    Step1/
    Step2/
    Step3/
  stores/
tests/e2e/
```

## 核心约束（不得违反）

- 支持供应商：DeepSeek / 通义千问（Qwen）/ Kimi，三家仅此三家
- 前端不直接调用 AI 模型 API，必须通过 sidecar 代理
- 章节正文不存数据库，存文件系统（app data 目录）
- 单本内章节严格串行：任何时刻单本只有 1 章处于 processing
- 批次默认全并发：5 本批次提交后全部立即进入 processing
- 字数统计：`[...text].filter(c => !/\s/.test(c)).length`，前后端同一函数
- HTTP Client 超时 >= 180 秒；max_tokens >= 8192
- SQLite 必须执行 PRAGMA journal_mode=WAL
- 章节终态：done / review_final / error / skipped（review 已废弃）
- 偏差阈值：轻度 8% / 中度 12% / 重度 18%
- regenRetry 上限：5 次，耗尽标记 review_final
- API Key 加密存储，接口仅返回掩码

## 供应商预设（固定）

| 供应商 | 推荐模型 | Base URL |
|--------|----------|----------|
| DeepSeek（推荐） | DeepSeek-V3 | https://api.deepseek.com |
| 通义千问 | qwen-max | https://dashscope.aliyuncs.com/compatible-mode/v1 |
| Kimi | moonshot-v1-32k | https://api.moonshot.cn/v1 |

三家均使用 OpenAI 兼容接口，无 Prompt Caching。

## 调度规则

- 批次内多本默认全并发（默认 5），各本独立串行
- 单本内章节严格串行，任何并发均不允许
- 检查点粒度：章节级，每章完成后写入
- 断点续传：重启后读章节检查点，跳过已有终态章节

## v4.6 关键变更（相对 v3.6）

| 项目 | v3.6 | v4.6 |
|------|------|------|
| 供应商 | 4家含Anthropic | DeepSeek/Qwen/Kimi |
| 批次并发默认 | 1 | 5 |
| 单本章节 | 并发20 | 严格串行 |
| 质量终态 | review | review_final |
| regenRetry | 3次 | 5次 |
| 偏差阈值 | 10/15/20% | 8/12/18% |
| 上下文 | 末500字 | 滚动摘要 |
| 质量门禁 | 打标 | 自动重生成 |

## 完成标准

- 每个任务必须有对应测试且通过才算完成
- 每完成一个任务立即 git add -A && git commit
- 遇到无法解决的问题写入 BLOCKED.md，跳过继续

## 禁止事项

- 不添加第四家供应商
- 不实现单本章节并发
- 不使用 review 状态（只用 review_final）
- 不实现窗口级调度（BatchWindow 已废弃）
- 不修改 PRD.md
- 不修改已标记 [done] 的任务
