# 墨工坊 · 自动化测试用例

> 基于 PRD v3.1 §12 P0 验收标准设计，供 Claude Code 实现自动化测试使用。
> 测试框架：Jest（sidecar）+ Vitest（前端）+ Rust test（Tauri commands）

---

## 一、单元测试

### UT-01 字数统计工具

```
测试文件：sidecar/__tests__/utils/wordCount.test.ts

TC-UT-01-01 基础中文计数
  输入：'你好世界'
  期望：4

TC-UT-01-02 去空白字符
  输入：'你 好\n世\t界'
  期望：4

TC-UT-01-03 中英混合
  输入：'Hello 世界'
  期望：7（H-e-l-l-o-世-界）

TC-UT-01-04 空字符串
  输入：''
  期望：0

TC-UT-01-05 全空白
  输入：'   \n\t  '
  期望：0

TC-UT-01-06 全角空格不计入
  输入：'　　正文内容'
  期望：4（全角空格视为空白）

TC-UT-01-07 前后端一致性
  对同一字符串，sidecar 与前端工具函数返回值完全相同
```

---

### UT-02 Aho-Corasick 替换引擎

```
测试文件：sidecar/__tests__/engine/replacer.test.ts

TC-UT-02-01 基础单条替换
  规则：[{from:'萧炎', to:'云天'}]
  输入：'萧炎站在山顶'
  期望：'云天站在山顶'

TC-UT-02-02 连环污染防护（核心）
  规则：[{from:'张三', to:'李四'}, {from:'李四', to:'王五'}]
  输入：'张三和李四'
  期望：'李四和王五'
  说明：原文中的"张三"替换为"李四"后不再被替换为"王五"

TC-UT-02-03 同起点最长优先
  规则：[{from:'慕容', to:'林'}, {from:'慕容复', to:'叶枫'}]
  输入：'慕容复来了'
  期望：'叶枫来了'（最长匹配优先）

TC-UT-02-04 同起点同长度按规则表顺序
  规则：[{from:'AB', to:'XX'}, {from:'AB', to:'YY'}]
  输入：'AB'
  期望：'XX'（第一条规则优先）

TC-UT-02-05 多处命中
  规则：[{from:'萧炎', to:'云天'}]
  输入：'萧炎见到了萧炎的师父'
  期望：'云天见到了云天的师父'

TC-UT-02-06 替换范围：正文
  传入 preprocessedBody 输出应含替换结果

TC-UT-02-07 替换范围：标题
  传入 preprocessedTitle 输出应含替换结果

TC-UT-02-08 替换范围：全局背景
  传入 preprocessedSynopsis 输出应含替换结果

TC-UT-02-09 三处使用同一规则集
  同一替换规则对正文/标题/背景的处理结果一致

TC-UT-02-10 空规则表
  规则：[]
  输入：任意文本
  期望：原文不变

TC-UT-02-11 单字替换不误杀长词
  规则：[{from:'林', to:'火'}]
  输入：'树林里的林动'
  期望：'树火里的火动'（注：这是预期行为，用于记录边界）
  说明：PRD 建议用户填写2字以上专有名词规避此问题
```

---

### UT-03 章节级状态机

```
测试文件：sidecar/__tests__/stateMachine/chapterSM.test.ts

TC-UT-03-01 合法转移：pending → processing
  期望：成功

TC-UT-03-02 合法转移：processing → done
  期望：成功

TC-UT-03-03 合法转移：processing → review
  期望：成功

TC-UT-03-04 合法转移：processing → error
  期望：成功

TC-UT-03-05 合法转移：processing → skipped
  期望：成功

TC-UT-03-06 合法转移：review → pending（用户触发重跑）
  期望：成功

TC-UT-03-07 合法转移：error → pending（用户触发重跑）
  期望：成功

TC-UT-03-08 非法转移：done → processing
  期望：抛出错误（done 为终态）

TC-UT-03-09 非法转移：skipped → pending
  期望：抛出错误（skipped 为终态）

TC-UT-03-10 非法转移：pending → done（跳过processing）
  期望：抛出错误

TC-UT-03-11 非法转移：done → review
  期望：抛出错误

TC-UT-03-12 统计独立计数
  done/review/error/skipped 四项互不包含，总和等于已处理章节数
```

