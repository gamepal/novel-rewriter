# 墨工坊 · 长文本精修工具

面向内容从业者的单本小说 AI 改写桌面工具。导入百万字级原著，配置改写规则后由 AI 逐章自动改写，输出整本纯文本文件。

## 技术栈

- **桌面框架**: Tauri 2.x (Rust 后端 + WebView 前端)
- **前端**: React 19 + Vite + TypeScript + Zustand
- **后端**: Node.js sidecar (任务队列、AI API 调用、SQLite)
- **数据库**: SQLite (better-sqlite3, WAL 模式)

## 开发

```bash
# 安装依赖
npm install
cd sidecar && npm install && cd ..

# 开发模式
npm run tauri dev

# 构建
npm run tauri build
```

## 项目结构

```
src/            React 前端
src-tauri/      Rust Tauri 主进程
sidecar/        Node.js 后端 (任务队列、AI、DB)
tests/          各层测试
```
