# 0005 Scene Staging 作为唯一视觉决策中心

## 状态

Accepted / 已实施。CLI、播放器、eval 与库默认均使用 `lesson-script + staging`；旧 `direction + composition` 冻结为 `stagingMode: "legacy"` 回滚与旧 run 回放。迁移细节见 `docs/plans/scene-staging-migration.md`。

## 背景

当前代码的实际链路是：

```
ContentModel
  ├── Direction
  ├── FigurePlan
  ├── Scenario
  └── FlowPlan
           │
           ▼
      Composition
           │
           ▼
        Compile
```

`Direction` 已经决定 Scene 边界、视觉能力选择和交互能力门控；`Composition` 又决定参考内容、流程图落点、情景浮层、时间轴、对比栏和布局模板。于是视觉决策分散在两个阶段，Figure / Scenario / Flow 也各自混有内容结构、教学顺序和视觉表达。

文档里的“导演”隐喻暗示单一创作权，但合同并没有给出这个权力。继续在命名上修补，会让每次讨论都回到“谁才是导演”。

## 决定

1. **Scene 归 Scene Staging**
   - Lesson Script 只输出有序 Beat、教学段落引用、教学意图和旁白。
   - 视觉 Scene 边界由 Scene Staging 决定。
   - 教学段落（section）保留，但不强制一一对应 Scene。

2. **Flow / Scenario 依赖 Lesson Script 的教学顺序；Figure 可并行**
   - Lesson Script 是教学顺序权威。
   - Flow / Scenario 消费 Lesson Script 的 Beat 顺序，不再只作为 Composition 的平行输入。
   - FigureMaterial 以领域事实为主，可以继续与 Lesson Script 并行。
   - 本轮不新增 `TeachingSequence` 合同。

3. **Lesson Script 引用内容事实，不复制结构化事实**
   - `formula` / `transform` 留在 ContentModel。
   - Lesson Script 通过 `contentStepRef` 引用，不复制公式和变换。
   - 旁白只有一个权威来源；Realizer 不引入新事实。

4. **Staging v1 不允许一个 Step 的 Beat 跨 Scene**
   - 保持 Step 原子性。
   - Scene 边界可以合并，但不能把一个 Step 的多个 Beat 拆到不同 Scene。
   - 跨 Scene 生命周期另立设计，不在本轮放开。

5. **交互意图去能力门控；Staging 负责交互选择与降级**
   - Lesson Script 只表达学习者要做什么、目的、目标。
   - Lesson Script 不再包含 `requiredCapabilities`。
   - Staging 根据 Visual Environment 选择可用交互，并按 fallback 链降级。
   - 降级写入 StagingReport，不静默删除学习活动。

6. **新合同 + 双轨 + 读旧产物**
   - 新 Lesson Script 使用新 artifact 版本，例如 `lesson-script/1`。
   - 不原地修改 `direction-plan/1` 的语义。
   - 旧 Composition 继续读 `direction-plan/1`；新 Scene Staging 只读新合同。
   - 旧产物适配器只用于对比、回放和实验，不作为新路径权威。
   - 用 workflow / feature flag 双轨对比，再切默认。
   - `SceneRepresentation` 尽量保持稳定；Compile / Runtime / Renderer 不重写。

## 后果

- `Direction` 的概念名变为 Lesson Script；`Composition` 的概念名变为 Scene Staging。
- Scene Staging 成为唯一视觉决策中心，负责：视觉语法、Scene 边界、对象生命周期、布局意图、交互选择、组件绑定、决策报告。
- Flow / Scenario 的 DAG 依赖增加 Lesson Script；Figure 保持并行。
- Lesson Script 不再依赖 CapabilitySnapshot，也不再输出 Scene、`requiredCapabilities`、`preferredCapabilities`、`focus`。
- `DirectionPolicy` 拆成教学策略与 Staging 策略。
- 新旧 artifact、适配器、feature flag、版本升级成为迁移的一部分。
- Compile 仍然只做测量、布局、验证、打包；不得静默改变视觉方案。

## 替代方案

### A. Director-centric：Lesson Script 统一所有视觉决策

拒绝。需要让 Lesson Script 依赖 Figure/Scenario/Flow 或统一 VisualMaterial，反转或重排 DAG；同时会把教学内容组织和视觉表达重新混在一起。

### B. 维持现状：多规划器 + Composition 隐式协调

不作为最终架构。它承认 Composition 已经在做视觉决策，但没有把决策合同化，也没有解决 Scene 边界和 Material 顺序的冲突。可以作为迁移期的兼容路径。

### C. 新增独立 Visual Planner Stage

暂不采用。Scene Staging 已经是 Lesson Script 与 Material 的汇合点，拥有完整输入。先把这个汇合点合同化；只有出现独立缓存、重跑、复用需求时，再考虑拆 Stage。

## 与现有决策的关系

本 ADR 明确修改 `docs/plans/director-evolution.md` 中的两条旧表述：

1. “Figure / Scenario / Flow 只进 Composition”  
   改为：Flow / Scenario 依赖 Lesson Script 的教学顺序，再进入 Scene Staging；Figure 可并行。

2. “Direction 不持有 Board / 视觉上下文词汇”  
   保持：Lesson Script 不持有视觉词汇。视觉词汇集中到 Scene Staging，而不是塞回 Lesson Script。

不修改的原则：

- 事实与讲解分离；
- 阶段只见合同；
- Compile / Runtime 的确定性执行；
- 组件通过能力而不是组件名暴露给决策层；
- 旧产物可读。

## 迁移与回滚

迁移阶段、字段职责矩阵、兼容矩阵、验证计划和回滚点见：

- `docs/plans/scene-staging-migration.md`
- `docs/plans/scene-staging-field-audit.md`

回滚原则：

- 新路径走 feature flag / workflow 版本；关闭即回旧路径。
- 新 artifact 只在新路径写入；旧路径继续写旧合同。
- 数学推导切片失败则停止后续迁移；Flow / Scenario 对齐失败则保留数学切片，Flow / Scenario 继续走旧路径。

## 验收

- Phase 0：职责矩阵、兼容矩阵、合同草案、测试计划完成。
- Phase 3：数学推导切片通过 Compile / render，StagingPlan 可复现，Step 不跨 Scene。
- Phase 4：知识图 / Flow / Scenario 对齐，无孤立节点、无重复面板、无 Step 跨 Scene。
- Phase 5：Figure / 跨端 fallback 通过。
- Phase 6：全量 typecheck / lint / test、旧 run 可读、文档不再描述两套模型。
