# 单幕 Board 状态设计（Spike C）

状态：设计验证。本文只定义问题、状态生命周期与原型边界，不改生产代码。

## 问题

当前 Scene 的边界同时承担三件事：讲解阶段、视觉上下文、Composition 的 Board 生命周期。长讲解被拆成多幕后，Flow / Scenario / Reference / Figure 的落点会随幕重建，绑定与布局容易来回跳。

Spike C 要回答的是：能否在**同一 Scene 内**切换主画面（Board 状态），用更少的切幕表达视觉上下文变化，同时保持 `SceneRepresentation` schema 不变。

## 状态定义

Board 不是单一枚举，而是一组层：

| 层 | 内容 | 关系 |
|---|---|---|
| `material` | 原题 / 题板 | 主画面候选；`focus = material` |
| `content` | 讲解文字、公式、几何/图像 | 主画面候选；缺省 |
| `reference` | 知识点关系图、概念定义 | 主画面候选；`reference = true` |
| `flow` | 解题流程图 | 辅助层，常驻侧栏，不与主画面互斥 |
| `scenario` | 情景浮层 | 覆盖层，叠加在任意主画面上，不改变主画面 |

Figure / plot / objects 属于 `content` 的呈现变体，不单独算 Board 状态。这样 Direction 继续只表达 `focus / reference / requiredCapabilities`，不需要新增 Board 词汇。

**状态 = 当前可见的主画面 + 仍然有效的辅助层**。任一 beat 最多一个主画面可见；`flow`、`scenario` 可同时存在。

## 生命周期

1. **进入**：Scene 开始时按第一个 beat 的事实选主画面：
   - `reference = true` → `reference`；
   - `focus = material` 或 `onMaterial` → `material`；
   - 其余 → `content`。
   `flow` / `scenario` 是否出现仍由现有 Flow / Scenario 绑定决定，不由 Board 状态决定。
2. **切换**：beat 边界上，如果主画面事实变化，旧主画面退出、新主画面进入；`flow` 与 `scenario` 只要本幕仍有绑定就保留。切换只改变可见层，不重新绑定节点、不重建 Scene。
3. **保持**：同一主画面连续多个 beat 时，不重复进出；新内容在同一个 Board 上追加，沿用现有 `partChanges` / `emphasis` / `spotlight`。
4. **退出**：Scene 结束统一重置；Board 状态不跨 Scene 传递。Reference 仍按现有约定独占 Scene 生命周期，不与其他主画面合幕。
5. **交互/跳转**：状态由 beat 位置确定，不做命令式累积；跳转到任意 beat 后从该 beat 的事实重建可见层。

## 与现有落点

| 现有机制 | 能否沿用 | 条件 |
|---|---|---|
| Flow 侧栏 | 可以 | 仍需按幕建立；Board 切换不改变 Flow 绑定 |
| Scenario 浮层 | 可以 | 仍是 overlay；不参与主画面互斥 |
| Reference 关系图 / 定义 | 不能合幕 | Reference 独占 Board；与 material 争主体区，保持独立 Scene |
| Figure | 可以 | 作为 `content` 的一种呈现；不新增 Board 状态 |
| 节点绑定 / beatId | 可以 | 节点仍按 beat 或 Board 段绑定；只改可见性，不改绑定语义 |
| 布局 / 相机 | 需验证 | 同幕多主画面可能改变可用区域；原型必须跑布局与不变量 |

## 实现边界

- 只在 `packages/authoring/src/composition*.ts` 内部增加 Board 规划；不新增公共节点类型、不改 `SceneRepresentation` schema、不加 `BeatPlan.visualContext`。
- 首选实现：按 Board 段给节点分配 beat 或可见性信号，复用 engine 现有的 beat 进入/退出；不引入运行时状态机。
- 如果必须用 `scene.animation` 的绝对毫秒控制显隐，先确认 compile 能在 authoring 阶段给出 beat 时间；拿不到就不要硬做，改为按 beat 分段的节点。
- 不改变 Direction 的输入/输出；C 的输入仍然只有 DirectionPlan + ContentModel + Capability + policy。

## 纸面走查

样本来自冻结 baseline（K9，Direction 18 生成，重放按当前 19）。

**光合作用（`run-4acae15b`，2 幕，最长 10 拍）**

