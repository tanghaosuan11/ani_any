# 后端并发与 Authoring / Build 拆分

> 状态：未来并发基线；当前阶段不执行
> 日期：2026-11-14
> 范围：后端生成、编译的并发模型；是否把 LLM 部分抽成独立服务；阶段合同是否变化
>
> 2026-11-14 更新：当前阶段不做并发调度与服务拆分。执行系统按
> `0003-persistent-execution-system.md` 推进；本文保留作未来并发评审基线，
> 其中的迁移顺序不再执行。

## 结论摘要

- 采用 **B：模块化单体 + 三类任务域**，暂不拆成 Authoring Service / Build Service。
- 逻辑上分三个任务域；进程上可以先共用一个部署单元，内部用三个执行池；部署上等指标证明需要再拆。
- `content-model` 归 Core Authoring，不按 `pure/model` 分类，而按产物语义和生命周期分类。
- 新增 **BuildInputSnapshot**：每次 Build 绑定一份不可变输入，同一个 run 可以有多个 playable 版本。
- Enhancement 增加 `not_requested` / `pending` / `succeeded` / `failed` / `cancelled` 状态；`pending` 是 run/enhancement 状态，不是阶段输出状态。
- 可选阶段失败默认仍然阻塞下游；只有装配层显式声明“可降级”时才降级，不做自动吞错。
- 迁移顺序改为“先正确、再恢复、再并行”：幂等/锁/原子创建 → 状态与事件 → ready-set → enhancement 独立调度 → 缓存/限流/CPU 池 → compile 解耦 → 拆服务。

## 背景

后续 LLM 调用、生成、编译都在后端，前端只保留渲染器。需要回答三件事：

1. 并发加在哪一层；
2. 是否把 LLM 部分抽成独立服务；
3. 后面的 Build 是否“只要 DSL 就能出”。

本文只讨论执行模型和部署边界，不修改阶段合同。

## 现状

### 阶段与依赖

| 阶段 | kind | 依赖 | 说明 |
|---|---|---|---|
| `source` | model | — | 资产规范化、识图 |
| `knowledge` | model | source | 概念、claim、关系、结论、评判 |
| `derivation` | model | source, knowledge | 解答题逐行推导；有求解器时可不调用模型 |
| `content-model` | pure | knowledge, source, derivation(optional) | 事实与步骤 |
| `figure-plan` | model | source, content-model | 示意图计划 |
| `scenario` | model | content-model | 情景面板计划 |
| `flow-plan` | model | content-model | 解题流程图 |
| `direction` | pure | content-model | 讲解顺序、视觉意图、交互意图 |
| `composition` | pure | direction, content-model, figure/scenario/flow(optional) | 能力 → 组件/模板 → SceneDocument |
| `compile` | pure | composition | SceneDocument → CompiledArtifact |
| `coverage` | pure | content-model, direction, composition | 横向报告 |
| `verification` | pure | knowledge, content-model, direction | 横向报告 |

单次运行的关键路径：

```text
source → knowledge → derivation → content-model
                                      ├─ direction
                                      ├─ figure-plan
                                      ├─ scenario
                                      ├─ flow-plan
                                      └─ verification
direction + 可选画面计划 → composition → compile
```

### 执行与存储

- `packages/pipeline/src/orchestrator.ts` 的 `runPipeline` 是单进程串行循环：按拓扑序逐个阶段执行。
- `runStore.save(manifest)` 只在整次运行结束时写一次；中途没有持久化状态。
- `CacheStore` 只有 `InMemoryCacheStore`，没有跨进程实现。
- `FileArtifactStore.put` 是 `exists()` 后 `writeFile()`；`FileRunStore.save` 直接覆盖写。
- 当前“后端”是 `apps/player-demo/vite.config.ts` 里的 dev middleware；没有队列、租户、配额、鉴权。
- `CompileSettings.components` 是 `ComponentRecipe[]`，带 `expand` / `measure` 函数，不能直接跨进程序列化。
- `defineCompileStage` 在 `packages/workflow/src/workflow.ts`，而 `workflow` 依赖 `authoring`。
- `DomainPack` 同时包含 `semantic`（authoring 用）和 `direction` / `composition`（build 用）。
- `ComponentSnapshot.contentHash` 在若干装配处是固定字符串（如 `"cs-general"`），而 `contentHash` 会忽略函数字段；compile 的缓存键目前不能可靠反映组件实现变化。

