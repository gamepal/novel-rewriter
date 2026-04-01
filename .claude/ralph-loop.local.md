---
active: true
iteration: 1
max_iterations: 10
completion_promise: "ALL_TASKS_COMPLETE"
started_at: "2026-04-01T11:55:30Z"
---


读取 CLAUDE.md、PRD.md、TASKS.md、PROGRESS.md，进入自主开发模式。

执行循环：
1. 从 TASKS.md 找第一个 [ ] 任务
2. 读 PRD.md 对应章节作为实现依据
3. 先写测试，再写实现，运行测试，失败则修复（最多重试 3 次）
4. 测试通过后：TASKS.md 改为 [done]，git add -A，git commit，PROGRESS.md 追加一行
5. 回到第 1 步

阻塞处理：写入 BLOCKED.md，跳过，继续下一任务。
全部完成后输出：ALL_TASKS_COMPLETE