---

### UT-04 书级状态机

```
测试文件：sidecar/__tests__/stateMachine/novelSM.test.ts

TC-UT-04-01 合法：queued → processing
TC-UT-04-02 合法：processing → paused_user
TC-UT-04-03 合法：processing → paused_ratelimit_daily
TC-UT-04-04 合法：processing → paused_auth
TC-UT-04-05 合法：processing → paused_error
TC-UT-04-06 合法：processing → paused_budget
TC-UT-04-07 合法：processing → stopping
TC-UT-04-08 合法：stopping → stopped
TC-UT-04-09 合法：processing → done（最后一章完成）
TC-UT-04-10 合法：paused_user → processing（用户继续）
TC-UT-04-11 合法：paused_auth → processing（Key更新后继续）
TC-UT-04-12 合法：paused_ratelimit_daily → processing（自动恢复）
TC-UT-04-13 合法：paused_budget → processing（用户确认继续）
TC-UT-04-14 合法：paused_error → processing（用户确认继续）
TC-UT-04-15 合法：paused_error → stopped（用户选择终止）

TC-UT-04-16 非法：done → processing（终态不可离开）
  期望：抛出错误

TC-UT-04-17 非法：stopped → processing（不经重新开始）
  期望：抛出错误

TC-UT-04-18 非法：queued → done（跳跃）
  期望：抛出错误

TC-UT-04-19 paused_* 不计入处理时长
  进入任意 paused_* 状态期间，处理时长计数不增加

TC-UT-04-20 paused_budget 不中断批次其他本
  当前本进入 paused_budget 后，批次内下一本任务不受影响
```

---

### UT-05 连续失败熔断计数

```
测试文件：sidecar/__tests__/engine/circuitBreaker.test.ts

TC-UT-05-01 连续5章 error 触发熔断
  序列：error, error, error, error, error
  期望：第5章后书级状态变为 paused_error

TC-UT-05-02 中间出现 done 重置计数
  序列：error, error, done, error, error, error
  期望：不触发熔断（最后连续3次，未达5次）

TC-UT-05-03 中间出现 review 重置计数
  序列：error, error, error, review, error, error
  期望：不触发熔断

TC-UT-05-04 中间出现 skipped 重置计数
  序列：error, error, error, skipped, error, error, error, error
  期望：不触发熔断（skipped后重新计数，最后4次）

TC-UT-05-05 review 不参与熔断计数
  序列：review, review, review, review, review
  期望：不触发熔断（review不计入）

TC-UT-05-06 consecutiveErrorCount 持久化
  写入数据库，模拟服务重启后读取，值保持不变

TC-UT-05-07 熔断后批次其他本继续
  当前本触发 paused_error 后，批次内下一本自动开始处理
```

---

### UT-06 错误分类

```
测试文件：sidecar/__tests__/engine/errorClassifier.test.ts

TC-UT-06-01 官方 Anthropic 429 - RPM 类型 → paused_ratelimit
  输入：{status: 429, body: {error: {type: 'rate_limit_error', message: 'Rate limit exceeded'}}}
  期望：paused_ratelimit，不消耗 requestRetryCount

TC-UT-06-02 官方 Anthropic 429 - Daily 类型 → paused_ratelimit_daily
  输入：{status: 429, body: {error: {message: '...daily...quota...'}}}
  期望：paused_ratelimit_daily

TC-UT-06-03 官方 401 → paused_auth
  期望：paused_auth，不消耗 requestRetryCount

TC-UT-06-04 官方 400 含欠费关键词 → paused_auth
  输入：{status: 400, body: {error: {message: 'insufficient_quota'}}}
  期望：paused_auth

TC-UT-06-05 DeepSeek 429 → paused_ratelimit_daily（保守降级）
TC-UT-06-06 通义千问 401 → paused_auth
TC-UT-06-07 Kimi 400 含欠费 → paused_auth

TC-UT-06-08 无法识别的 429 → 保守降级 paused_ratelimit_daily
  输入：{status: 429, body: 'Too Many Requests'}（无标准结构）
  期望：paused_ratelimit_daily，不消耗重试次数

TC-UT-06-09 无法识别的 400 → 保守降级 paused_auth
  输入：{status: 400, body: '<html>Bad Request</html>'}
  期望：paused_auth

TC-UT-06-10 stop_reason = max_tokens → error（不重试）
  输入：{stop_reason: 'max_tokens', content: '...'}
  期望：直接标记 error，failureType: 'max_tokens'，requestRetryCount 不增加

TC-UT-06-11 空结果 → requestRetry
  输入：{content: ''}
  期望：触发重试，计入 requestRetryCount

TC-UT-06-12 疑似截断 → requestRetry
  输入：字数 < 原文 × 30% 且 stop_reason 缺失
  期望：触发重试

TC-UT-06-13 两层重试计数独立
  requestRetryCount 和 regenRetryCount 互不影响
```