## 问题

### P1：单 run 串行

`content-model` 之后的 `direction`、`figure-plan`、`scenario`、`flow-plan` 本来可以并行，现在串行等待。

影响：首播和最终版本延迟都被最慢的可选阶段拖住。

解决方向：把 `runPipeline` 的串行循环改成 ready-set + 有界并发；默认并发 1，保持行为等价后再打开。

### P2：运行状态不可恢复

manifest 只在最后写一次。worker 崩溃、进程重启或队列重投时，无法知道哪些阶段已完成、哪些产物可复用。

影响：重复调用模型、重复扣费；恢复只能整次重跑。

解决方向：阶段完成即追加 `stageRun` 与事件；manifest 作为投影；同一 run 单 writer + 租约。

### P3：文件存储没有并发保护

Artifact 和 run manifest 都是直接写文件。两个 worker 同时写同一个内容哈希时，可能读到半个文件；同一个 run 并发 resume 会互相覆盖。

影响：偶发解析失败、run 状态丢失、重复执行。

解决方向：临时文件 + 原子 rename；每 run 一个 lock；后续迁移到对象存储 + DB。

### P4：缓存不共享

`CacheStore` 只有内存实现。多进程/多 worker 时，每个进程各自缓存，等于没有跨 run 复用。

影响：并发越高，重复模型调用越多。

解决方向：Redis / Postgres 实现 `CacheStore`；同一个 `cacheKey` 加 single-flight，只允许一个执行者。

### P5：LLM 与 Build 资源混在一起

LLM 是 I/O 密集、受 provider RPM/TPM 限制、需要重试和 repair；Build 是 CPU 密集、确定性、可按内容哈希缓存。现在它们在同一个进程里按同一种方式执行。

影响：一个 compile 可能阻塞模型事件循环；一个模型限流会拖慢 build；无法分别扩缩容。

解决方向：按任务类型分队列和 worker 池；先在一个部署单元内拆分，再考虑独立服务。

### P6：compile 不能直接跨进程

`CompileSettings` 带函数，不能 structured clone 或 JSON 序列化。`defineCompileStage` 又位于 `workflow`，直接拆 compile worker 会把 `authoring` 依赖一起拖过去。

影响：不能简单地把 compile 丢进队列或 worker。

解决方向：

- worker 自己加载同一版本的组件注册表，队列只传 `{ document, snapshotId, settingsId }`；
- 或者把 compile 请求数据化，组件实现由 worker 按快照 id 加载；
- 或者先把 `defineCompileStage` 移到 `engine` / 单独的 compile 包，避免依赖 `authoring`。

### P7：DomainPack 横跨 Authoring 与 Build

`semantic` 给 authoring 的求解器用，`direction` / `composition` 给 build 用。拆服务后两边都要依赖同一份 `domain-*` 包。

影响：两个服务的 DomainPack 版本必须匹配；否则求解器产出的 ContentModel 与导演/组合策略可能不兼容。

解决方向：短期共享同一份 DomainPack 包和版本；长期再评估是否把 DomainPack 拆成 authoring / presentation 两部分。

### P8：前端契约

前端只应拿 `CompiledArtifact.playable` + 资产，不应拿 `knowledge` / `content-model` / `direction` / `SceneDocument`。

影响：如果把 DSL 发给前端，前端就需要 engine/components，违背“前端只有渲染器”。

解决方向：后端发布不可变 playable；事件流只通知状态和版本；资产走 CDN。

### P9：多 run 并发与同 run 并发不是一回事

