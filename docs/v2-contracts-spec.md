# AniAny V2 合同规范（Contracts Specification）

**状态：** 现行合同基线（已实现；2026-11-16 按当前代码同步）
**日期：** 2026-11-04（最后同步：2026-11-16）
**2026-11-26 迁移说明：** 默认创作链路已改为 `lesson-script → staging → compile`；本文的 `direction → composition` 章节保留为旧路径合同与 `--staging=legacy` 回滚参考。新合同以 `packages/contracts/src/lesson-script.ts`、`docs/plans/scene-staging-contracts.md` 和 `docs/decisions/0005-scene-staging-center.md` 为准。

> 公开仓库说明：`docs/plans/`、`docs/remediation/`、`docs/visual-audit/`、`docs/run-history.md` 属于私有主仓库，不随公开子集发布；文中对它们的引用只作来源说明。

**定位：** V2 全新项目的架构依据。本文只定义阶段边界、输入/输出合同、依赖规则、失败语义、重跑规则和扩展机制；不定义具体算法实现、Prompt 文案或组件内部字段的逐项取值。

**上游结论：** 详见 `docs/architecture/architecture-convergence-rfc.md`（M1–M3.5 收敛）、`docs/architecture/animation-pipeline-v2.md`、`docs/architecture/pipeline-runtime-design.md`。本文是 V2 的正式合同，与这些旧文档冲突时以本文为准。

**2026-11-16 同步说明：** 实现已经从最初的 6 阶段扩展为「6 个主干阶段 + 可选 derivation / figure-plan / scenario / flow-plan + 只报告的 coverage / verification」；`knowledge` 承担 LLM 的理解与解题，`content-model` 只做确定性事实归一化。§5 已按当前实现更新。实现再次偏离本文时，必须同步本文或补 ADR，不能让合同与代码各说一套。

---

## 0. 已确认的决策记录

| # | 决策点 | 结论 |
|---|---|---|
| D1 | 项目形态 | 全新重写。现有源码仅作参考，不迁移历史产物，不保留 legacy / program 旧链路 |
| D2 | 视觉权威 | 全新文档/场景模型（本文 §4），不复用 v1 DSL，不迁移 `CompiledArtifact` / `playable` |
| D3 | Direction 形态 | 合并为一个 `DirectionPlan`；`InteractionPlan` 是其子合同，不是独立阶段 |
| D4 | 事实性策略 | 平衡：生成但显式标记 `unverified / uncertain`，Director 不得把不确定写成确定事实 |
| D5 | 识图 v1 边界 | 渐进：`kind / text / figure / uncertain + confidence`，结构化提取（表格/图表/bbox）后置为可选能力 |
| D6 | 图片与检索/工具 | 图片目标是 `redraw + embed`，标注后置；当前只落了规范化与文字识图，AssetStore / redraw / embed 未实现；检索/工具 v1 不接，只预留接口 |
| D7 | 平台与语言 | Web-only；v1 中文；合同保留 `language / locale` 字段 |
| D8 | 实现同步（2026-11-16） | `knowledge` 负责 LLM 的理解与解题；`content-model` 是纯函数事实归一化；可选阶段为 derivation / figure-plan / scenario / flow-plan；`InteractionPlan` / `PatternCatalog` 保留为未启用的合同 |

**生成链路参考：** V2 的结构以现有 program 链路（`packages/authoring/src/workflow/program.ts` 的 12 阶段 DAG）为蓝本，但全部重写：删除 `anySchema`、`config` 服务定位、domain `if` 分支，收敛为 6 个主干阶段，并引入 CapabilitySnapshot / DomainPack / 识图合同。当前装配另加 derivation / figure-plan / scenario / flow-plan 四个可选阶段和两个只报告的横向阶段（coverage / verification）；可选阶段只能被下游当作可选输入消费，失败降级为空产物，不阻断主课。

---

## 1. 总原则

1. **阶段只见合同，不见实现。** 下游消费的永远是「一个版本化的不可变 Artifact」，不是上游的对象、函数或内部类型。
2. **依赖单向 + 能力注入。** 阶段声明自己需要的能力（`model`、`measurer`、`domainPack`），由装配层注入；不存在 `root`、`config`、`anySchema` 这种隐式全局。
3. **输出合同是唯一会「牵动」下游的东西，用版本化控制。** 改实现 → 下游代码 diff 为 0；改合同 → 升 major + 迁移。没有第三条路。
4. **两个半区，两套执行规则。**

   | | 创作半区 | 确定半区 |
   |---|---|---|
   | 阶段 | source / knowledge / content-model / direction / composition | compile |
   | 性质 | 非确定，可能错 | 确定性，可复现 |
   | 保证 | provenance + audit + replay | content-hash cache + fingerprint |
   | 失败 | 有界修复 + 用户可见的不确定性 | 分级诊断 |
   | 缓存 | 默认不跨 run 缓存 | 强缓存 |

5. **事实与讲解分离。** 领域事实属于 `ContentModel`，讲解顺序/视觉意图属于 `DirectionPlan`。二者互不依赖对方的内部结构。

---

## 2. 通用机制

### 2.1 ArtifactEnvelope

所有跨阶段产物统一包一层：

```ts
interface ArtifactEnvelope<T> {
  kind: string;              // 产物类型，如 "knowledge-pack"
  schemaVersion: string;     // 数据合同版本
  producer: {
    stageId: string;
    contractVersion: string;
    implementationVersion: string;
    runId: string;
    stageRunId: string;
  };
  inputRefs: ArtifactRef[];  // 显式依赖
  payload: T;
  diagnostics: Diagnostic[];
}

interface ArtifactRef {
  kind: string;
  schemaVersion: string;
  contentHash: string;
  storageKey: string;
  producerStageId: string;
}
```

规则：

- Artifact 不可变，下游只读；
- `contentHash` 只覆盖 `payload`（内容寻址），不含时间戳/审计字段；
- 应用层不允许按 `storageKey` 直接读文件，必须走 `ArtifactReader`；
- 图片/字体/公式等大对象存 `AssetStore`，Artifact 只放 `assetId + contentHash`，不放 base64。

### 2.2 StageDefinition

```ts
interface StageDefinition<I, O, C> {
  id: string;
  contractVersion: string;        // 输入输出结构变化时递增
  implementationVersion: string;  // 算法/Prompt 变化时递增
  kind: "pure" | "model" | "side-effect";
  dependencies: Array<{
    stageId: string;
    artifactKind: string;
    schemaVersion: string;
    optional?: boolean;           // 可选：装配里可以没有该阶段（视为不存在）；装配了就与必选一样
  }>;
  input: Schema<I>;               // 显式端口，无 root/config
  output: Schema<O>;              // 无 anySchema
  capabilities: C;                // 类型化注入
  cache: { mode: "content" | "seeded" | "never"; keyParts: string[] };
  failure: { retryableCodes: string[]; maxAttempts: number; repair?: "none" | "bounded" };
  execute(ctx: StageContext<C>, input: I): Promise<StageOutcome<O>>;
}
```

### 2.3 StageOutcome 与错误

```ts
type StageOutcome<T> =
  | { status: "succeeded"; output: T; diagnostics: Diagnostic[] }
  | { status: "failed"; failure: StageFailure };

interface StageFailure {
  code: string;
  message: string;
  targetRef?: string;
  retryable: boolean;
  repairHint?: string;
  details?: Record<string, unknown>;
}
```

业务「不合格结果」放在输出合同里（如 `status: "infeasible"`、`coverage.status: "fail"`），不当作阶段执行失败；只有「阶段没能产出合格结构」才是 `failed`。

### 2.4 版本模型

四个独立版本，互不合并：

| 版本 | 负责 | 触发变更 |
|---|---|---|
| `contractVersion` | 输入输出结构 | 破坏性 Schema 变化 |
| `implementationVersion` | 算法/Prompt 行为 | 行为变化但结构不变 |
| `promptVersion` | AI 指令 | 只影响 model 阶段 |
| `capabilityVersion` | 组件/字体/平台能力 | 能力集合变化 |

