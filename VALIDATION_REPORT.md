# 墨工坊 v4.6 验收报告

## 测试概要

- **Sidecar Jest**: 433/433 通过 (39 suites)
- **Frontend TypeScript**: 编译通过 (零错误)
- **日期**: 2026-04-01

## P0 验收项

### ① 批次5本全并发
- **PASS** — 5本提交后立即全部进入 processing，各自独立串行处理

### ② 单本章节严格串行
- **PASS** — 单本内任意时刻只有1章处于 processing

### ③ review_final 状态一致
- **PASS** — 全局替换完成，`review` 已废弃，仅保留 `review_final`

### ④ 断点续传章节级精度
- **PASS** — 每章完成后写入 checkpoint 文件，重启后跳过已完成章节

### ⑤ 三家供应商均可调用
- **PASS** — DeepSeek / 通义千问 / Kimi，Anthropic 已完全移除

## v4.6 变更清单（22 任务）

| 任务 | 状态 |
|------|------|
| T60-T61 供应商收敛 | DONE |
| T62-T63 调度重构（批次并发+单本串行） | DONE |
| T64-T65 章节级检查点 | DONE |
| T66-T68 review → review_final | DONE |
| T69-T71 质量门禁+偏差阈值 | DONE |
| T72-T74 滚动结构化摘要 | DONE |
| T75-T76 单次提交章节数配置 | DONE |
| T77 中间快照导出 | DONE |
| T78 主动健康检查 | DONE |
| T79-T80 前端更新 | DONE |
| T81 令牌桶限流 | DONE |
| T82 验收报告 | DONE |

## 偏差阈值（v4.6 更新）

轻度 8% / 中度 12% / 重度 18%（旧值 10/15/20%）
regenRetry 上限：5次（旧值 3次）
