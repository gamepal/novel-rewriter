# 墨工坊 · 长文本精修工具 v3.6

## 技术栈

- 桌面框架：Tauri 2.x（Rust 主进程 + WebView 前端）
- 前端：React 18 + Vite + TypeScript + Zustand
- 后端逻辑：Node.js sidecar（AI 调用 / 队列调度 / SQLite）
- 数据库：SQLite（better-sqlite3，WAL 模式，必须启用）
- 测试：Vitest（前端）+ Jest（sidecar）
- 打包：tauri build → macOS .dmg / Windows .msi

## 目录结构

```
src-tauri/          Rust Tauri 主进程
sidecar/            Node.js 后端（任务队列、AI、DB）
  src/
    db/             数据库 CRUD
    engine/         替换引擎、章节处理、调度器
    providers/      四个供应商 API 适配
    routes/         REST API
  __tests__/
src/                React 前端
  components/
    Step1/          导入 & 配置
    Step2/          改写处理
    Step3/          导出
  stores/           Zustand 状态
tests/e2e/          端对端测试
```

## 核心约束（不得违反）

- 前端不直接调用 AI 模型 API，必须通过 sidecar 代理
- 章节正文（origBody / newBody）不存数据库，存文件系统（app data 目录）
- 字数统计：`[...text].filter(c => !/\s/.test(c)).length`，前后端使用同一工具函数
- HTTP Client 超时不低于 180 秒
- max_tokens 不低于 8192
- SQLite 初始化必须执行 `PRAGMA journal_mode=WAL`
- 状态机以 PRD.md §4 为唯一来源，不得自行增减状态枚举
- API Key 加密存储（Tauri stronghold 或 keytar），接口仅返回掩码

## 供应商预设

| 供应商 | Base URL | 代表模型 |
|--------|----------|---------|
| Anthropic | https://api.anthropic.com | claude-sonnet-4-5 |
| DeepSeek | https://api.deepseek.com | deepseek-chat / deepseek-reasoner |
| 通义千问 | https://dashscope.aliyuncs.com/compatible-mode/v1 | qwen-max |
| Kimi | https://api.moonshot.cn/v1 | moonshot-v1-32k |

## 并发配置（v3.6 默认值）

- 单本章节并发数：默认 20，范围 1–20（I/O 密集，CPU 不是瓶颈）
- 批次多本并发数：默认 1，范围 1–5
- 单本完成后调度器必须自动检查 BatchTask.novels[currentIndex+1]，有则推进下一本

## BUG 修复记录（v3.6 必须验证）

- BUG #1：服务重启后已完成章节不重复处理，从 pending 章节续跑
- BUG #2：单本完成后批次自动继续下一本，不提前终止

## 完成标准

- 每个任务必须有对应测试且通过才算完成
- 每完成一个任务立即 git add -A && git commit
- 遇到无法解决的问题写入 BLOCKED.md，跳过继续

## 禁止事项

- 不删除数据库文件和用户数据
- 不修改 PRD.md
- 不修改已标记 [done] 的任务状态
- 不在单个任务中实现超过 PRD 范围的功能
