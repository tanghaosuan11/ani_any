# 导演阶段（Direction）开发文档

> 2026-11-26 更新：默认链路已改为 `lesson-script → staging`；本目录保留为旧 `direction → composition`（`--staging=legacy`）的实现参考。新基线见 `docs/decisions/0005-scene-staging-center.md` 与 `docs/plans/scene-staging-migration.md`。

> 本目录是「导演阶段」在多对话并行开发下的**唯一事实来源**。
> 其他对话若要改动方向相关代码，请先读这里，避免冲突。

## 谁在维护

- 负责：导演阶段（`direction` stage）。
- 上游依赖：`content-model`（我消费 `ContentModel` / `frame` / `CapabilitySnapshot`）。
- 下游消费者：`composition`（消费 `DirectionPlan`）。

## 目录内容

- [`design.md`](./design.md)：导演的设计（四阶段架构 + DirectionPolicy 合同 + 关键决策）。
- [`board-state-design.md`](./board-state-design.md)：Spike C 单幕 Board 状态的设计验证（不改生产代码）。
- [`CHANGES.md`](./CHANGES.md)：本次改动的文件级清单（供合并/评审/回滚参考）。
- [`../plans/director-evolution.md`](../plans/director-evolution.md)：导演层演进计划（基线、隔离实验、阶段边界与验收）。

## 快速定位

| 关注点 | 文件 |
|---|---|
| DirectionPolicy 合同（声明式策略数据） | `packages/contracts/src/domain-pack.ts` |
| 确定性导演规划器（四阶段纯函数 + evaluator） | `packages/authoring/src/direction-planner.ts` |
| direction 阶段（薄 stage 包装） | `packages/authoring/src/direction.ts` |
| 代数默认讲解策略 | `packages/domains/src/packs/algebra.ts` |
| 装配层透传 policy | `packages/workflow/src/workflow.ts` |
| 单测 | `packages/authoring/test/direction-planner.test.ts` |

## 一句话边界

> **Director 决定「讲什么、分几幕、视觉重点」，只认 Capability id，不认组件名/坐标/slot/DSL；策略由 `DirectionPolicy` 注入，换学科 = 换 policy，不换规划器。**