缓存键 = `stageId + contractVersion + implementationVersion + 依赖 contentHash + 非敏感 settings hash + (model 阶段额外: provider/model/promptVersion/seed/params) + (测量额外: fontSet/measurementEngine/profile)`。

### 2.5 ID 与引用规范

- 跨阶段引用使用**全局语义 ID**，禁止 `semantic_` / `scene_` 前缀推断；
- 视觉层节点 ID 场景局部有效，编译时加命名空间；跨阶段绑定用语义 ID，不用 nodeId；
- 纯函数阶段重跑，相同输入必须产出相同 ID（确定性 ID，不用随机 UUID / 时间戳）；
- 局部重生成用显式 `idMap` 保留用户可见对象身份；
- 每个 Artifact 的引用只能指向已声明的上游对象，下游负责校验，校验失败为 `CONTRACT_*`。

### 2.6 依赖方向与红线

（2026-11-10 按 package.json 重画；下表由 `tests/dependency-boundaries.test.ts` 与实际依赖逐包比对，新增依赖不更新本表会失败。）

```text
contracts（类型 / Schema / 协议函数；组件实现不在这里）
   ↑
core（设计令牌、文本测量、矩阵、默认布局策略）· pipeline（编排）· models（模型适配）
horizontal（横向检查）                                  （只依赖 contracts）
   ↑
figures（图 IR、布局、约束求解、运动学）· runtime（播放引擎、逐帧计划、共用主题与画法解析）· engine（compile）
   ↑
components（组件实现）· authoring（创作阶段 + 画图计划）· renderer-web（Web 渲染）· domains（领域包）
   ↑
workflow（装配 DAG：唯一同时依赖 authoring 与 engine 的包）
   ↑
scripts / apps（入口；player-web 只依赖 contracts + renderer-web + runtime）
```

`models` 的 OpenCode Go 本地配置是子路径 `@aniany/models/opencode-go`，不进主入口（避免把 `node:fs` 带进模型接口）。
`figures` 内的 `solver` / `motion` 分别是示意图约束求解与运动学烘焙，只依赖 contracts / core。

| 包 | 运行时依赖（`@aniany/*`，不含 devDependencies） |
|---|---|
| `@aniany/contracts` | — |
| `@aniany/core` | contracts |
| `@aniany/pipeline` | contracts |
| `@aniany/models` | contracts |
| `@aniany/horizontal` | contracts |
| `@aniany/figures` | contracts, core |
| `@aniany/runtime` | contracts, core |
| `@aniany/engine` | contracts, core |
| `@aniany/components` | contracts, core, figures |
| `@aniany/domains` | components, contracts, core, figures |
| `@aniany/renderer-web` | contracts, core, runtime |
| `@aniany/authoring` | contracts, core, figures, models |
| `@aniany/workflow` | authoring, contracts, engine, horizontal, models, pipeline |
| `@aniany/debug-contracts` | contracts |
| `@aniany/debug-core` | contracts, core, runtime, debug-contracts |
| `@aniany/player-web` | contracts, renderer-web, runtime |

contracts 的「无实现」指没有组件 / 阶段实现：允许协议函数（双方必须用同一份的命名与归一化规则，
如 `factPartOf`、`toRelationKind`、`playableFeatures`）；组件实现（如公式组件 `equationRecipe`）在 `@aniany/components`，
多包共用的测试替身（`textRecipe`）在子路径 `@aniany/contracts/testing`，主入口不导出。边界测试检查 contracts 里没有组件实现。
Node 专属的协议函数（`contentHash`、`capabilitySnapshotFromCatalog`）走子路径 `@aniany/contracts/hash` / `@aniany/contracts/visual-snapshot`，
主入口保持 Web / React Native 可直接引用；边界测试会检查主入口不出现 `node:` import。

三条禁用红线（`pnpm lint` 的 `no-restricted-imports` + 边界测试强制；CI 也会跑）：

1. 创作阶段禁止 import `compile` / `engine`；
2. `compile` 禁止 import 任何创作阶段；
3. `runtime / renderer` 禁止 import `layout`（共享几何类型下沉到 contracts/core）。

---

## 3. 能力与注册表

### 3.1 CapabilityCatalog（给 Director / Interaction）

```ts
interface CapabilityDescriptor {
  id: string;              // "visual.equation.transform" / "interaction.choice"
  kind: "visual" | "interaction";
  version: string;
  summary: string;
  supports: string[];
  refs: string[];          // "semantic.state" / "semantic.transition" / "source.image"
  constraints: Record<string, unknown>;
  fallbacks?: string[];    // 能力降级链
  platforms: string[];
}

interface CapabilitySnapshot {
  schemaVersion: "capability-snapshot/1";
  id: string;
  targetProfile: string;
  visual: CapabilityDescriptor[];
  interaction: CapabilityDescriptor[];
  contentHash: string;
}
```

**Director 只认 Capability，不认组件名。** 新增组件不改 Director；新增能力才改 Director 的输入内容（不改变 Director 代码和合同）。`fallbacks` 字段当前保留为预留，Director 尚未按降级链展开。

### 3.2 ComponentCatalog（给 Composition / Compile / Renderer）

```ts
interface ComponentManifest {
  type: string;
  version: string;
  propsSchema: Schema<unknown>;
  measurementCapability: string;
  rendererCapabilities: string[];
  semanticCategory: string;
  implements: string[];   // 该组件实现的 Capability id
}
```

一个 Capability 可由多个组件实现。当前实现用 `ComponentSnapshot`，Composition 按 `beat.visual.requiredCapabilities` 的顺序取第一个实现该能力的组件；`targetProfile` / 版本 / 优先级 / capability fallback 尚未启用（见 `docs/plans/visual-selection.md` §10）。

### 3.3 PatternCatalog（预留）

```ts
type PatternId = "tap-to-reveal" | "single-choice" | "multi-choice" | "drag-to-target" | "slider" | "step-through";
```

交互模式是受约束的语义操作，不是任意自然语言。当前实现没有 `PatternCatalog` 类型：composition 的 `patterns` 参数保留但未读取；交互由 direction 的 `InteractionIntent` 加 composition 的 kind 专用模块落地。统一由 `InteractionPlan` / `PatternCatalog` 驱动的路径尚未启用（见 `docs/plans/answer-interactions.md`）。

### 3.4 DomainPack

```ts
interface DomainPack {
  id: string;
  version: string;
  semantic?: SemanticProvider;             // 有确定性求解器时提供；否则走 narrative
  direction: DirectionPolicy;
  composition: DomainComposer;
}
```

（2026-11-10）删除了没有消费者的 `contracts.requires`、`domainInput`、`lesson`、`coverage`：覆盖检查是通用横向阶段（§5.7），不按领域定制；
其余字段等真有消费者（版本兼容校验、领域输入解析）时再按需要加回。

（2026-11-10 追记）求解器是**能力**，不是领域：装配层把带 `semantic` 的领域包作为 `solvers` 列表注入，
content-model 按顺序尝试（解得出就用确定性步骤），derivation 用同一份列表（解得出就不调用模型）；
求解器附带的拆拍规则（`BeatSplitRule.transformOnly`，只作用于带公式变形的步骤）在装配时并入导演策略。
代数不再是独立领域：通用领域注入代数求解器、并直接认领解得出的题；大模型路由只在通用 / 电路之间选（温度 0）。
见 docs/plans/capability-routing.md。

- 新增学科只实现 DomainPack，不改 Orchestrator / compile / runtime；
- 没有求解器的领域走 `ContentModel.kind = "narrative"`，`semantic` 可缺省；
- 所有 DomainPack 必须通过同一套 conformance tests（正例/反例/引用完整性/golden E2E）。
- 实现上 `@aniany/domains` 分 `packs/`（DomainPack 语义）与 `profiles/`（组件、能力、编译设置的装配）；`scripts` 只留注册表、路由与 workflow 装配。目录与新增步骤见 `docs/domains/README.md`。

---

## 4. 新视觉/文档模型（D2：全新）

