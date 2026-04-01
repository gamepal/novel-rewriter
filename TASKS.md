# 任务清单 · 墨工坊 v3.6

## 执行规则

1. 按顺序执行状态为 `[ ]` 的任务，前置任务未完成不得跳跃
2. 每个任务：实现 → 写测试 → 测试通过 → `[done]` → git commit → 追加 PROGRESS.md
3. 遇到阻塞：写入 BLOCKED.md，跳过当前任务，继续下一个可执行任务
4. 所有任务完成后输出：`ALL_TASKS_COMPLETE`

---

## P0-A 项目脚手架

- [done] T01 | 使用 create-tauri-app 初始化项目（React+TS+Vite），配置 sidecar 目录结构
- [done] T02 | 配置 Node.js sidecar：package.json、tsconfig、Jest、入口文件
- [done] T03 | 配置前端：Zustand、React Router、基础布局（三步线性流程 + 顶部系统设置入口）
- [done] T04 | 配置 Tauri 权限：文件读写、网络请求、app data 目录

## P0-B 数据层

- [done] T05 | 创建 SQLite schema（BatchTask / NovelTask / Chapter / Result / TaskEvent），开启 WAL 模式
- [done] T06 | 实现 CRUD：BatchTask（含 currentIndex、totalNovels）、NovelTask（含 consecutiveErrorCount、rerunQueue、tokenBudget）
- [done] T07 | 实现 CRUD：Chapter（含 chapterId、derivedFrom lineage）、Result（含 requestRetryCount、regenRetryCount、qualityFlags）
- [done] T08 | 实现 TaskEvent 写入（9 种事件类型）
- [done] T09 | 单元测试：所有 CRUD 覆盖率 ≥ 90%

## P0-C 状态机

- [done] T10 | 实现书级状态机（11 种状态，见 PRD §4.2）
- [done] T11 | 实现章节级状态机（6 种状态，见 PRD §4.1）
- [done] T12 | 单元测试：所有非法转移抛错，所有合法转移有覆盖

## P0-D 替换引擎

- [done] T13 | 实现 Aho-Corasick 硬替换（同起点最长优先，同长按规则表顺序）
- [done] T14 | 替换范围覆盖：正文 preprocessedBody、标题 preprocessedTitle、全局背景 preprocessedSynopsis
- [done] T15 | 单元测试：连环污染（A→B 且 B→C，原文 A 应得 B）；重叠命中（慕容复 / 慕容同存规则表）

## P0-E 供应商适配

- [done] T16 | 实现四个供应商的 API 调用适配（Anthropic / DeepSeek / 通义千问 / Kimi）
- [done] T17 | 实现错误分类：官方 429（RPM vs Daily）、401、欠费 400，无法识别时保守降级
- [done] T18 | 实现重试体系：requestRetryCount（最多 5 次）和 regenRetryCount（最多 3 次）两层独立
- [done] T19 | 单元测试：各供应商错误结构分类，保守降级场景

## P0-F 章节处理引擎

- [done] T20 | 实现上下文构建：向上追溯 done/review 取 newBody 末 500 字；中间有 error/skipped 取其 preprocessedBody 末 500 字；第 1 章省略前情模块
- [done] T21 | 实现 Prompt 拼接（系统设定 + 全局背景 + 前情 + 正文 + Prefill `　　`）
- [done] T22 | 实现字数偏差控制（动态阈值轻 10% / 中 15% / 重 20% + 绝对字数 100 字兜底）
- [done] T23 | 实现三类质量信号打标（专有名词泄露 / 段落重复 >50 字 / 提示词泄露）
- [done] T24 | 单章处理完整集成测试（硬替换 → Prompt → 调用 → 校验 → 入库）

## P0-G 队列调度