---

### UT-07 字数偏差控制

```
测试文件：sidecar/__tests__/engine/wordCountValidator.test.ts

TC-UT-07-01 偏差在阈值内 → done（轻度，10%阈值）
  原文：1000字，改写：1050字（+5%）
  期望：标记 done

TC-UT-07-02 偏差超阈值但绝对偏差≤100字 → done（兜底规则）
  原文：100字，改写：120字（+20%，但绝对差20字≤100）
  期望：标记 done，不触发重试

TC-UT-07-03 偏差超阈值且绝对偏差>100字 → regenRetry
  原文：1000字，改写：1200字（+20%，绝对差200字>100）
  期望：触发 regenRetry

TC-UT-07-04 重度改写阈值 20%
  改写强度 heavy，原文 1000字，改写 1180字（+18%）
  期望：done（在20%以内）

TC-UT-07-05 中度改写阈值 15%
  改写强度 medium，原文 1000字，改写 1160字（+16%）
  期望：触发 regenRetry

TC-UT-07-06 regenRetry 耗尽（3次）→ review
  3次重试均超阈值
  期望：标记 review，regenRetryCount = 3

TC-UT-07-07 requestRetry 耗尽（5次）→ error
  5次 API 失败
  期望：标记 error，requestRetryCount = 5
```

---

### UT-08 上下文构建

```
测试文件：sidecar/__tests__/engine/contextBuilder.test.ts

TC-UT-08-01 第1章省略前情模块
  章节序号：1，无前置章节
  期望：Prompt 中不含【前情提要】字段

TC-UT-08-02 前置章节为 done，取 newBody 末500字
  前置章节状态：done，newBody 长度 > 500字
  期望：前情提要 = newBody 最后500字

TC-UT-08-03 前置章节为 review，取 newBody 末500字
  期望：同上

TC-UT-08-04 前置章节为 error，取 preprocessedBody 末500字
  前置章节状态：error
  期望：前情提要 = preprocessedBody 最后500字

TC-UT-08-05 前置章节为 skipped，取 preprocessedBody 末500字
  前置章节状态：skipped
  期望：前情提要 = preprocessedBody 最后500字

TC-UT-08-06 跨越 error/skipped 追溯（核心）
  序列：done(ch1), error(ch2), pending(ch3)
  处理 ch3 时：前情提要取 ch2 的 preprocessedBody 末500字
  期望：不跳过 ch2 直接取 ch1 的 newBody

TC-UT-08-07 全部前置均为 error → 省略前情模块
  全部前置均为 error/skipped，无任何有效结果
  期望：省略前情提要，不填充任何内容
```

---

### UT-09 质量信号打标

```
测试文件：sidecar/__tests__/engine/qualitySignal.test.ts

TC-UT-09-01 专有名词泄露检测
  替换规则：{from:'萧炎', to:'云天'}
  改写结果：'云天遇到了萧炎'（原词"萧炎"仍出现）
  期望：qualityFlags 包含 'original_name_leaked'

TC-UT-09-02 无泄露不打标
  改写结果中无任何原词
  期望：qualityFlags 为空

TC-UT-09-03 段落重复检测（>50字）
  改写结果：某段落出现两次，每次均>50字
  期望：qualityFlags 包含 'content_duplicated'

TC-UT-09-04 短句重复不打标
  重复内容 ≤50字
  期望：不打标

TC-UT-09-05 提示词泄露检测
  改写结果包含："好的，以下是"
  期望：qualityFlags 包含 'prompt_leaked'

TC-UT-09-06 提示词泄露变体
  改写结果包含："当然，我来为您"
  期望：qualityFlags 包含 'prompt_leaked'

TC-UT-09-07 质量打标不影响章节状态
  命中任意质量信号时，章节状态仍为 done 或 review，不降级为 error

TC-UT-09-08 质量标记不写入导出文件
  导出 .txt 文件不含 qualityFlags 相关内容
```