Composition 的输出 `SceneRepresentation` 与 Compile 的输入，采用全新文档模型，不再绑定 v1 DSL。这里只定义顶层结构与原则，逐字段取值见后续实现阶段的 Schema。

### 4.1 顶层

```ts
interface SceneDocument {
  schemaVersion: "2.0";
  id: string;
  language: string;             // "zh"
  theme: ThemeRef;              // 令牌，不写像素/颜色值
  assets: Asset[];              // 图片等，只放 assetId + 宽高比
  scenes: Scene[];
}
```

### 4.2 场景与节点

```ts
interface Scene {
  id: string;
  layout: LayoutIntent;         // 模板/槽位/区域，非坐标
  nodes: Node[];
  beats: Beat[];
  variables?: Variable[];
  interactions?: Interaction[];
}
```

- 节点 = 组件类型 + props + `layoutIntent`（slot/region/relative）+ `styleTokens`；
- 根节点不写 `x/y/width/height`，尺寸由 compile 的 measure/layout 计算；
- 组件类型来自 `ComponentCatalog`，props 由 ComponentManifest 的 propsSchema 校验。
- （2026-11-09 追记）`layoutIntent.region` 取值：`title`（标题带）/ `content`（缺省）/ `board`（整幕常驻的原题）/
  `overlay`（浮层：只在所属 beat 显示、居中盖在本幕内容之上，不进模板）；`layoutIntent.attach` 表示依附在同幕另一节点的子部件上。
- （2026-11-20 追记）`region=overlay` 可带 `overlaySlot`（`center` 缺省 / `bottom-left` / `bottom-right`）、
  `overlayScale`（0.2–1，额外缩小）与 `overlayDim`（false 时不压暗底层）；用于角落里不遮挡主画面的辅助面板。
- （2026-11-10 追记）浮层段：同幕连续带浮层的 beat 算一段，段首随第一个浮层把其余内容整体变淡（0.2，透出画布底色，相当于同色遮罩）、
  段尾恢复，段内浮层交叉淡化切换，不反复明暗。实现上 compile 把有浮层的幕里其余内容收进一个只做结构的底层组（`<scene>:__underlay`），
  时间轴只对它做一条不透明度补间——compile 仍只负责摆放与时间轴，不画遮罩；没有浮层的幕结构不变。

### 4.3 Beat 与时间轴

```ts
interface Beat {
  id: string;
  narration: { text: string; sentences?: string[]; /** @deprecated */ cues?: Record<string, string> };
  /** @deprecated 没有消费者，新文档不写（2026-11-09）。 */
  timeline?: TimelineExpr;
  emphasis?: string[];          // 本拍强调的同幕节点（此前已出现的），怎么强调由 compile 决定
  partChanges?: Array<{ part: string; action: "show" | "hide"; sentence?: number }>; // 子部件按第几句旁白出现 / 消失
}
```

保持 v1 的确定性时间轴语义：单一播放头、属性轨道、起始值由编译推导、`PROPERTY_CONFLICT`、Beat 时长 = max(动作, 旁白, minDuration)。

（2026-11-09 追记）时间轴由 compile 按中立信号编排：节点所属 beat 与可见性信号（常驻 / 临时 / 浮层 / 翻页 / 变淡）、
旁白分句（`sentences`，每句一个字幕条目）、`emphasis`（重描）、`partChanges`（子部件按句出现）。
`emphasis` / `partChanges` 的引用由 compile 校验（`COMPILE_BEAT_REF`，warning）。

**部件协议：** 组件用 `recipe.parts()` 声明可寻址部件（`PartSpec { name, dependsOn? }`）。
由事实组成的画面，对应某个事实的部件名只由 `factPartOf(类别, 事实 id)` 推出（实体 `e-<id>`、关系 `r-<id>`），
组件与 composition 都按这个约定，互不知道对方内部结构。`dependsOn`：依赖的部件都出现后本部件才出现（compile 补齐），
依赖须指向本组件声明过的部件（`COMPILE_PART_DEPENDS`，warning）。
可见性：有出现指令的部件在出现前隐藏，没有任何指令的部件跟随宿主显示（原 `initialVisible` 字段无人读取，已删除）。
**讲到时出现（通用）：** composition 对幕内声明了事实部件的节点，按导演的 `semanticRefs` / `emphasisRefs` 第一次涉及某事实的那拍
发出该部件的出现指令（同句错开）；一次都没涉及的实体部件随宿主出现；已有自己出现顺序的节点（如情景浮层）不参与。
compile 对没有自己出现指令、但依赖的部件有出现指令的部件，在依赖都出现后补齐出现（不早于依赖本身）。
**聚光灯（通用）：** `Beat.spotlight`（部件引用）——composition 由导演的 `emphasisRefs` 映射到对应部件及声明依赖它的部件；
compile 让被突出部件所在节点的其它已声明部件压暗（0.3），后续不再突出时恢复，只在亮暗变化时补间。
与 `Beat.emphasis`（重描）是两种意图，互不影响；引用由 compile 校验（`COMPILE_BEAT_REF`）。
**出场效果（通用）：** `PartSpec.enter?: "fade" | "draw" | "pop"`（缺省 fade）与 `origin?`（pop 的缩放中心）。
compile 对每条部件出现指令按声明追加补间：draw → `tween draw 0→1`（路径按自身长度归一化画出，只有填充的形状如箭头最后淡入）；
pop → `tween scale 0.6→1`（缓动 `backOut`，绕 origin）。只认部件声明，不认组件类型。
**runtime 版本要求：** 缓动 `backOut` 与补间属性 `draw` 需支持它们的 runtime / renderer；更早的版本按线性缓动、忽略 draw，
画面退化为淡入但不报错。

### 4.4 绑定 sidecar

```ts
interface SceneRepresentation {
  schemaVersion: "scene-representation/2";
  id: string;
  directionPlanRef: string;
  contentModelRef: string;
  document: SceneDocument;                 // 视觉权威结构
  nodeBindings: NodeBinding[];             // node → semanticRef
  beatBindings: BeatBinding[];             // beat → teachingStep/state/transition
  interactionBindings: InteractionBinding[];
  compositionReport: CompositionReport;    // 能力缺口/选择理由，诊断用
}
```

不把 bindings、visualIdentities、compositionPlans 等全部塞进一个上帝对象；诊断和证明信息放 `compositionReport`。

### 4.5 界面层（2026-11-09 追加，可选字段）

```ts
interface SceneDocument { /* … */ ui?: { nodes: Node[]; interactions?: UiInteraction[] } }
interface UiInteraction { id: string; kind: "reveal"; trigger: string; targets: string[] }
```

- 界面层是屏幕空间、跨幕常驻的节点（浮层、入口按钮），不受相机影响；位置只用中立意图 `layoutIntent.uiSlot` / `collapseTo`；
  `appear: "on-demand"` 的浮层正常播放中不出现、只在点按展开时显示；左上角的多个入口按顺序横排；
- compile 输出对应的 `playable.ui` 与 `playable.interactions`（reveal：点按 → 目标冻结在讲完时刻显示；
  可选 `dim` 声明展开期间变淡的节点，如浮层下面的幕；可选 `hitAreas` 给出触发点与各目标的命中矩形，
  `{ x, y, width, height, space: "screen" | "world" }`，取自界面层布局位置，见 §4.6 决定 1）；
- 点击判定由 runtime 的 `hitTest(engine, 点)` 完成：展开中的目标优先、触发点须可见、world 区域按相机换算；
  没有 `hitAreas` 的旧 playable 由渲染端按自己的元素点击兜底（2026-11-10）；
- 运行时唯一的手动状态是「展开中的交互」，跳转一律关闭，「给定时刻 → 画面」仍可复现；
  （作答交互落地后改为「时间 + 作答记录 → 画面」，见 §4.6；回看交互的规则不变。）
- 均为可选追加字段，旧产物不受影响，暂未升 `SceneDocument` / `playable` 版本号。来源与取舍见 `docs/lesson-forms/design.md` §6、7.2.1。

