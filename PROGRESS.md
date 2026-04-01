# 进度日志 · 墨工坊 v3.6

## 当前状态

最后完成任务：T55（Windows 打包测试）
下一个待执行：T30（BUG #2 修复 - 批次自动续跑）
阻塞数量：0

## 待完成任务

- [ ] T30 · BUG #2 修复（调度器续跑逻辑）
- [ ] T31 · 批次自动续跑集成测试
- [ ] T48 · 前端批次进度展示
- [ ] T56 · P0 验收 & 报告输出

## 日志

- T30 [done] BUG #2 修复：batch-scheduler 单本 done/stopped 后自动续跑下一本，不再提前退出整个批次
- T31 [done] 集成测试：3本小说批次自动续跑，包含 done/stopped/resume 场景
- T48 [done] 前端批次进度展示：store 增加批次追踪状态，sidecar 增加 batch-novel-change 事件，Step2 自动切换下一本视图