- 幕 0：10 个 knowledge 关系拍；幕 1：5 个 reason + conclusion。
- 如果把两幕合成一幕，reference 关系图会与 content 讲解争主体区，违反“Reference 独占 Board”。
- 结论：这组样本不适合用 C 合并；C 只覆盖 material/content/figure 的幕内切换。

**UNO（`run-7a085369`，2 幕，最长 9 拍）**

- 幕 0：9 个 knowledge 关系拍；幕 1：5 个 reason + conclusion，结构与光合作用相同。
- 结论：同样不合并 reference；C 不会减少这类样本的幕数。

**受力示意图（`run-1794457074950`，1 幕 7 拍）**

- 已有 material + 内容拍在同一幕内，适合验证 material/content 切换。
- 当前 contentFamily 实验会把它切成 2 幕；C 可以在不切幕的情况下表达同样的主画面变化。
- 结论：作为最小原型样本，先验证可见层切换、绑定不变量与布局，再比较切幕方案。

## 风险

- 同幕多主画面会增加节点数与布局竞争；必须有不变量检查（主画面唯一、Reference 不并行、绑定不丢）。
- 依赖 beat 时间会触碰 compile；拿不到 beat 相对时间就不要用绝对动画。
- Flow / Scenario 的常驻绑定可能被误判为 Board 状态；实现时必须把它们排除在主画面互斥之外。
- 跳转/回放从中间 beat 开始，状态必须可重建；不能靠“按顺序播放才正确”的隐式状态。

## Go / No-Go

**2026-11-19 追加探针：** 现有 `SceneRepresentation` + `AnimationPlan` 的整节点 show/hide 可以在同一 board Scene 内切换题板/讲解；engine 测试 `board-switch.test.ts` 编译通过、无越界。右三角形样本有 3 个非 Reference 幕（material / derivation / conclusion），满足重新打开条件。

**只读原型结果：** `director:c-probe` 把右三角形 3 个非 Reference 幕合并为 1 幕，Reference 独立；4→2 幕、Compile ok、Composition findings 0；截图确认题板 + 流程图同幕可读。原版第 4 幕的「最终答案」输入条与结论框重叠；合并版把题板、流程图、结论放在同幕，输入条在左侧，不再重叠。C 从 No-Go 改为“原型可行性通过”；`director:seek` 在合并版 13 个 beat 起点全部非空白，seek/回放可重建。多板 reference 仍有风险：物理样本把 reference 前置后 7 张知识卡越界，说明合并顺序/多卡 reference 需要单独布局修复。

**当前判定（2026-11-19，原始 baseline）：设计阶段 No-Go，不进入生产原型。**

理由：

1. B1 在 8 条冻结样本里只有受力示意图发生切幕变化，而该样本本来就是 1 幕；C 没有可减少的幕数。
2. 天空 / 光合作用 / UNO 的长幕都是 reference→content；合并会违反 Reference 独占 Board，C 不能靠它们证明收益。
3. 没有样本显示“同一 Scene 内 material/content/figure 切换”是当前主要失败；B1 与 Compile 均未暴露这类问题。
4. 用现有 schema 做 Board 切换的只读原型尚未证明优于现有 beat 级节点替换；没有证据就不动 Composition。

重新开启条件：

- 出现新的非 Reference 多幕样本，合并后能减少切幕且不破坏 Flow / Scenario / Figure 绑定；
- 或长幕/单拍幕在盲评中被明确判为失败，且 B1 无法解决；
- 且只读原型证明只靠现有 `SceneRepresentation` / `NodeSchema` / `BeatSchema` 就能表达可见层切换，不改 schema。

满足任一条再重新评估；当前不写生产原型。

Go 条件：

1. 只用现有 `NodeSchema` / `BeatSchema` / `SceneRepresentation` 就能表达可见层切换；
2. Reference 仍独占 Scene，material/content 切换不破坏 Flow / Scenario / Figure 绑定；
3. 受力示意图原型在布局、相机、跳转、回放上无硬不变量违例；
4. 与 B1 切幕方案做同 rubric 盲评，至少不劣于切幕。

No-Go 条件：

- 必须给 `SceneRepresentation` 或 `BeatPlan` 加字段才能表达；
- 必须合并 Reference 与 material/content 才能减少幕数；
- 跳转/回放无法从 beat 事实重建状态。

满足 No-Go 任一条就停止 C，不做生产原型；保留 B1 的切幕方案或回到内容侧解决问题。