### 4.6 作答交互（2026-11-10 协议决定；2026-11-16 已实现 choice / fill / match / drag / slider）

> 先定协议、后写代码：这些决定一旦有 playable 在用就很难改。落地计划与剩余项见 `docs/plans/answer-interactions.md`。
> 当前实现：choice / fill / match / drag / slider 已接入；分支（seek）和自由文字输入未做，`effects` 的 highlight / pulse 仍是预留。

**分层（不变的原则）：** 外观由组件展开成现有图形节点（选项卡片、勾叉、滑块轨道），不用平台原生控件；
作答状态与判分归 runtime；渲染端只认图形节点，不认组件类型、不写判分。Web 与原生端共用同一份 playable 与 runtime。

```ts
// SceneDocument.interactions 的 choice 形状（composition 只填语义槽位）
interface ChoiceInteraction {
  id: string;
  kind: "choice";
  options: Array<{ id: string; nodeId: string; part: string }>; // 题板选项的节点 + 子部件
  correct: string[];
  multiple?: boolean;
  /** 在哪个 beat 结束时暂停；compile 换算成 playable 的 pauseAt。 */
  pauseBeat?: string;
}
```

compile 会把 `pauseBeat` 换算成 playable 的 `pauseAt`，按排版给出每个选项的 `hitArea`，并可生成 selected / correct / wrong 状态层；
playable 端的字段见 `packages/contracts/src/interaction-choice.ts`，fill / match / drag / slider 各有对应的 `interaction-*.ts`。
效果词汇见 `packages/contracts/src/effect.ts`；当前 runtime 执行 show / hide / set / tween，highlight / pulse 预留。

**决定：**

1. **命中区域由 compile 给出**，不让 runtime 自己算节点包围盒——文字 / 公式的真实宽度取决于字体，按几何推算各平台会不一致；
   runtime 提供 `hitTest(screenX, screenY)`，Web 与原生端都用它（现有回看交互是第一个迁移对象）。
   （2026-11-10 已落地：回看交互带 `hitAreas`，Web 改为按坐标经 `hitTest` 判定，见 §4.5。）
2. **画面 = 时间 + 作答记录**：作答记录 `{ answers: Record<interactionId, optionId[]>, submitted: string[] }` 可序列化、与时间无关；
   拖动越过答题点时**保留已答**、未答视为未答（不自动补答）。给定「时间 + 作答记录」，画面仍可复现。
3. **答题点暂停**：正常播放到 `pauseAt` 暂停，作答提交或点「跳过」后继续；拖动 / 跳章节不触发暂停。回看交互仍是「跳转即关闭」。
4. **第一版不做分支**：效果集合不含 `seek`（答错跳到讲解），时间轴保持一条线，总时长 / 章节 / 进度条语义不变。
5. **能力声明**：用到时写入 `requires`（如 `interaction.choice`），旧播放端提示更新、不报错。
6. **题从哪来**：先只做「原题本身是选择题 → 先让学生选、再逐项讲」——选项、对错、理由由 knowledge 给出、content-model 变成评判步骤，
   不需要新的模型调用；为非选择题出练习题需要新的生成与校验，排在很后面。
7. **文字输入**：数字 / 公式答案用画在图形里的自绘小键盘；真正需要自由文字时，playable 只声明输入区域（位置框 + 类型 + 判分规则），
   各平台在该位置叠原生输入框。当前 fill 已支持数字/文本判分，自由文字输入区域未做。

---

## 5. 阶段合同

### 5.1 `source` —— 资产规范化 + 识图

- **输入：** `RunRequest = { question?, language, audience?, assets?: UserAsset[] }`（`UserAsset` 为 content 引用，非 base64）
- **输出：** `SourceBundle { id, request, assets: SourceAsset[], readings: SourceReading[], diagnostics }`
- **kind：** 规范化 `pure`，识图 `model`
- **允许依赖：** contracts、AssetStore、视觉模型能力
- **禁止依赖：** knowledge / content-model / direction / composition / compile / DSL
- **失败：** `INPUT_INVALID`（不可重试）、`SOURCE_PARSE_FAILED`（不可重试）、`MODEL_TRANSIENT`（可重试）
- **重跑：** 规范化按 asset contentHash；识图按「asset hash + 预处理 profile + 视觉模型 + promptVersion」**逐图**缓存，换一张只重跑一张

关键合同：

```ts
interface SourceAsset {
  id: string;
  contentHash: string;
  mime: "image/png" | "image/jpeg" | "image/webp";
  width: number;
  height: number;
  byteSize: number;
  storageKey: string;
  normalizationProfile: string;
  provenance?: string;
}

interface SourceReading {
  schemaVersion: "source-reading/1";
  id: string;
  assetRef?: string;
  textBlocks: Array<{ text: string; confidence: "high" | "medium" | "low" }>;
  figures: Array<{ description: string }>;      // v1：只描述，不解题
  uncertainties: Array<{ note: string; severity: "info" | "warning" | "blocking" }>;
  modelProvenance: { provider: string; model: string; promptVersion: string; imageHash: string };
}
```

D5 约束：`bbox / tables / charts / diagrams` 后置为可选能力，v1 不进入必填 Schema。

**实现现状（2026-11-16）：** 资产规范化与识图文本已接入；`readWithVision` 目前只取文本，`figures` / `uncertainties` 为空，识图结果没有独立的结构化 Schema。`SourceAsset` 只作元数据，`AssetStore`、图片 `redraw` / `embed` 未落地；`SceneDocument.assets` 目前恒为空。D6 是目标，不是当前能力。

### 5.2 `knowledge` —— LLM 理解与解题 + 事实抽取

- **输入：** `{ source: SourceBundle }`
- **输出：** `KnowledgePack { id, concepts, claims, relations, uncertainties, frame, conclusion?, explanationUnits?, assessments?, plots?, geometry?, layout? }`
- **kind：** `model`
- **职责：** 默认一次模型调用完成「理解题目 + 解题 + 抽取事实」：概念 / 主张 / 关系 / 不确定性 / 问题意图；可写的题给出结论与理由（`conclusion`），
  有原文片段时给出逐项评判（`assessments`），能确定的坐标 / 几何事实给出 `plots` / `geometry`。这是默认唯一的解题 LLM 调用，下游 content-model 不再调用模型。
  实验 flag `--explanation-units` 开启时，会在主抽取后再调用一次模型，把 `conclusion.explanation` 组织成可选 `explanationUnits`；失败只降级，不阻断 Knowledge。
  `conclusion.explanationClaimRefs` 会过滤不存在的 claim id（warning `KNOWLEDGE_UNKNOWN_EXPLANATION_CLAIM`），避免旧 id/编造 id 让下游 claim 覆盖归零。
- **允许依赖：** contracts、文本模型能力
- **禁止依赖：** teaching / direction / composition / DSL / engine
- **失败：** `MODEL_TRANSIENT`（可重试）、`MODEL_CONTRACT`（一次 repair）、`MODEL_AUTH` / `MODEL_REQUEST`（不可重试）
- **重跑：** SourceBundle hash + promptVersion + model；改 teaching/direction/layout 不重跑
- **关系类型（2026-11-09）：** `relations.kind` 为封闭枚举 `RelationKind`（causes / transforms / sequence / contains / depends / contrasts / other）；
  模型给出枚举外的值按 other 收下（不触发重试）。`KnowledgePack` 合同仍接受字符串以兼容旧产物，
  content-model 用 `toRelationKind` 归一化（不在枚举里的一律 other，不猜同义词），`RelationRef.kind` 只取枚举。
  关系图组件按类型出样式（颜色 / 虚线 / 双向箭头）；other 保持默认样式。
- **关系的词（2026-11-09）：** 「导致」「包含」这类词属于措辞，由导演按语言给出 `DirectionPlan.lexicon.relationKinds`，
  composition 原样放进带关系的参考卡片 props（`relationLabels`），组件只负责画：边上写词（两框间放不下时不写，靠图例）、
  图下画图例（本图出现过且有词的类型，样例线与真实连线同一样式）。组件里不写自然语言；没有词表时画面不变。
