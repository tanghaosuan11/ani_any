# 导演设计文档（Direction）

> 2026-11-26 更新：默认链路已改为 `lesson-script → staging`；本文保留为旧 `direction → composition`（`--staging=legacy`）的设计参考。新基线见 `docs/decisions/0005-scene-staging-center.md` 与 `docs/plans/scene-staging-migration.md`。

对应合同规范 `docs/v2-contracts-spec.md` §5.4 / §3.4 / §3.1。本文记录导演的实现设计、方向决策与未竟事项，作为多对话开发下该阶段的权威依据。

## 1. 导演是什么、不是什么

| 职责 | 归属 |
|---|---|
| 讲什么、分几幕、视觉重点、互动意图 | **Director（本节）** |
| 用哪些组件、什么模板、什么关系 | Composition |
| 尺寸、位置、间距、越界 | Layout（compile 内） |

Director 只认 **Capability id**（如 `visual.equation.transform`），不认组件名、坐标、slot、DSL。事实属于 `ContentModel`，讲解顺序/视觉意图属于 `DirectionPlan`，二者互不依赖内部结构（§1.5 事实与讲解分离）。

## 2. 四阶段架构（纯函数，无 LLM）

导演实现为确定性纯函数规划器（`packages/authoring/src/direction-planner.ts`）：

```
ContentModel + frame + CapabilitySnapshot + DirectionPolicy
   │
   ├─ [1] Narrative  按 roleRules 把 step 分类为 role（introduce/develop/compare/verify/summarize）；
   │                  所有 beat 放进同一幕（一个推导 = 一幕，见 §4 第 6 条）
   ├─ [2] Beat       按 beatSplitRules 把 step 拆成多个 beat（Step ≠ Beat 多对多）；旁白措辞由 narrationOf 组织
   ├─ [3] Expression 每个 beat 选 requiredCapabilities / emphasisRefs / annotations / reference / interactionIntents
   └─ [4] Evaluator  硬约束（覆盖/结构）+ 软评分（弧线），产出 diagnostics
   ▼
DirectionPlan
```

**现状（2026-11-09，实现版本 4）：**

- **旁白措辞**：content-model 只给步骤事实（`subject` / `verdict` / `kind`），`narrationOf` 按模板组织说法：
  结论步骤「答案：B。理由」、评判步骤「B 正确：理由」/「关键条件：理由」，其余用步骤描述。`splitSentences` 分句。
- **标注意图**（`visual.annotations`）：步骤有 `verdict` 且锚点落在讲解材料块上 → `{ anchor, meaning }`，
  含义由 verdict 映射（correct / incorrect→error / key / trap）。只说含义，画法由 composition 决定。
- **参考内容**（`visual.reference`）：`kind=knowledge` 的步骤 → 标为可回看的参考内容，并给出 reveal / tap 交互意图（点按回看）。
- **复盘**（实现版本 5）：结论步骤（`kind=conclusion`）的 beat 对判为正确的选项给出 `answer` 标注意图（锚点 = 选项整块），
  并在 `visual.revisit` 里列出此前含义为 correct / key 的标注锚点（错误项不回顾）。见 `docs/lesson-forms/design.md` §7.5。
- **角色的实际作用很小**：一幕之后，role 只用于 `interactionRules`（默认只有 solve + verify → 选择题）；
  弧线软评分在一幕时几乎总会给出 `DIRECTION_ARC` 提示。

## 3. DirectionPolicy（§3.4 声明式策略）

关键原则：**策略 = 数据，机制 = 代码。** `DirectionPolicy` 是纯数据、声明式，不携带实现；规划器解释这份数据。这样「换学科 = 换 policy，不换规划器」，兑现 §8.2「加一个学科只新增 DomainPack，核心零改动」。

```ts
interface DirectionPolicy {
  id: string;
  version: string;
  arcs?: Partial<Record<Intent, SceneRole[]>>; // 参考弧线（评分参考，非硬模板）
  defaultArc?: SceneRole[];
  roleRules?: RoleRule[];         // { role, match: 正则 } 有序首命中
  beatSplitRules?: BeatSplitRule[]; // { match, mode: "titles"|"clauses", titles? }
  interactionRules?: InteractionRule[]; // { role?, intent?, purpose, learnerAction, requiredCapabilities }
  limits?: { maxBeatsPerScene?, maxScenes? };
}
```

除 `id/version` 外全部可选，缺省走 `defaultDirectionPolicy`（`resolvePolicy` 兜底），因此既有 DomainPack 只写 `{ id, version }` 仍兼容。

## 4. 关键设计决策

1. **Step ≠ Beat（多对多）**：一个 step 可拆多个 beat（如「移项」拆成「两边同时减去 3」「得到 2x = 4」），多个 beat 共享同一 `contentStepRef`。这是对上一版「1 step → 1 beat」的修正（对应 GPT 评审的第 3 点）。
2. **弧线是评分参考，不是硬模板**：`arcs` 只被 Evaluator 用来给出 `DIRECTION_ARC` info 提示，不做硬排序。（原设计按「连续同角色分组」分幕，后改为一幕，见第 6 条。）
3. **任务类型识别不在 Director**：`frame.intent`（solve/explain/compare/...）与 `contentKind` 由 knowledge/content-model 上游产出，Director 只**消费**。
4. **Evaluator 不阻断**：硬约束（覆盖/结构）与软评分都作为 `diagnostics` 写入 `DirectionPlan.diagnostics`，不使阶段 `failed`；正式的 coverage 门禁在 `@aniany/horizontal` 的 `evaluateCoverage`。
5. **默认行为与 golden 一致**：默认 `roleRules` 精确复刻既有启发式（尤其「代入原式」而非裸「代入」，避免把「代入计算」误判为 verify），保证 `direction-golden` / `golden-e2e` 不回归。
6. **一个推导 = 一幕**：所有 beat 在同一画布依次演进，避免一直换幕、切画面；角色语义保留在 beat 上。代价是弧线软评分基本失效。
7. **事实与措辞分离**：content-model 给事实，导演决定怎么说；标注、参考内容也只给含义，不给画法与组件。
8. **结构化字段优先于正则**：新行为（参考内容、标注）都由步骤的结构化字段（`kind` / `verdict` / `refs`）驱动，
   不再从文字里猜；`roleRules` 正则依赖中文措辞，是多语言时要替换的遗留部分。

## 5. 未竟事项（后续可替换/扩展）

- 多语言：`roleRules` 正则、`narrationOf` / `VERDICT_SPOKEN` 等中文模板需改为按 locale 的文案表；角色改由 `Step.kind` 等结构化字段驱动。
- interaction 目前只有 `solve + verify → check-understanding` 与参考内容的回看，`predict/guided-practice` 等由更多 `interactionRules` 覆盖。
- Evaluator 软评分只有「弧线命中」，一幕之后基本失效；演进计划已决定**先从生产诊断移除 ARC，不为此给 `BeatPlan` 增加角色字段**（见 [`../plans/director-evolution.md`](../plans/director-evolution.md) §3.5 / Phase 1）。
- `mentionedEntities` 用 label 子串匹配，step→entity 的显式绑定仍在 content-model 合同外（依赖 description 措辞）。
- 旁白不接 LLM 润色：理由句已由 knowledge 那次调用写出，再加一次调用会增加串行等待。

## 6. 独立性验收（§8.2）

- 换 Director 实现（规则→LLM）：只改 `direction-planner.ts`，下游（composition/compile）diff = 0。
- 加学科：只新增 DomainPack 的 `direction` 策略，规划器零改动。
- 加组件：不改 Director（只认 Capability id）。
