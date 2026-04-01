# 任务清单 · 墨工坊 v4.6

## 执行规则

1. 按顺序执行状态为 `[ ]` 的任务，前置未完成不得跳跃
2. 每个任务：实现 → 写测试 → 测试通过 → `[done]` → git commit → 追加 PROGRESS.md
3. 遇到阻塞：写入 BLOCKED.md，跳过当前任务，继续下一个
4. 所有任务完成后输出：`ALL_TASKS_COMPLETE`

---

## P0-A ～ P0-L（v3.6 已完成，保留记录）

- [done] T01–T55 | v3.6 全部任务（脚手架/数据层/状态机/替换引擎/供应商/章节引擎/调度/导出/IPC/前端/打包）

---

## P1-A 供应商收敛（移除 Anthropic，仅保留三家）

- [done] T60 | 移除 Anthropic 供应商适配代码；保留 DeepSeek / 通义千问 / Kimi 三家；更新供应商选择 UI（仅展示三家，无自定义选项）
- [done] T61 | 单元测试：三家供应商 API 调用适配正确；Anthropic 相关代码已清除

## P1-B 调度模型重构（章节严格串行 + 批次默认全并发）

- [done] T62 | 重构调度器（scheduler.ts）：单本内章节严格串行（移除旧的章节并发逻辑）；批次内多本默认全并发（并发数默认 5，可配置 1–5）；单本完成后批次内其余书继续（BUG #2 修复验证）
- [done] T63 | 集成测试：5本批次提交后全部立即进入 processing；单本内任意时刻只有 1 章处于 processing；单本完成后其余本不中断

## P1-C 章节级检查点（替换窗口级检查点）

- [done] T64 | 实现章节级检查点（checkpoint.ts）：每章完成后写入 `checkpoint_book{id}.json`，记录各章终态；服务重启后读取检查点，已有终态（done/review_final/error/skipped）的章节跳过不重处理
- [done] T65 | 单元测试：模拟服务重启，已完成章节不重复处理，中断章节从头续跑

## P1-D 状态机统一（review → review_final）

- [done] T66 | 全局替换：将代码库中所有 `review` 状态枚举、数据库字段、前端展示替换为 `review_final`；Result.status 枚举更新为 `done | review_final | error | skipped`；NovelTask 统计字段 `reviewCount` 改为 `reviewFinalCount`
- [done] T67 | 更新前端进度条、步骤3统计、导出标注（`review_final` 章节首行插入「【系统提示：本章需人工确认】」）
- [done] T68 | 单元测试：所有引用 `review` 的测试用例更新为 `review_final`；熔断计数重置条件包含 `review_final`

## P1-E 自动质量门禁（替换打标逻辑）

- [done] T69 | 实现质量门禁（quality.ts）：专有名词泄露、段落重复（>50字）触发自动 regenRetry；提示词泄露后处理自动剔除；regenRetry 上限统一为 5 次；耗尽后标记 `review_final`
- [done] T70 | 更新偏差阈值：轻度 8% / 中度 12% / 重度 18%（移除旧值 10/15/20%）
- [done] T71 | 单元测试：专有名词泄露触发重生成；5次耗尽标记 review_final；提示词泄露被自动剔除不触发重试

## P1-F 滚动结构化摘要（上下文增强）

- [done] T72 | 实现滚动上下文（context.ts）三层结构：① 前章末500字 ② 人物状态表（每章更新，≤300字） ③ 剧情节点摘要（每10章生成，≤200字）；每章完成后调用轻量 Prompt 提取人物状态变化并合并到全局状态表
- [done] T73 | 更新 Prompt 拼接（§7.2）：前情提要从"末500字"替换为三层滚动摘要；NovelTask 数据结构增加 `rollingContext` 字段
- [done] T74 | 集成测试：100章处理后人物状态表包含主要角色；第50章前情提要中包含第1–10章剧情摘要

## P1-G 单次提交章节数配置化

- [done] T75 | 系统设置新增「单次提交章节数」配置项（1–100，默认 20）；更新 BatchTask 调度逻辑，按提交章节数分段处理；前端配置面板展示此选项
- [done] T76 | 集成测试：设置提交章节数=20，提交100章书本，分5次自动提交，每次20章

## P1-H 中间快照导出

- [done] T77 | 实现中间快照：每完成50章自动生成阶段快照文件（`书名_第001-050章_快照.txt`）；步骤3展示可下载的快照列表；快照保留至任务删除

## P1-I 主动健康检查

- [done] T78 | 实现健康检查（每60秒）：API Key 有效性 ping、SQLite 写锁检测、内存占用检测（>512MB 暂停）；异常时提前进入对应 paused_* 状态；前端收到健康检查异常时展示提示

## P1-J 前端同步更新

- [done] T79 | 步骤2进度展示更新：同时展示5本书的处理进度（各自独立进度条）；状态图标区分 done / review_final / error / processing
- [done] T80 | 步骤3导出更新：统计栏显示 `reviewFinalCount`；导出选项文案更新；review_final 章节首行标注格式更新

## P1-K 令牌桶限流感知

- [done] T81 | 实现令牌桶（tokenBucket.ts）：目标消耗 RPM 额度的 80%；调度器在发起 API 请求前检查令牌余量，不足则等待；减少被动 429

## P0-N 验收

- [done] T82 | 执行 PRD §12 P0 验收标准，重点验证：① 批次5本全并发 ② 单本章节严格串行 ③ review_final 状态一致 ④ 断点续传章节级精度 ⑤ 三家供应商均可调用；输出报告到 VALIDATION_REPORT.md
