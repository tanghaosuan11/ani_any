# 导演阶段改动清单（CHANGES）

> 供多对话并行开发合并/评审/回滚参考。本次改动的目标是：**把「1 step → 1 beat 的占位导演」升级为「四阶段确定性导演 + 声明式 DirectionPolicy」**，同时保持所有既有测试通过。

## 文件级改动

| 文件 | 改动类型 | 说明 |
|---|---|---|
| `packages/contracts/src/domain-pack.ts` | 修改 | 把 `DirectionPolicy` 从空壳 `{ id, version }` 扩展为声明式策略（`Intent`/`SceneRole`/`RoleRule`/`BeatSplitRule`/`InteractionRule`），新增导出 `Intent`、`SceneRole` |
| `packages/authoring/src/direction-planner.ts` | **新增** | 四阶段纯函数规划器：`resolvePolicy` / `classifyStep` / `mentionedEntities` / `splitStep` / `planInteractions` / `evaluatePlan` / `direct` + `defaultDirectionPolicy` |
| `packages/authoring/src/direction.ts` | 重写 | 改为薄 stage 包装，委托 `direct()`；`DirectionCapabilities` 增加可选 `directionPolicy` |
| `packages/authoring/src/index.ts` | 修改 | 新增 `export * from "./direction-planner"` |
| `packages/domain-algebra/src/algebra.ts` | 修改 | 新增导出 `algebraDirectionPolicy`（solve 弧线 + 推导步拆 beat），并挂到 `algebraDomainPack.direction` |
| `packages/workflow/src/workflow.ts` | 修改 | `defineDirectionStage` 增加 `directionPolicy: options.domainPack?.direction` |
| `packages/authoring/test/direction-planner.test.ts` | **新增** | 11 个单测覆盖 policy 解析、分类、拆 beat、编排、evaluator |

## 兼容性

- `DirectionPolicy` 除 `id/version` 外全部可选 → 既有 `{ id, version }` 写法仍可编译、行为不变。
- `defineDirectionStage({ capabilitySnapshot })` 旧调用仍有效（`directionPolicy` 可选）。
- 默认策略的 `roleRules` 精确复刻既有启发式，`golden-e2e` 的 `["introduce","develop","verify"]` 断言不受影响。

## 验证

- `pnpm typecheck` ✅
- `pnpm test` ✅（120 passed）
- `pnpm lint` ✅

## 与其他对话的接口约定

- **上游**：我只读 `ContentModel`（含 `frame`）、`CapabilitySnapshot`；不再读 `knowledge`。若上游改 `ProblemFrame.intent` 枚举或 `CapabilityDescriptor` 结构，请同步本目录。
- **下游**：`DirectionPlan` 合同未变（`packages/contracts/src/direction.ts` 未动）；composition 无需改。
- **DomainPack 作者**：写新学科的讲解策略时，实现 `DirectionPolicy`（见 `design.md` §3），不写死进 Director。
