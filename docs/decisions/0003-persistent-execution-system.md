# 先做可恢复执行系统，不做并发调度

> 状态：已接受（当前阶段）
> 日期：2026-11-14
> 关系：替代 `0002-backend-concurrency-and-authoring-split.md` 的迁移顺序；0002 保留为未来并发评审基线

## 决策

当前不做：

- ready-set 并发调度器
- Redis / 分布式缓存
- Queue / 消息中间件
- Fencing Token
- Authoring / Build 独立服务
- 三类 Worker 池
- DomainPack 拆包
- Enhancement 异步调度

先把现有 Pipeline 从“单进程生成流程”改造成：

- 可持久化
- 可恢复
- 可重复构建

执行上仍然是单进程、单 worker、串行；但数据模型和执行语义不能假设未来永远只有一个进程、一次 Build、一个 Playable。

## 四个逻辑部分

| 部分 | 职责 | 当前实现方式 |
|---|---|---|
| Authoring Run | 生成事实：`source → knowledge → derivation → content-model → direction` | 一个串行 pipeline run |
| Enhancement | 可选增强：`figure-plan / scenario / flow-plan` | 暂不异步；先按现有阶段执行 |
| Build | 消费固定输入快照：`composition → compile` | 同一个 pipeline 的 reduced workflow |
| Publication | 管理不可变 Playable、版本和当前发布指针 | 先落 PlayableRecord，暂不做指针切换 |

现在不要求拆成四个服务；它们可以在同一个 Node.js 进程里，甚至可以共用同一个串行 orchestrator。重点是职责和数据模型分开。

## 四个记录

| 对象 | 职责 | 生命周期 |
|---|---|---|
| Run | 一次内容生成任务 | 从开始到核心生成结束 |
| StageRun | 某个阶段的一次执行 | 单次阶段执行，保留历史 |
| Build | 一次完整构建尝试 | 从输入快照到编译结果 |
| Playable | 一份不可变可播放产物 | 长期保存，按版本发布 |

关键约束：

- `stageId` 是逻辑阶段名，`stageRunId` 是一次执行的身份；同一阶段可以有多条记录。
- 同一 run 的旧 StageRun 不覆盖，只追加。
- Build 不直接读不断变化的 Run Manifest，只读 BuildInputSnapshot。
- Playable 一旦发布不可变；v1、v2 是不同记录，不是覆盖同一份产物。

## 优先级

| 阶段 | 工作 | 目标 |
|---|---|---|
| P0 | Run / StageRun / Build / Playable 边界；串行锁；指纹审计 | 先固定概念和正确性 |
| P1 | StageRun 历史、Artifact 原子写、RunStore 恢复 | 能中断恢复 |
| P2 | BuildInputSnapshot、最小 PlayableRecord、buildWorkflow | 固定输入、可重复构建 |
| P3 | Authoring / Build 依赖边界 | 不改包结构，先让 Build 独立调用 |
| P4 | 重试与成本预算 | 成本可控、语义明确 |
| P5 | Publication 指针与 v1/v2 切换 | 独立版本发布 |

执行顺序：先做 P0–P3；Enhancement 异步调度暂不实现。

## 不变量

1. 阶段只通过 Artifact 通信。
2. 阶段执行有独立身份；同一阶段多次执行不覆盖历史。
3. Artifact 内容寻址、不可变；写入完成后才允许被引用。
4. Run 状态每次变化都持久化；进程重启后能恢复。
5. Build 输入是固定快照；Build 过程中 Run 可以继续变化。
6. Playable 不可变；发布新版本不删除旧版本。
7. 业务状态和执行状态分开：Run / Enhancement / Build / Publication 各自有状态。
8. 当前不做并发，但接口不能依赖“全局单例、HTTP 请求、固定线程”。

## 为什么先做这些

未来并发能不能顺利加上，主要取决于今天有没有：

- 执行记录有独立身份；
- 输入输出通过不可变 Artifact 传递；
- Run 状态可恢复；
- Build 输入是固定快照；
- 构建结果有完整版本指纹；
- 业务状态和执行状态没有混在一起。

这些做好后，未来的调度器只需要回答“哪些任务能跑、谁跑、失败怎么重分配”，不需要重写数据模型。

## 已知风险

- 当前 `PipelineRunManifest` 每次覆盖保存，StageRun 历史会丢失。
- 当前文件存储不是并发安全的；单进程串行也需要显式锁，不能假设 HTTP 请求不会交错。
- `CompiledArtifact.buildFingerprint` 只覆盖 `documentId / themePreset / measurerProfile`，不能保证可重复构建。
- `ComponentSnapshot.contentHash` 可能是固定字符串，组件实现变化不会自动进入指纹。
- `ai-runs/index.json` 是读-改-写，两个请求并发会丢条目。
- `runId = ai-${Date.now()}` 在高并发下可能重复。
- LLM 调用本身不幂等；崩溃恢复只能做到至少一次，需要记录并接受重复成本，或后续接 provider idempotency。
- `CompileSettings` 带函数，独立 compile worker 之前必须解决注册表加载问题；当前阶段不拆 worker。

## 验收

- 同一 run 可以留下多次 StageRun 记录，历史不被覆盖。
- 进程在任意阶段完成后退出，重新启动能复用已完成产物。
- 同一个 Run 可以产生多个 BuildInputSnapshot 和多个 Playable。
- 修改组件实现、Compiler、Layout Engine 或 DomainPack 后，Build 指纹必须变化。
- 串行执行下，现有 pipeline 行为与输出保持不变。