---

### UT-10 幽灵状态自愈

```
测试文件：sidecar/__tests__/engine/ghostStateHealing.test.ts

TC-UT-10-01 服务启动时扫描 processing 章节 → 重置为 pending
  前置：数据库中存在 status='processing' 的章节记录
  执行：sidecar 启动初始化
  期望：该章节状态变为 pending

TC-UT-10-02 服务启动时扫描 processing 书 → 重置为 queued
  前置：数据库中存在 status='processing' 的 NovelTask
  期望：状态变为 queued

TC-UT-10-03 服务启动时扫描 stopping 书 → 重置为 stopped
  前置：status='stopping' 的 NovelTask
  期望：状态变为 stopped（stopping 中断后视为已停止）

TC-UT-10-04 已完成状态不被重置
  前置：status='done' 的章节和书
  期望：状态保持 done，不被修改

TC-UT-10-05 consecutiveErrorCount 重启后恢复
  前置：数据库中 consecutiveErrorCount = 3
  执行：服务重启
  期望：重启后读取值仍为 3

TC-UT-10-06 WAL 模式已启用
  执行：PRAGMA journal_mode 查询
  期望：返回 'wal'
```

---

## 二、集成测试

### IT-01 单章完整处理流程

```
测试文件：sidecar/__tests__/integration/chapterPipeline.test.ts
说明：Mock AI API 返回，测试完整处理链路

TC-IT-01-01 正常章节处理（done路径）
  前置：章节 pending，Mock API 返回正常结果（字数偏差<10%）
  执行：运行单章处理
  期望：
    - 章节状态变为 done
    - Result 记录写入数据库
    - TaskEvent 'chapter_succeeded' 写入
    - preprocessedBody/preprocessedTitle 已执行硬替换

TC-IT-01-02 字数偏差超限 → regenRetry → review
  Mock API 连续3次返回偏差超限内容
  期望：
    - regenRetryCount = 3
    - 章节状态 = review
    - TaskEvent 'chapter_reviewed' 写入

TC-IT-01-03 API 失败 → requestRetry → error
  Mock API 连续5次返回 500 错误
  期望：
    - requestRetryCount = 5
    - 章节状态 = error
    - failureType = 'api_error'
    - TaskEvent 'chapter_failed' 写入

TC-IT-01-04 stop_reason=max_tokens → 直接 error，不重试
  Mock API 返回 stop_reason: 'max_tokens'
  期望：
    - requestRetryCount = 0（不重试）
    - failureType = 'max_tokens'
    - 章节状态 = error

TC-IT-01-05 正文为空 → skipped
  章节 origBody = ''
  期望：章节状态 = skipped，TaskEvent 'chapter_skipped' 写入

TC-IT-01-06 章节标题不经 AI 改写
  规则：{from:'第一章', to:'第壹章'}
  Mock API 返回正文，不含标题
  期望：
    - preprocessedTitle = '第壹章 ...'（硬替换后）
    - 导出文件中标题为 preprocessedTitle，不是 AI 返回内容
```

---

### IT-02 批次串行调度

```
测试文件：sidecar/__tests__/integration/batchScheduler.test.ts

TC-IT-02-01 批次内按书串行处理
  前置：批次含 BookA、BookB，各3章
  执行：启动批次
  期望：
    - BookA 全部章节完成后，BookB 才开始处理
    - 同一时刻只有1本书的章节处于 processing

TC-IT-02-02 单本完成后自动开始下一本
  BookA 完成后，BookB 自动从 queued 变为 processing
  期望：无需用户干预，自动触发

TC-IT-02-03 断点续传（核心）
  前置：BookA 处理到第5章时模拟 sidecar 重启
  执行：重启后恢复任务
  期望：
    - 第1-4章已完成，状态保持 done
    - 第5章重置为 pending，重新处理
    - 不重复处理已完成章节

TC-IT-02-04 paused_error 暂停批次其他本
  BookA 连续5章 error → paused_error
  期望：
    - BookB 不开始处理，保持 queued
    - 用户确认继续后，BookA 恢复，然后 BookB 开始

TC-IT-02-05 paused_budget 仅暂停当前本
  BookA Token 超预算 → paused_budget
  期望：
    - BookA 暂停
    - 批次暂停，BookB 等待 BookA 恢复（串行规则）
```