- **为什么解题也在这里（2026-11-16）：** 一次模型调用比「先抽取、再解题、再归一化」多次串行更便宜；每个字段都会增加推理，所以只保留一个解题阶段。
  代价是新学科的新内容事实需要同时改本阶段的 prompt、`KnowledgePack` 合同和 content-model；这是有意的取舍，不是 content-model 遗漏了 model 实现。
  详见 `docs/remediation/plan.md` §0 与 `docs/decisions/0002`。

可选的解题与事实字段（完整 Schema 见 `packages/contracts/src/knowledge.ts`、`plot.ts`、`geometry.ts`）：

```ts
interface KnowledgePack {
  // …concepts / claims / relations / uncertainties / frame / modelProvenance
  conclusion?: {
    answer: string;
    explanation?: string[];
    explanationClaimRefs?: string[][];  // 与 explanation 一一对应，引用 claims id
    confidence?: "high" | "medium" | "low";
  };
  /** 可选：有序讲解单元；缺省时 content-model 沿用 conclusion.explanation。 */
  explanationUnits?: Array<{
    id: string;
    text: string;
    claimRefs: string[];
    relationRefs: string[];
    role?: "definition" | "mechanism" | "example" | "evidence" | "counterexample" | "conclusion";
  }>;
  // modelProvenance 可额外记录 explanationUnitsPromptVersion（如 a1/4）
  assessments?: Array<{ spanId: string; verdict: "correct" | "incorrect" | "key" | "trap"; quote?: string; reason: string }>;
  plots?: Array<{ kind: "numberline" | "cartesian"; attach?: "conclusion" | "last"; /* … */ }>;
  geometry?: Array<{ attach?: "conclusion" | "last"; /* points / segments / polygons / circles */ }>;
  /** @deprecated 新产物由 content-model 从问题推断；旧产物仍可透传。 */
  layout?: "table" | "compare" | "timeline";
}
```

关键合同（D4 事实性）：

```ts
interface Claim {
  id: string;
  text: string;
  evidenceRefs: string[];              // 文本片段 / 图片区域 / 来源
  confidence: "high" | "medium" | "low";
  verification: "verified" | "unverified" | "conflicting" | "assumption";
  modality: "text" | "image" | "computed";
}

interface ProblemFrame {
  intent: "solve" | "explain" | "why" | "how-to" | "compare" | "summarize" | "critique";
  domainPackId?: string;
  contentKind: "computed" | "narrative" | "procedural" | "comparative";
  audience: { language: string; level?: string };
  depth: "brief" | "standard" | "deep";
  requiredCapabilities: string[];       // 已弃用：knowledge 固定写 []，direction 不读（能力由 direction 按快照决定）
}
```

旁白规则：不得引入 `Claim` 之外的数字/公式/结论；`unverified` 不得写成确定事实；`conflicting` 必须显式暴露。

### 5.2.1 `derivation` —— 解答题逐行推导（可选增强，整改 R10 新增）

- **输入：** `{ source: SourceBundle, knowledge: KnowledgePack }`；**输出：** `DerivationBundle`（`derivation-bundle/1`）
- **kind：** `model`；只整理 knowledge 已给出的解答，不重新解题。
- **适用：** `intent=solve`、有 `conclusion`、且不是选择题（source 无 option 片段）；否则跳过。
- **内容：** 按小问分组（`sections[].title` 是题目结构事实），一步 = 一行公式（LaTeX）+ 一句不含公式符号的口语说明。
- **失败：** 与 §5.5.1 画面计划同一套规则：没有模型 / 失败 / 不合格 → 空推导 + 诊断，阶段不失败。
- **消费者：** 只有 content-model（推导是内容事实；分幕、标题措辞、呈现由下游决定）。

### 5.3 `content-model` —— 确定性事实归一化

- **输入：** `{ knowledge: KnowledgePack, source: SourceBundle, derivation?: DerivationBundle }`；`frame` 取自 `knowledge.frame`
- **输出：** `ContentModel`（四 kind 联合）
- **kind：** `pure`；当前实现不调用模型。有 DomainPack 求解器且解得出来时，用求解器步骤覆盖知识阶段的结论；
  否则把 knowledge 的 `assessments` / `conclusion` / `claims` 映射成步骤。若 `knowledge.explanationUnits` 存在，
  用 `projectExplanationUnits` 替换 reason Step，按 claim 重叠复用原 `step-reason-N` id；Step 形状不变，Direction/Composition 不感知。
- **允许依赖：** contracts、DomainPack 求解器（可选）、工具接口（预留）
- **禁止依赖：** direction / composition / DSL / layout / renderer
- **失败：** 当前实现只产出成功；缺数据时降级为空步骤或带诊断。合同保留 `DOMAIN_INPUT_INCOMPLETE` / `DOMAIN_INVARIANT_VIOLATION` /
  `DOMAIN_REFERENCE_INVALID` 供求解器接入时使用（不可重试）。
- **重跑：** knowledge / source / derivation hash + solver version；`explanationUnits` 属于 knowledge，hash 变化会重跑

```ts
interface ContentModel {
  schemaVersion: "content-model/1";
  id: string;
  kind: "computed" | "narrative" | "procedural" | "comparative";
  frame: ProblemFrame;                 // 从 knowledge 透传
  sourceRefs: string[];
  entities: EntityRef[];
  claims: ClaimRef[];
  relations: RelationRef[];
  comparison?: ComparisonTable;        // 对比课：对象 × 维度 → 要点
  steps?: Step[];
  sections?: Array<{ id: string; title: string }>;
  material?: MaterialBlock[];          // 题干整段 / 选项，供题板与标注
  plots?: PlotFact[];
  geometry?: GeometryFact[];
  layout?: "table" | "compare" | "timeline";
  answer?: Answer;
  target?: TargetRef;
  assumptions: Assumption[];
  uncertainties: Uncertainty[];
  domainPayload?: { packId: string; packVersion: string; payload: unknown };
}
```

**职责说明（2026-11-16）：** 本阶段是事实装配，不是第二个解题阶段。`narrative` 的结论与理由来自 knowledge；
本阶段只把它们变成带 `kind` / `verdict` / `refs` / `claimRefs` 的结构化步骤，并把 `plots` / `geometry` 的粗粒度挂载点解析成 `stepRef`。

`domainPayload` 只被对应 DomainPack 的 Composer 读取；Director 通过通用字段（entities/claims/relations/steps）理解内容。
`RelationRef.kind` 取 `RelationKind` 枚举（见 §5.2）。

`comparison` 只在 `kind=comparative` 时给出：content-model 从已有 claims、实体与步骤里抽取“对象 × 维度”的要点，
不新造值；缺少某维度时该单元格留空，由对比组件显示占位。它属于内容事实，不改 direction / composition 合同。

步骤只给事实：`Step.kind`（`assessment` / `reason` / `derivation` / `conclusion` / `knowledge`）+ verdict / subject / 理由 / 锚点 / 关系引用；
`Step.title` 只留给领域求解器的事实性步骤名（如「移项」）。标题与旁白的措辞、知识点步骤讲不讲 / 何时讲，都在 direction。
有 `derivation` 推导时（非选择题解答题），推导步骤（`kind=derivation`、`formula`、`section`）取代逐条理由，
`ContentModel.sections` 给出小问名，`kind` 记为 `computed`。
解答题（`intent=solve`、非选择题）总是给出题目步骤（`kind=given`）并带上讲解材料（原题），不依赖 LLM 是否给出题干关键条件；
direction 把它放在最前、以原题为画面主体，旁白说清本题要求（按小问名），不逐字念题干；并给出点按回看意图。
composition：带回看意图的材料 beat → 界面层「原题卡片（题板 + 底板，`appear: on-demand`）+ 题目入口」，
入口从下一幕开头出现（题板离开画面后）；后面没有别的幕时题板一直在画面上，不生成入口。

