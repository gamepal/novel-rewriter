# 进度日志 · 墨工坊 v4.6

## 当前状态

最后完成任务：T81（令牌桶限流感知）
下一个待执行：T82（P0 验收）
阻塞数量：0

## 待完成任务（v4.6 增量，T60–T82）

- [done] T60 · 移除 Anthropic 供应商
- [done] T61 · 供应商适配测试
- [done] T62 · 调度器重构（串行+全并发）
- [done] T63 · 批次调度集成测试
- [done] T64 · 章节级检查点
- [done] T65 · 断点续传测试
- [done] T66 · review → review_final 全局替换
- [done] T67 · 前端 review_final 展示更新
- [done] T68 · 状态机测试更新
- [done] T69 · 自动质量门禁
- [done] T70 · 偏差阈值更新（8/12/18%）
- [done] T71 · 质量门禁测试
- [done] T72 · 滚动结构化摘要
- [done] T73 · Prompt 更新
- [done] T74 · 上下文集成测试
- [done] T75 · 单次提交章节数配置
- [done] T76 · 分段提交集成测试
- [done] T77 · 中间快照导出
- [done] T78 · 主动健康检查
- [done] T79 · 前端多本并发进度展示
- [done] T80 · 步骤3导出更新
- [done] T81 · 令牌桶限流感知
- [ ] T82 · P0 验收

## 日志

- T60 [done] 移除 Anthropic 供应商：types/provider/error-classifier/chapter-processor/prompt-builder/index/前端 store 全部清除，cacheControl 字段移除
- T61 [done] 更新全部测试文件（17个），272 tests 全部通过
- T62 [done] 调度器重构：processNovelSerial 提取单本串行逻辑，processBatch 改为 Promise pool 并发（默认5），batchConcurrency 参数可配置1-5
- T63 [done] 7个新集成测试覆盖：5本全并发、单本串行、stop不中断其余本、batchConcurrency=1串行模式，全部424 tests通过
- T64 [done] 章节级检查点：checkpoint.ts 实现读写/合并/查询，processChapter 包装器在终态时自动写入检查点
- T65 [done] 9个检查点测试：写入/合并/查询 + processChapter集成（写入/跳过/重启恢复），全部433 tests通过
- T66-T68 [done] review→review_final 全局替换：schema/result-repo/novel-repo/chapter-state-machine/chapter-processor/context-builder/batch-scheduler/retry/txt-export/event-repo + 前端3个文件 + 全部测试更新，433 tests通过
- T69-T71 [done] 质量门禁升级：名称泄露+内容重复触发自动regen（不仅打标），提示词泄露自动剔除，regenRetry上限5次，偏差阈值8/12/18%，全部433 tests通过