`runPipeline` 没有模块级可变状态，多个 run 在同一个进程里基本可以并行；真正危险的是同一个 `runId` 被多个 coordinator 同时 resume。

影响：同 run 双跑会导致重复模型调用、manifest 覆盖、preview/final 顺序错乱。

解决方向：`runId` + 租约；resume 只允许终态或租约过期；同一 run 的第二个请求返回“正在运行”。

### P10：Build 缓存键不完整

compile 的缓存键来自 `stageId + contractVersion + implementationVersion + 依赖 contentHash + settings + extras`。
但 `settings.components` 里的函数会被 `contentHash` 忽略，`ComponentSnapshot.contentHash` 又可能是固定字符串；DomainPack 版本也没有统一进入 Build 指纹。

影响：组件实现或领域策略变化后，可能命中旧 playable。

解决方向：引入统一的 `componentFingerprint` / `buildFingerprint`，覆盖组件实现版本、组件快照 id、DomainPack id/version、workflow version、compile settings；在共享缓存前必须先修。

## 任务域与部署边界

| 层 | 内容 | 现在 | 后续 |
|---|---|---|---|
| 逻辑边界 | Core Authoring / Enhancement / Build | 现在就分 | 不变 |
| 进程边界 | 三个独立执行池 | 可以逐步做 | 按 CPU/延迟拆 |
| 部署边界 | 三个独立服务 | 不做 | 指标证明需要再拆 |

### Core Authoring

事实生产：`source → knowledge → derivation → content-model`。

职责是理解题目、识别素材、形成事实和解题过程。
`content-model` 虽然是 pure，但它属于事实生产，不属于表达；因此放在 Core Authoring。

### Enhancement

可选增强：`figure-plan / scenario / flow-plan`。

可以延后、单独重试、并行执行。首趟 Build 不等待尚未完成的 Enhancement。

### Build

确定性构建：`direction → composition → compile`。

把事实和已选增强转成可播放产物。Build 不做模型重试，按输入快照和版本缓存。

## 运行语义

### Run / Artifact / BuildInputSnapshot / Playable

| 概念 | 定义 |
|---|---|
| Run | 一次任务生命周期，负责幂等、状态、取消、租约 |
| Artifact | 不可变、内容寻址的数据产物 |
| BuildInputSnapshot | 一次 Build 实际选用的输入集合，不可变 |
| Playable | 某次 Build 的可发布产物，带 contentHash / schemaVersion |

关系：

```text
Run
 ├── BuildInputSnapshot A → Playable v1
 ├── BuildInputSnapshot B → Playable v2
 └── BuildInputSnapshot C → Playable v3
```

同一个 run 可以有多个 BuildInputSnapshot；每个 snapshot 对应一个可追溯的 playable。
不要让 `AuthoringFactsRef` 随 Enhancement 完成而原地变化；它是引用集合，不是某次 Build 的输入快照。

```ts
interface BuildInputSnapshot {
  id: string;
  runId: string;
  facts: AuthoringFactsRef;
  enhancements: {
    figurePlan?: ArtifactRef;
    scenario?: ArtifactRef;
    flowPlan?: ArtifactRef;
  };
  versions: {
    workflow: string;
    contract: string;
    implementation: string;
    componentFingerprint: string;
    domainPack: string;
  };
}
```

`BuildInputSnapshot` 建议作为 run 元数据/DB 记录保存，不必新增一个阶段合同；如果 API 要暴露，再定义版本化 DTO。

### Enhancement 状态

| 状态 | 含义 | 首趟 Build |
|---|---|---|
| `not_requested` | 本次不需要 | 可以继续 |
| `pending` | 已提交，尚未完成 | 可以继续，snapshot 标记缺失 |
| `succeeded` | 已完成 | 使用产物 |
| `failed` | 执行失败 | 按策略决定是否阻塞 |
| `cancelled` | 被主动取消 | 按取消策略处理 |

注意：