### 5.4 `direction` —— 讲解顺序 + 视觉意图 + 交互意图

- **输入：** `{ contentModel: ContentModel, capability: CapabilitySnapshot, frame: ProblemFrame }`；`frame` 由 content-model 透传，policy 由装配层注入
- **输出：** `DirectionPlan`（每拍 `InteractionIntent`；`InteractionPlan` 是预留子合同，当前不产出、不消费）
- **kind：** 当前实现是 `pure`（确定性导演）；model Director 是后续可替换实现
- **允许依赖：** contracts、DirectionPolicy（DomainPack 提供）
- **禁止依赖：** 组件名、坐标、slot、DSL、layout、renderer
- **失败：** 当前实现不失败；`DIRECTION_UNSUPPORTED` / `DIRECTION_COVERAGE` / `DIRECTION_STRUCTURE` 作为诊断（warning / info）输出。
  `DIRECTION_REF` 为合同错误码预留；能力缺口走 warning + 降级，不阻断整节课。
- **能力来源：** 只取自 `CapabilitySnapshot`。公式步骤 → `visual.equation.transform`；其余步骤 → `DirectionPolicy.visualCapabilities`（缺省 `visual.text`）；
  与快照取交集。快照外的能力当前实现为 `DIRECTION_UNSUPPORTED` **warning**：视觉意图回退 `visual.text`、交互意图省略，不阻断讲解
  （偏离上一行「失败」：能力缺口有确定的降级，失败只会让整节课不出）。
- **措辞：** 标题（`BeatPlan.heading`）与旁白句式按 `frame.audience.language` 取措辞表（目前只有中文，其它语言回退中文）。
- **讲解顺序：** 知识点步骤由 `DirectionPolicy.introduceKnowledge` 决定放最前或不讲（不讲的不计覆盖缺失）。
- **知识点：** 单独一幕；先一拍介绍涉及的概念，再每个有定义的概念一拍（旁白「名称：定义」，`emphasisRefs` 指向该概念）。
  composition：关系图放常驻区、概念卡逐条替换（一次一条，不溢出）；讲完后的回看是按需出现的紧凑卡片 + 入口（下一幕开头出现）。
- **分幕：** 按 `Step.section` 切分，连续同一小问一幕；没有小问的题整题一幕。
- **复盘：** 有小问推导时，结论逐问回顾结果（每问最后一步的公式 + 口语说明，一问一拍），画面主体是公式；
  否则回顾同一幕里此前与结论相关的标注。
- **画面主体：** 步骤在讲解材料上有标注 / 回顾 → `visual.focus=material`，否则缺省 content。
- **重跑：** contentModel + capability + policy version

```ts
interface DirectionPlan {
  schemaVersion: "direction-plan/1";
  id: string;
  contentModelRef: string;
  scenes: ScenePlan[];
  /** 全课共用措辞（按讲解语言）：relationKinds = 本课出现过的关系类型 → 词；没有可写的词时不给。 */
  lexicon?: { relationKinds?: Partial<Record<RelationKind, string>> };
  /** 导演按策略故意不讲的内容步骤（区分漏讲与故意不讲）。 */
  omittedSteps?: Array<{ stepRef: string; reason: string }>;
  diagnostics: Diagnostic[];
}

interface ScenePlan {
  id: string;
  role: "introduce" | "develop" | "compare" | "verify" | "summarize";
  beats: BeatPlan[];
}

interface BeatPlan {
  id: string;
  contentStepRef: string;                 // 指向 ContentModel
  semanticRefs: string[];                 // state/claim/relation
  heading?: string;                       // 所属步骤的标题：导演按讲解语言的措辞表给出（标题带 / 卡片标题用）
  visual: {
    requiredCapabilities: string[];       // 只认 Capability id
    preferredCapabilities: string[];      // 保留；当前未启用第二套偏好
    emphasisRefs: string[];
    focus?: "material" | "content";       // 画面主体：讲解材料（只靠标注 / 回顾）或讲解内容（缺省）；按步骤结构判定
    salience?: "key" | "normal";          // 重要程度：key = 结论 / 关键结果（composition 选醒目的文字角色）；只表达语义
    annotations?: AnnotationIntent[];     // 只给含义，画法由 composition 决定
    reference?: boolean;                  // 本拍讲的是可回看的参考内容
    revisit?: SpanAnchor[];               // 复盘：此前标注过的位置
  };
  narration: {
    text: string;
    sentences: string[];                  // 一句一句显示 / TTS 的朗读单元
    claimRefs: string[];
    semanticRefs: string[];
  };
  interactionIntents: InteractionIntent[];
}

interface InteractionIntent {
  id: string;
  beatRef: string;
  purpose: "reveal" | "check-understanding" | "guided-practice" | "explore" | "compare";
  learnerAction: "tap" | "choose" | "drag" | "input" | "observe";
  targetRefs: string[];
  requiredCapabilities: string[];
}
```

`InteractionPlan` 是预留子合同（不单独成阶段）：类型已经定义，但当前 direction 不输出、composition 不消费。
当前交互链路是 `InteractionIntent` → composition 的 kind 专用模块（choice / fill / match / drag / slider）→ compile 信封 → runtime 状态机。
统一用 `InteractionPlan` / `PatternCatalog` 驱动的实现见 `docs/plans/answer-interactions.md`；在它落地前，不要把这里当成已生效的合同。

```ts
interface InteractionPlan {
  id: string;
  intentRef: string;
  pattern: PatternId;
  capabilityRef: string;
  bindings: Record<string, string>;   // 语义槽位，不是 nodeId
  variables?: Array<{ id: string; min: number; max: number; step?: number }>;
  effects: Array<"select" | "reveal" | "hide" | "pulse" | "seek" | "set" | "add">;
}
```

### 5.5 `composition` —— 能力 → 组件/模板 → SceneRepresentation

- **输入：** `{ directionPlan, contentModel, components: ComponentSnapshot, patterns: PatternId[], figurePlans?, scenarios?, flowPlan? }`；
  可注入 `VisualCatalog`、LayoutPolicy、DomainComposer
- **输出：** `SceneRepresentation`（§4.4）
- **kind：** `pure`（确定性；LLM Composition 是后续可替换实现）
- **允许依赖：** contracts、ComponentSnapshot、VisualCatalog、DomainComposer、可选画面计划产物
- **禁止依赖：** model / prompt、layout 几何、DOM / 浏览器、compile
- **失败：** 当前实现会因能力缺口返回 `COMPOSITION_UNSUPPORTED`；`COMPOSITION_BINDING` / `COMPOSITION_CONTRACT` 为合同预留。
- **重跑：** direction + contentModel + components / visualCatalog / layout / theme / language / patterns

职责边界：Director 决定「讲什么、分几幕、视觉重点」，Composition 决定「用哪些组件、什么模板、什么关系」，Layout（在 compile 内）决定「尺寸、位置、间距、越界」。三者不交叉。

当前 `patterns` 参数保留但未读取；能力选择按 `requiredCapabilities` 顺序取第一个有组件实现的能力，最后回退 `visual.text`。能力 fallback 链、组件版本/优先级尚未启用。

### 5.5.1 追记：可选的画面计划阶段（2026-11-09）

基线是 6 个主干阶段；实现中另有三个**可选的 model 阶段**，产出画面计划、只被 composition 消费：
`figure-plan`（示意图，电路领域）、`scenario`（按步骤的情景面板，通用领域，见 `docs/lesson-forms/design.md` §7.7）、
`flow-plan`（整题一张解题流程图）。另有 `derivation` 产出内容事实、只被 content-model 消费（见 §5.2.1）。
`scenario-bundle/1` 可选 `canvases`：一张稳定画布覆盖多个步骤，元素 id 跨步骤不变；composition 优先消费 canvas，旧 `panels` 继续兼容。