---

### IT-03 断点续传与幂等

```
测试文件：sidecar/__tests__/integration/idempotency.test.ts

TC-IT-03-01 防重复写入
  前置：章节已有 done 状态的 Result
  执行：再次触发该章节处理
  期望：
    - 不调用 AI API
    - Result 记录不变
    - 不增加 requestRetryCount

TC-IT-03-02 继续按钮幂等
  状态：processing
  执行：连续3次调用"继续"接口
  期望：任务不重复触发，仅第1次生效

TC-IT-03-03 stopped 状态继续无效
  状态：stopped
  执行：调用"继续"接口
  期望：接口返回，任务不恢复处理

TC-IT-03-04 任务删除级联
  执行：删除 NovelTask
  期望：
    - 数据库中 Chapter、Result、TaskEvent 全部删除
    - 文件系统中原文文件和结果文件全部删除
    - 删除失败时整体回滚（不产生孤儿文件）
```

---

### IT-04 导出

```
测试文件：sidecar/__tests__/integration/exporter.test.ts

TC-IT-04-01 done 状态全量导出
  前置：3章，2章 done，1章 review
  导出选项：全部章节
  期望：
    - 文件含3个章节
    - review 章节首行：'【系统提示：本章字数偏差 +X%，...请人工核查】'
    - error 章节（若有）：'【本章改写失败，请人工处理】'

TC-IT-04-02 仅导出 done 章节
  导出选项：仅 done
  期望：只含 done 章节，review 和 error 不出现

TC-IT-04-03 stopped 状态只导出已处理章节
  前置：5章，前3章已处理（done/review），后2章仍为 pending
  状态：stopped
  期望：导出文件只含前3章，pending 章节不出现

TC-IT-04-04 .txt 文件格式纯净
  期望：文件不含任何 HTML 注释、元数据行、JSON 字段

TC-IT-04-05 章节顺序与原文一致
  期望：导出章节按 index 顺序排列，不乱序

TC-IT-04-06 review 章节标记可搜索
  期望：全文搜索"系统提示"可定位所有 review 章节

TC-IT-04-07 文件命名规则
  改写书名：'战天绝地'
  期望：文件名为 '战天绝地_改写版.txt'

TC-IT-04-08 改写书名为空时回退
  改写书名为空，原书名：'斗破苍穹'
  期望：文件名为 '斗破苍穹_改写版.txt'
```

---

### IT-05 GBK 编码处理

```
测试文件：sidecar/__tests__/integration/encoding.test.ts

TC-IT-05-01 GBK 文件自动转码
  前置：准备一个 GBK 编码的 .txt 文件，含中文内容
  执行：导入该文件
  期望：
    - 解析结果无乱码
    - 章节标题和正文正常显示

TC-IT-05-02 UTF-8 文件直接解析
  前置：UTF-8 编码文件
  期望：正常解析，无乱码

TC-IT-05-03 GB2312 文件自动转码
  期望：同 GBK，正常解析
```

---

### IT-06 ReDoS 防护

```
测试文件：sidecar/__tests__/integration/redos.test.ts

TC-IT-06-01 灾难性正则超时被拦截
  输入正则：'(a+)+$'（经典 ReDoS 正则）
  匹配文本：'aaaaaaaaaaaaaaaaaaaaaaaaaaab'（400万字模拟）
  期望：
    - 5秒内返回错误
    - 错误提示：'正则表达式过于复杂，已退回默认规则'
    - 服务不宕机，sidecar 继续响应

TC-IT-06-02 正常正则正常执行
  输入正则：'第[\\d]+章'
  期望：正常匹配，无超时
```

---

### IT-07 Token 预算熔断