- 这是 run/enhancement 状态，不要加到 `StageOutcome` 里；阶段输出仍然只有 succeeded / failed。
- `pending` 不等于失败，也不等于“不存在”；它只表示这次 Build 选择不使用它。
- 可选阶段失败默认仍阻塞下游；只有装配层显式声明“可降级”时才降级。当前 `runOptionalPlan` 的“降级为空计划”是阶段内部的显式策略，不要把它泛化成所有 optional 阶段都自动吞错。
- 用户明确要求必须包含某种图示时，用 `DomainProfile.validate` / coverage 表达“必须有图”，不要靠调度器猜。

### 两趟构建

首趟：快速首播

```text
Core Authoring → ContentModel → Direction → Composition → Compile → Playable v1
```

第二趟：增强版本

```text
Enhancement（FigurePlan / Scenario / FlowPlan）
  → BuildInputSnapshot B
  → Direction + Enhancement → Composition → Compile → Playable v2
```

两趟共享同一个 run 和租约，但各自绑定不同的 BuildInputSnapshot。
Enhancement 晚到不会覆盖 v1，只会产生 v2；前端按版本替换。

## 并发与存储

### 任务粒度

| 层 | 建议 |
|---|---|
| Core Authoring | 一个 run 一个 job；核心链路本来串行，不需要阶段级分布式调度 |
| Enhancement | 阶段级队列；可并行、可单独重试、可延后 |
| Build | CPU worker 池；每次 Build 绑定 BuildInputSnapshot；按指纹缓存 |

### 多租户配额

| 位置 | 职责 |
|---|---|
| API 层 | 身份认证、租户识别、配额校验、请求幂等 |
| Queue 层 | 任务优先级、租户公平性、排队 |
| Provider Gateway | 实际并发限制、RPM、TPM、重试和限流 |

Provider 限流必须统一，不能每个 worker 各自维护一套本地计数。

### Artifact / Run / Cache 的并发语义

| 对象 | 语义 |
|---|---|
| Artifact | 不可变、内容寻址；临时写 + 原子创建；写后校验 hash |
| Run | 有状态、单 writer、租约控制；resume 只允许终态或租约过期 |
| Cache | 允许并发请求，但同一 key 做 single-flight |

Artifact 原子写只解决“读到半个文件”，不解决同 run 双 coordinator、跨机文件系统一致性；这些要靠 Run 租约和共享存储。

### 事件与 manifest

事件是事实来源，manifest 是当前状态投影：

```text
RunCreated
StageScheduled
StageStarted
StageCompleted
StageFailed
StageRetryScheduled
StageCancelled
BuildPublished
RunCompleted
```

进程崩溃后按事件恢复。事件写入必须幂等；同一 run 只能有一个协调者推进状态。
不需要一开始就做完整 Event Sourcing，DB 追加事件 + 可重建 manifest 足够。

### 缓存键

缓存键至少包含：

```text
stageId
contractVersion
implementationVersion
inputArtifactHashes
promptVersion / modelConfig（model 阶段）
schemaVersion
domainPack id + version
componentFingerprint
compile settings
```

`cache.mode: "never"` 必须保持原语义；共享缓存不能改变它。

## 不变量

并发改造必须保持：

1. 阶段只通过 Artifact 通信，不直接调用上下游。
2. DAG 由 `workflow` 装配，调度器不发明顺序。
3. Artifact 不可变、内容寻址；同一输入和版本产出同一 `contentHash`。
4. 必选阶段失败只阻塞下游；无关分支继续。
5. 可选阶段“不存在”与“失败”不同：不存在可继续，失败默认仍阻塞；只有显式降级策略才转为缺失。
6. `pending` 是 run/enhancement 状态，不是阶段输出状态。
7. 重试/修复责任不变：executor 管必选，`runOptionalPlan` 管可选。
8. 缓存策略不变：`cache.mode: "never"` 不因共享缓存而跨 run 复用。
9. 同一 run 同一时刻只有一个 coordinator；每次 Build 绑定不可变 BuildInputSnapshot。
10. 前端只拿已发布 playable，不拿中间产物。