- 画面计划只依赖 content-model（figure-plan 另加 source），不被 direction 依赖，direction / 合同不变；
- 下游（composition 对 figure-plan / scenario / flow-plan、content-model 对 derivation）把它们声明为**可选依赖**：只装配基线 6 个阶段也能跑通（有测试）；
- 失败、无模型或校验不合格时输出空计划 + 诊断，阶段不失败（可选增强，不阻断讲解，退回无画面计划的讲解）；
- composition 把它们当作可选输入（`figurePlans` / `scenarios` / `flowPlan`），按步骤 / beat / 幕绑定。

**示意图布局与连线（2026-11-10）：** 分层布局（`figure.layout.rank/2`）先把成环的边临时反向再分层（不再退回网格），
跨层的长边在每个中间层占一条窄通道（虚拟节点），层内按邻居的平均位置重排以减少交叉（交叉数相同则保持原顺序）。
（rank/3）交叉轴坐标对齐到相邻层邻居的中位位置（保序回归保证顺序与间距），离某个邻居 30px 以内时吸附对齐。
布局结果可带 `edges[].via`（长边途经点），转成示意图时写入连线合同的可选字段 `ConnectorSpec.via`；
示意图组件让连线依次经过途经点：orthogonal 画折线，其余画平滑曲线（两端切线沿主方向）。没有途经点的连线照旧按两端路由。
`FigureLayoutContext.mainGap` 可单独加大层间距（关系图有边上词时用，上限 120）。
连线 `route: "curve"`：平滑曲线，两端沿引脚所在边的向外法线进出（组件按引脚在包围盒上的位置推出法线），经过途经点时顺着走向；
端点可带 `shift`（相对引脚的偏移）错开出线口。关系图所有关系线用 curve，同一引脚上的多条线按另一头的位置沿边均匀错开，层间距 72。
路由兜底：没有途经点的直线如果压住别的符号（两端所在的除外），依次试向两侧鼓出的弧线，取第一条不压框的；都不行时仍画直线。

（2026-11-10 追记）第三个画面计划阶段 **flow-plan**（解题流程图，见 docs/plans/flow-chart.md）：依赖 content-model、只被 composition 当可选依赖消费，direction 不知道它。
产物 `flow-plan/1` 是整题一张流程图（节点带本题事实与数值、注明所属步骤；边写为什么；错误思路打叉）。
适用：有推导 / 计算的内容；步骤带公式逐项变形（求解器）的不画。composition 在不以题板 / 知识点为主体的幕里以它为画面主体（取代逐拍板书），
节点在所属步骤的第一拍按组出现（`Beat.partChanges[].group`：同组同时出现、组间留出阅读时间）。

### 5.6 `compile` —— 确定性编译

- **输入：** `{ document: SceneDocument, settings: CompileSettings, representationRef }`
- **输出：** `CompiledArtifact`
- **kind：** `pure`
- **允许依赖：** 能力包（measure/layout/timeline/validation）
- **禁止依赖：** source/knowledge/content-model/direction/composition、model、DOM
- **失败：** `COMPILE_CONTRACT`（L1）、`COMPILE_LAYOUT`（L3）、`COMPILE_TIMELINE`、`COMPILE_VALIDATION`（L4/L5），不可重试
- **重跑：** document hash + build fingerprint + settings；布局/组件/字体版本变化自然失效
- **密度：** 讲解内容放大上限 = 屏幕比例 × `CompileSettings.contentRatio`（设备配置，缺省 `core.CONTENT_RATIO = 0.8`），
  所有版式与界面层浮层共用；间距与角落控件按屏幕比例。版式只决定怎么排，不各自决定多大。
- **文字角色：** composition 只给节点选语义角色（`props.textRole`，如 `scene-heading`），不写字号 / 颜色；
  compile 入口按 `core.TEXT_ROLES` 展开成样式属性（节点显式属性优先），测量、布局、展开同源；组件只认样式属性。

内部模块（不是持久化阶段）：

```text
prepare   SceneDocument → PreparedCompilation
measure   PreparedCompilation + MeasurementProfile → MeasurementResult
layout    MeasurementResult + LayoutIntent → LayoutResult（不持久化）
timeline  LayoutResult → FlatTimeline
validate  → ValidationReport
package   → CompiledArtifact
```

**画法 token（2026-11-09）：** 图元 paint 除 fill / stroke 外还有 `gradient`、`shadow`，都只写 token。
渲染端：`gradient.*` 为自上而下两色（`|` 分隔），带 gradient 的图元优先用渐变、主题没给时退回同一图元的 fill；
`shadow.*` 为 drop-shadow 参数，盒子用 box-shadow、路径与文字用 drop-shadow。组件应同时给 fill，保证旧渲染端画面完整。
**主题预设：** 渲染端按 `SceneDocument.theme.id` 选预设（`classroom` 暖色纸张、`blackboard` 黑板），未知 id 用默认；
宿主显式传入的主题优先。预设只换 token 值，不改组件与时间轴。

```ts
interface CompileSettings {
  themePreset: string;
  measurerProfile: string;
  layoutEngine: { id: string; version: string };
  components: ComponentSnapshot;
  limits: Record<string, number>;
  /** 输出视口；缺省等于画布（无相机）。 */
  viewport?: { width: number; height: number };
  /** 讲解内容相对屏幕比例；缺省 core.CONTENT_RATIO。 */
  contentRatio?: number;
}

interface CompiledArtifact {
  schemaVersion: "compiled-artifact/3";   // V2 全新，不复用 v1/v2
  artifactId: string;
  documentRevision: string;
  buildFingerprint: string;
  artifactHash: string;
  playable: string;                        // encode 后的可播放数据
  ok: boolean;
  issues: Diagnostic[];
}
```

compile 只读 `document`，不读 bindings、不读 ContentModel / DirectionPlan。

**诊断约定（2026-11-16）：** compile 的业务不合格放在 `CompiledArtifact.ok=false` + `issues`，不是阶段级 `diagnostics`。
ArtifactEnvelope.diagnostics 为空是正常的；Studio / 发布门禁应直接读 `CompiledArtifact.issues`。

**播放能力声明（2026-11-10）：** playable 带可选字段 `requires: string[]`，由 compile 按实际用到的内容生成
（协议函数 `playableFeatures`：`timeline.* / tween.* / easing.* / highlight.* / shape.* / paint.* / interaction.*`、`camera`、`ui.layer`）。
每种播放端声明自己支持的特性（Web 端为 `WEB_PLAYER_FEATURES`），加载时用 `missingFeatures` 比对：缺了照常播放（画面可能退化）并提示更新播放器，不报错。
旧 playable 没有 `requires`，视为没有要求；不升 `playable/2`。测试保证合同里每个枚举取值都在 Web 端登记过。

### 5.7 横向能力

- **`verification`**：输入 KnowledgePack + ContentModel + DirectionPlan，输出 `VerificationReport`（`unverified` / 矛盾清单、旁白引用的 claim 是否存在）。不修改被验证产物。
  （2026-11-10）作为只报告的纯阶段接入 DAG。溯源依据：content-model 给每个步骤记能确定的支撑主张（`Step.claimRefs`：
  评判步骤取证据落在该片段上的主张、选择题结论取判为正确的选项的主张，确定不了就不填），direction 把它放进 `narration.claimRefs`。
  检查：引用不存在的主张（error）、讲了未核实 / 矛盾 / 假设的主张（warning）、讲了结论但结论置信不高（low = warning、medium = info）、
  没有支撑主张的讲解步骤（info，溯源覆盖情况）。
  （补充）结论理由与推导步骤的支撑主张由模型标出：knowledge 的 `conclusion.explanationClaimRefs`（与 explanation 一一对应）、
  derivation 每步的 `claimRefs`（输入带上 claims）；content-model 只保留存在的 id（编造的记 `CONTENT_UNKNOWN_CLAIM_REF` 警告），
  非选择题的结论取这些主张之和。均为可选字段，旧产物没有就不填。