```
测试文件：sidecar/__tests__/integration/budgetBreaker.test.ts

TC-IT-07-01 累计 Token 超预算 → paused_budget
  tokenBudget：10000
  前置：totalPromptTokens + totalCompletionTokens = 9900
  执行：处理一章，本章消耗 200 tokens
  期望：书级状态变为 paused_budget

TC-IT-07-02 paused_budget 不中断其他本
  批次：BookA（paused_budget）、BookB（queued）
  期望：BookB 保持 queued（串行规则下等待 BookA 处理）

TC-IT-07-03 无预算上限时不熔断
  tokenBudget：undefined
  Token 累计任意值
  期望：不触发 paused_budget
```

---

## 三、API Key 安全

### IT-08 API Key 不暴露

```
测试文件：sidecar/__tests__/security/apiKey.test.ts

TC-IT-08-01 存储接口返回掩码
  存入：'sk-e61db081520f4670a54dfedd31e52217'
  读取接口返回值
  期望：返回格式为 'sk-****xxxx'（末4位显示），不含明文

TC-IT-08-02 日志不含 API Key 明文
  执行任意操作，检查日志文件
  期望：日志文件中不出现 API Key 明文字符串

TC-IT-08-03 不同供应商 Key 独立存储
  分别存入 Anthropic Key 和 DeepSeek Key
  期望：读取时互不影响，按供应商独立返回
```

---

## 四、端对端测试（E2E）

### E2E-01 完整改写流程（Mock API）

```
测试文件：tests/e2e/fullFlow.test.ts
说明：使用 Mock AI API，验证完整 UI 流程

TC-E2E-01-01 导入→配置→改写→导出完整路径
  步骤：
    1. 导入含10章的 .txt 文件
    2. 配置书名替换和人物替换
    3. 完成5项开始前校验
    4. 启动改写，Mock API 返回正常结果
    5. 全部完成后导出 .txt
  期望：
    - 导出文件含10章
    - 替换规则已生效
    - 文件名正确

TC-E2E-01-02 超长章节阻止提交
  导入含一章字数 > 4000字的文件
  期望：
    - 该章节在列表中标红
    - 「开始改写」按钮禁用
    - 提示文案明确

TC-E2E-01-03 统计一致性验证
  改写完成后
  期望：doneCount + reviewCount + errorCount + skippedCount = 总章节数

TC-E2E-01-04 stopped 后重新开始
  执行：暂停→停止→重新开始
  期望：
    - 已完成结果清空
    - 书级状态重置为 queued
    - 任务在批次末尾重新排队
```

---

## 五、测试执行说明

```bash
# 运行所有 sidecar 单元测试
cd sidecar && npm test

# 运行指定测试套件
cd sidecar && npm test -- --testPathPattern="stateMachine"

# 运行集成测试（需 Mock AI API 已启动）
cd sidecar && npm run test:integration

# 运行前端单元测试
cd src && npx vitest run

# 运行 E2E 测试
npm run test:e2e

# 生成覆盖率报告
cd sidecar && npm test -- --coverage
```

## 六、Mock 工具要求

```
必须实现以下 Mock：

MockAIClient：
  - mockSuccess(body, stopReason?)  正常返回
  - mockMaxTokens()                 stop_reason = max_tokens
  - mockEmpty()                     空结果
  - mockHTTPError(status, body)     HTTP 错误
  - mockTimeout(ms)                 超时模拟

MockDB：
  - 使用 in-memory SQLite（:memory:）
  - 测试间互相隔离（beforeEach 清空）
  - WAL 模式验证需使用真实文件路径
```

---

## 七、Claude Code 执行命令

```
/ralph-wiggum:ralph-loop "
读取 TEST_CASES.md、CLAUDE.md、PRD.md。

任务：按以下顺序实现全部测试用例并确保通过：
1. 创建 Mock 工具（MockAIClient、MockDB）
2. 按 UT-01 到 UT-10 顺序实现单元测试
3. 按 IT-01 到 IT-08 顺序实现集成测试
4. 实现 E2E-01 端对端测试

每个测试套件：
- 实现测试代码
- 运行 npm test 确认通过
- 失败则修复（最多3次重试）
- 通过后 git commit

全部完成后输出：ALL_TESTS_PASSING
" --max-iterations 50 --completion-promise "ALL_TESTS_PASSING"
```