- [done] T25 | 实现批次串行调度器（批次内按书串行，章节按并发配置同时提交，默认并发 20）
- [done] T26 | 实现幽灵状态自愈（sidecar 启动时扫描 processing/stopping → queued/pending，已终态章节不重置）
- [done] T27 | 实现熔断逻辑（连续 5 章 error → paused_error，done/review/skipped 重置计数）
- [done] T28 | 实现预算熔断（totalTokens 超 tokenBudget → paused_budget）
- [done] T29 | 集成测试：断点续传（模拟中断后恢复，已完成章节不重复处理）
- [done] T30 | **[BUG #2 修复]** 实现单本完成后批次自动续跑：单本状态变为 done/stopped 后，调度器检查 `BatchTask.currentIndex + 1 < totalNovels`，若有下一本则将其从 queued 推进为 processing；批次全部完成后才触发终态
- [done] T31 | 集成测试：批次含 3 本小说，第 1 本完成后第 2 本自动开始，第 2 本完成后第 3 本自动开始，全部完成后批次终态

## P0-H 导出

- [done] T32 | 实现 .txt 流式导出（不落盘，review 章节首行插入提示，error 章节纯文本占位，支持全部 / 仅 done 两种范围）
- [done] T33 | 导出测试：review/error 占位正确，stopped 状态只导出已处理章节

## P0-I Tauri Commands & IPC

- [done] T34 | 实现 Tauri invoke commands：启动 / 暂停 / 停止 / 继续任务
- [done] T35 | 实现进度推送：Tauri event（前端监听）替代 WebSocket，断线重连
- [done] T36 | 实现文件导入 command（.txt，GBK 自动转码）
- [done] T37 | 实现导出 command（调用流式导出，写入用户选择路径）

## P0-J 前端步骤 1

- [done] T38 | 系统设置页：供应商选择（4 家预设）、模型列表、API Key 加密存储、测试连接、章节并发数（默认 20）、多本并发数（默认 1）、预算上限
- [done] T39 | 导入页：文件拖拽上传、粘贴文本、解析结果展示（章节数 / 字数 / 均章字数）
- [done] T40 | 章节列表：识别结果展示、删除操作、超长章节（>4,000 字）醒目标红阻止提交
- [done] T41 | 改写配置：书名、强度（轻 / 中 / 重）、约束开关、全局背景输入框
- [done] T42 | 替换规则：人物替换表 + 词汇替换表，AI 识别人物按钮
- [done] T43 | 确认页：任务摘要、Token 预估、使用声明勾选、开始前 5 项校验、开始按钮

## P0-K 前端步骤 2

- [done] T44 | 改写处理页：左侧章节列表（懒加载，状态图标）、右侧对比视图（单章）
- [done] T45 | 状态交互矩阵：6 种 paused_* 的主文案 / 副文案 / 按钮 / 建议动作
- [done] T46 | 暂停 / 继续 / 停止按钮（幂等处理，stopped 状态继续按钮置灰）
- [done] T47 | 实时 Token 消耗展示（累计值，步骤 2 顶部）
- [done] T48 | **[BUG #2 前端]** 批次进度展示：步骤 2 左侧顶部显示批次整体进度（第 N 本 / 共 M 本），当前本完成后自动刷新至下一本视图，不停留在完成页

## P0-L 前端步骤 3

- [done] T49 | 导出页：完成统计（done / review / error / skipped 计数）、全书字数对比
- [done] T50 | 待审核章节列表（序号 + 偏差比例 + 质量信号图标）
- [done] T51 | 导出选项（全部 / 仅 done）+ 下载按钮（调用 Tauri 文件保存对话框）
- [done] T52 | 批次整体进度：各本书级状态一览

## P0-M 打包

- [done] T53 | 配置 tauri.conf.json：应用名、图标、窗口尺寸、权限
- [done] T54 | macOS 打包测试（.dmg）— 当前为 Windows 环境，标记跳过
- [done] T55 | Windows 打包测试（.msi 或 .exe）

## P0-N 验收

- [done] T56 | 执行 PRD §12 P0 验收标准，重点验证 BUG #1（断点续传）和 BUG #2（批次自动续跑），输出报告到 VALIDATION_REPORT.md