- **`coverage`**：输入 DirectionPlan + SceneRepresentation + ContentModel，追踪 `contentStep → beat → node → semanticRef`，输出 `CoverageReport`（status + diagnostics）。
  （2026-11-10 修订）**只报告、不阻断 compile**：作为纯阶段接入 DAG，没有阶段依赖它，编译结果不受影响。
  合法语义引用 = 实体 ∪ 主张 ∪ 步骤 ∪ 关系；导演在 `DirectionPlan.omittedSteps` 里声明的步骤（故意不讲）只给 info。
  是否因 error 拒绝发布由发布方决定：播放器生成在 `ANIANY_COVERAGE_GATE=strict` 时拒绝，缺省只记录到运行 meta。
  理由：compile 只读 document、业务不合格不当阶段失败（§2.3）；门禁属于发布决策。原规格「默认 strict 阻断 compile」在 7 条真实课程上会误挡 6 条。
- **`render-qa`**：输入 CompiledArtifact + viewport 矩阵，输出 `RenderQaReport`（`not-run | skipped | pass | fail`）。失败不回滚 artifact。
  当前只在 `scripts/render-qa.ts` 里调用，未接入 workflow；没有真实 renderer 时返回 `not-run`。

---

## 6. 失败语义

区分四种动作，不混用：

| 动作 | 含义 | 触发 |
|---|---|---|
| `retry` | 同输入同版本重试瞬态错误 | 网络、5xx、超时、浏览器启动失败 |
| `repair` | 阶段内基于诊断修改 LLM 输出 | 仅 model 阶段，有界次数 |
| `rerun` | 新输入/新版本/用户强制 | 输入 hash 变化或 `rerunStageIds` |
| `fail` | 不可恢复，停止下游 | 契约、语义不变量、编译硬错误；direction 覆盖 / 能力缺口当前是诊断，不阻断 |

错误码前缀：

```text
INPUT_* / CONTRACT_*        不可重试
MODEL_TRANSIENT             可重试
MODEL_CONTRACT              一次 repair 后失败
SEMANTIC_*                  不可重试（内容模型领域不变量）
DIRECTION_*                 不可重试
COMPOSITION_*               不可重试
COVERAGE_*                  不可重试（strict）
COMPILE_*                   不可重试
RENDER_TRANSIENT            可重试一次
RENDER_ASSERT               不可重试，但不回滚 artifact
CANCELLED                   协作取消，保留已完成上游
INTERNAL                    不可重试，记录输入 hash 现场
```

**禁止：** 任何阶段在内部偷偷调用下游实现做修复。修复循环必须由 Orchestrator 显式管理，记录修复次数、原因、输入版本、每次输出、最终是否通过。

---

## 7. 重跑 / 局部再生矩阵

| 变化 | 需要重跑的阶段 |
|---|---|
| 用户问题/图片变化 | source 及下游 |
| 识图模型/prompt 变化 | source 的 read 部分及下游 |
| knowledge prompt/模型变化 | knowledge 及下游 |
| derivation 模型/prompt 变化 | derivation、content-model 及下游 |
| content-model 算法变化 | content-model 及下游 |
| direction 算法/policy 变化 | direction 及下游 |
| composition 组件/目录/版式变化 | composition / compile |
| figure-plan / scenario / flow-plan 模型或 prompt 变化 | 对应增强阶段及下游 composition / compile |
| 新增组件（能力不变） | composition / compile |
| 新增能力 | direction / interaction / composition / compile |
| 换 layout 算法 | compile |
| 换 renderer 实现 | 不重跑内容生产/编译 |

重跑语义：

- `rerunStageIds` 强制重跑指定阶段；若输出 contentHash 与旧值相同，下游保持跳过；
- `rerunFrom(stageId)` 强制该阶段及所有下游；
- 恢复 run 必须校验 `workflowId + workflowVersion + contractVersion`，不一致拒绝 resume；resume 语义要求沿用同一 seed（调用方负责，当前实现不单独校验 `seedHash`）；
- `skipped` 必须保留 `sourceStageRunId`，不覆盖原 stage run 记录；
- Artifact 只追加不覆盖；失败阶段绝不留下「看似完成」的产物。

### 7.1 先播后补（渐进交付，2026-11-10 追加）

慢的增强阶段（情景面板，开思考时 60–120s）不再挡住首播。**不改任何阶段、不加新合同**，只在装配层组合已有的两个机制：可选依赖 + 原地恢复。

- **谁能延后**：由领域装配声明（`DomainProfile.deferred`，当前通用领域是 `scenario` + `flow-plan`）。只能是下游当可选依赖、且不改变课程结构的增强；推导会改变步骤结构，不能延后。误把必选依赖声明为可延后时，首趟按 `CONTRACT_UNKNOWN_DEPENDENCY` 失败（流水线自带校验）。
- **两趟**：首趟用「去掉可延后阶段」的装配跑出可播课（id / 版本不变）；补全用完整装配按同一 `runId` 原地 resume——输入未变的阶段复用（不重复调用模型），增强阶段执行，依赖它的下游因输入变化自动重跑。两趟必须共用同一运行时（确定性阶段产物只在内存里）。
- **失败语义**：首趟失败 = 生成失败；补全失败不推翻已交付的课，`meta.enhancement = { status: "failed", error }`，课程保持首个版本。
- **重放**：增强未完成（`pending` / `failed`）的运行，历史现算 / 重跑 / 冻结都用去掉这些阶段的装配（`replayWorkflow`），否则会对着没有产物的模型阶段调用占位模型而失败。
- **接口**：`POST /api/generate` 带 `progressive: true` 时返回 NDJSON 事件流（`preview` → `final`，或 `error`）；不带时保持原来的单次 JSON。服务端不保存会话，断线后最终版本仍写入历史。
- **播放器**：只多一个 `Player.replace(playable)`——同一节课换版本，按分镜对位保持进度与播放状态（增强可能加长有浮层的分镜，不能按绝对时刻对齐）。播放器不知道两个版本差在哪。

---

## 8. 契约测试、依赖 lint 与验收

### 8.1 必须有的测试

- 契约测试：每个 Artifact Schema 的正例/反例/迁移；
- 实现 conformance：同一合同下不同 Director / Composer / LayoutEngine 行为一致；
- golden corpus：每个领域固定题集 + 事实 + 截图 + 交互；
- 语义回归：改旁白不改事实；
- 视觉回归：截图基线；
- LLM replay：录制响应离线跑；
- 依赖 lint：三条红线在 CI 直接失败。

### 8.2 独立性验收表

唯一标准：**改一个阶段的实现，下游代码 diff = 0。**

| 你改动 | 预期结果 |
|---|---|
| 换 Direction 实现（LLM→规则） | 只改 direction 一个包，下游 diff = 0 |
| 加一个学科（复用现有内容事实） | 只新增 DomainPack / DomainProfile，核心零改动 |
| 加一个新的内容事实（新图形、新解题字段） | 必须同时改 knowledge prompt、KnowledgePack 合同和 content-model；这是当前单次解题调用的取舍 |
| 加一个组件 | 只改 composition/renderer，director 不变 |
| 换布局算法 | 只改 compile 内的 layout engine |
| 换渲染平台 | 不改任何上游 |
| 改某输出合同 | 升 major + migration，明确影响范围 |

---

## 9. 落地顺序（历史建议，已完成）

> 本节保留立项顺序作为背景；当前实现状态与偏差见 §5。新增工作按 `docs/remediation/plan.md` 与 `docs/plans/` 的进度记录推进。

1. 先写 contracts 包：ArtifactEnvelope / StageOutcome / Diagnostic / 各阶段 Schema / 版本常量；
2. 再写 pipeline 执行器（DAG、端口绑定、缓存、重跑、恢复、失败分类），用纯函数假阶段测试；
3. 一条垂直切片：带图数学题 `source → knowledge → content-model → direction → composition → compile`，用真实识图模型 + 截图验证；
4. DomainPack 抽取（先 algebra，再 process-flow 验证结构扩展）；
5. 横向 verification / coverage / render-qa；
6. 依赖 lint + 独立性验收表纳入 CI。

**开工前冻结的四份合同：** 本文 + 各阶段 Schema + ID 规范 + CapabilityCatalog 版本。接口可以重写，错误的合同边界会把 V2 拖回现状。
