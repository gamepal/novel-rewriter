# 墨工坊 · 长文本精修工具 · Desktop APP

## 技术栈
- 桌面框架：Tauri 2.x（Rust 后端 + WebView 前端）
- 前端：React 18 + Vite + TypeScript
- 后端逻辑：Rust（Tauri commands）+ Node.js sidecar（AI调用/队列）
- 数据库：SQLite（better-sqlite3，WAL模式）
- 测试：Vitest（前端）+ Jest（sidecar）+ Rust test（Tauri commands）
- 打包：tauri build（生成各平台安装包）

## 架构说明
- Tauri 主进程（Rust）：窗口管理、文件系统、系统托盘
- Node.js sidecar：任务队列、AI API 调用、SQLite 读写
- React 前端：UI 展示，通过 Tauri invoke 与 sidecar 通信
- 长任务（8-12h）在 sidecar 进程中运行，关闭窗口不中断

## 核心约束（不得违反）
- 前端不直接调用 AI 模型 API
- 章节正文不存数据库，存 app data 目录下的文件系统
- 字数统计：Unicode 字符数去空白，前后端使用同一工具函数
- HTTP Client 超时不低于 180s
- max_tokens 不低于 8192
- SQLite 初始化必须开启 WAL 模式
- 状态机以 PRD.md §4 为唯一来源，不得自行增减状态
- API Key 加密存储（使用 Tauri stronghold 或 keytar）
- 打包产物必须支持 macOS / Windows

## 目录结构
src-tauri/        Rust Tauri 主进程
sidecar/          Node.js 后端（任务队列、AI、DB）
src/              React 前端
src/components/   UI 组件（Step1/Step2/Step3）
src/stores/       状态管理（Zustand）
tests/            各层测试

## 完成标准
- 每个任务必须有对应测试且通过才算完成
- 每完成一个任务立即 git commit
- 遇到无法解决的问题写入 BLOCKED.md，跳过继续

## 禁止事项
- 不删除数据库文件和用户数据
- 不修改 PRD.md
- 不修改已标记 [done] 的任务