## 迁移顺序

| 阶段 | 工作 | 目标 |
|---|---|---|
| P0 | Run 幂等、同 run 锁、Artifact 原子创建 | 先保证正确性 |
| P1 | 阶段状态持久化、失败恢复、事件记录 | 能够安全恢复 |
| P2 | ready-set 调度，默认并发 1 | 引入 DAG 执行模型 |
| P3 | Enhancement 独立调度、首播与增强版 Build | 降低首播等待 |
| P4 | 共享缓存、Provider 限流、CPU Worker 池 | 提升吞吐 |
| P5 | Compile 依赖解耦，独立 worker | 资源隔离 |
| P6 | 按实际扩缩容需求拆服务 | 部署边界调整 |

先把串行执行做成可靠的可恢复执行器，再改 ready-set。
否则并行、恢复、完成顺序、崩溃恢复会同时进入，问题难以定位。

## 评审结论对照

| 问题 | 结论 |
|---|---|
| `content-model` 归属 | Core Authoring |
| Enhancement 是否独立 | 独立调度，允许延迟，不阻塞首播 |
| Build 是否拆服务 | 先独立 worker 池，不拆服务 |
| FactsRef 是否足够 | 足够，但增加 BuildInputSnapshot |
| CompileSettings 函数问题 | worker 加载版本化注册表，不传函数 |
| DomainPack 是否拆分 | 暂时不拆，先保持同版本 |
| 队列粒度 | Core run + Enhancement stage + Build job |
| 两趟共享 run 租约 | 同一 run 的协调者管理多个 BuildInputSnapshot |
| 多租户配额 | API 校验、Queue 调度、Provider Gateway 限流 |
| 并行等价测试 | 增加恢复、取消、延迟增强和版本变化测试 |

## 等价性测试

| 场景 | 验证 |
|---|---|
| 正常串行 vs 并行 | 最终 Artifact 内容一致 |
| 可选阶段延迟 | 首趟 Build 不被无关增强阻塞 |
| 可选阶段失败 | 降级/阻塞语义正确 |
| 必选阶段失败 | 下游正确阻塞 |
| worker 崩溃 | 已完成阶段不重复扣费 |
| 同 run 双 resume | 只有一个 coordinator 生效 |
| 取消 | 未启动任务不再执行，运行中任务按取消策略收尾 |
| 增强结果晚到 | 产生新 snapshot / playable，不覆盖旧版本 |
| 版本变化 | 不错误命中旧缓存 |
| 不同 worker | 产物和状态语义一致 |

## 待外部复核

1. `BuildInputSnapshot` 应该是 run 元数据、独立 Artifact，还是 API DTO？
2. Enhancement 的 `required / optional / deferred` 策略由 DomainPack、请求参数还是 coverage 决定？
3. Build 独立 worker 池的边界是否足以隔离 CPU，还是需要独立进程？
4. `componentFingerprint` 的计算范围是否应该包含组件实现的源码 hash，还是只包含版本号？
5. Provider Gateway 是独立服务、Redis 共享限流器，还是每个 worker 进程内的统一适配器？
6. 事件日志的保留周期和 manifest 重建频率。
7. 多租户配额是硬上限还是软配额（排队 vs 拒绝）。

## 遗留风险

- 本文是设计提议，未改代码。
- 当前仓库仍没有真正的后端服务、队列、租约和共享缓存；P0 之前不能直接上多 worker。
- `CompileSettings` 的函数序列化问题未解决前，不能把 compile 直接放进独立进程。
- DomainPack 跨 Authoring / Build 的版本兼容问题未解决。
- `ComponentSnapshot.contentHash` 固定值 + 函数被忽略，导致 compile 缓存键不可靠；共享缓存前必须修。
- 并行执行对 `stageRuns` 顺序、快照 diff 和取消语义的影响需要测试锁定。
