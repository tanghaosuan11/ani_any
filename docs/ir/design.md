# 分层 IR / DSL 设计

> 状态：**规划 + 第一批实现**。本文把「LLM → DSL → 确定性编译 → 布局/动画/交互 → 渲染」收敛成分层 IR 方案。
> 基线：`bd6e36c`。关联：`docs/v2-contracts-spec.md`、`docs/direction/design.md`、`docs/components/design.md`。
> 原则：**LLM 只产出 `FigurePlan`；编译器拥有归一化、布局、动画、交互、渲染。**

---

## 实现进度（2026-11-05）

| 项 | 状态 | 位置 |
|---|---|---|
| `FigurePlan` / `FigureGraph` 合同 | ✅ | `packages/contracts/src/figure.ts` |
| `normalizeFigurePlan` / `validateFigureGraph` | ✅ | `packages/figures/src/normalize.ts` |
| 结构/引用/端口校验 + 诊断 | ✅ | 同上 + `packages/figures/test/normalize.test.ts` |
| `layoutFigure`：grid/rank + 可注入 Strategy/SymbolMetrics | ✅ | `packages/figures/src/layout.ts` |
| `FigureGraph + LayoutResult → DiagramSpec`（schematic 适配） | ✅ | `packages/components/src/figure-spec.ts` |
| 端到端 FigurePlan → playable | ✅ | `tests/figure-pipeline.test.ts` |
| 电路 rail 策略 + `compileCircuitFigure` | ✅ | `packages/domains/src/packs/circuit.ts` |
| 有求解器时 content-model 强制走 computed（不被 LLM 误判挡住） | ✅ | `packages/authoring/src/content-model.ts` |
| 箭头独立 leaf（修正正交线被 fill 成大三角） | ✅ | `packages/components/src/diagram.ts` |
| label 文本测量 + 统一避让布局 + 画布扩展 + 重叠质量门 | ✅ | `packages/figures/src/layout.ts` |
| 两节点双导线 2-环 + 非简单回路分支分层 | ✅ | `packages/domains/src/packs/circuit.ts` |
| `circuitComposeProps`（DomainComposer 薄封装） | ✅ | 同上 |
| 领域端到端（FigurePlan → playable） | ✅ | `tests/circuit-figure-domain.test.ts` |
| 流程/其他领域布局策略 | ⏳ 下一步 | 新 domain pack |
| AI SDK 适配（任意 LanguageModel + OpenAI-compatible 工厂） | ✅ | `packages/models/src/ai-sdk.ts` |
| `figure-plan`（prompt + schema + 有界 repair + 录制回放） | ✅ | `packages/authoring/src/figure-planner.ts` |
| 端到端 LLM → FigurePlan → domains/circuit → playable | ✅ | `tests/figure-plan-circuit.test.ts` |
| OpenCode Go 本地 auth 解析 + DeepSeek Flash | ✅ | `packages/models/src/opencode-go.ts` |
| `pnpm figure:plan` CLI（live 已验证） | ✅ | `scripts/figure-plan.ts` |
| `figure-plan` 阶段 + composition `composeProps` 接入 | ✅ | `packages/authoring/src/figure-plan.ts` |
| `DomainComposer.composeProps(beat, type, plan)` | ✅ | `packages/contracts/src/domain-pack.ts` |
| `circuitDomainComposer` | ✅ | `packages/domains/src/packs/circuit.ts` |
| workflow `figureModel` 注入接口 | ✅ | `packages/workflow/src/workflow.ts` |
| 运行时模型装配（env 优先 / OpenCode Go 兜底） | ✅ | `scripts/lib/llm.ts` |
| `scripts/run` 默认 OpenCode Go（live 全链路） | ✅ | `scripts/run.ts` |
| 图规划领域过滤（避免代数题多调用） | ✅ | `packages/authoring/src/figure-plan.ts` |
| 电路 DomainPack（direction/composeProps/coverage） | ✅ | `packages/domains/src/packs/circuit.ts` |
| `DirectionPolicy.visualCapabilities`（领域强制视觉能力） | ✅ | `contracts/src/domain-pack.ts` |
| FigurePlan 单次消费 / 无图 beat 跳过视觉 | ✅ | `authoring/src/composition.ts` |
| `pnpm circuit` 全链路（OpenCode Go → 电路图） | ✅ | `scripts/run-circuit.ts` |
| `AnimationPlan` 合同 + 编译到 playable（show/hide/highlight/move/tween） | ✅ | `contracts/src/animation.ts`、`engine/src/timeline.ts` |
| 播放器内 AI 生成（电路/通用 + 自动播放） | ✅ | `apps/player-web/vite.config.ts`、`scripts/lib/generate-playable.ts` |
| `InteractionPlan` 运行时（click/reveal/hide/select/pulse/seek/set/add） | ⏳ 下一步 | — |

---

## 0. 一句话

旧代码的 DSL 是「一个 `AnimationDocument` 包所有层」；新架构改成**多层 DSL/IR**：

```
Semantic IR → FigurePlan(DSL) → FigureGraph(IR) → LayoutResult → SceneDocument
            → AnimationPlan / InteractionPlan → Kernel / Playable
```

DSL 还要，但它是**每层一个可校验 schema**，不是一个万能文档；LLM 只写到 `FigurePlan`。

---

## 1. 项目目标与约束

- 输入一个知识问题，输出可播放、可交互、跨端的二维讲解动画。
- LLM 只负责「理解题目、决定讲什么、给出图/动作意图」，**不画坐标、不写 HTML/SVG/CSS**。
- 编译后必须确定性：同输入同输出；可缓存、可回归、可录制回放。
- 运行时不调用模型；交互在运行时求值。
- 新增学科尽量只加数据（符号/模板/规则/prompt），不加渲染代码。

---

## 2. 旧代码 IR 的取舍

| 旧 IR | 结论 |
|---|---|
| `dsl/entity.ts`：`type + props + layout + style` | ✅ 保留思路 → `SceneDocument` / `ComponentRecipe` |
| `dsl/layout.ts`：place/slot/grid/relative/overlay/local/flow | ✅ 保留为**布局意图**，不写最终坐标 |
| `dsl/timeline.ts`：tween/show/hide/move/highlight/draw/annotate/morph/focus + sequence/parallel | ✅ 作为 `AnimationPlan` 词汇表，映射到 playable timeline |
| `dsl/document.ts`：interactions/variables/assets | ✅ 作为 `InteractionPlan`；运行时待补 |
| 一个 `AnimationDocument` 包所有层 | ❌ 拆掉；LLM 只产出其中一层 |
| style 里放 tone/variant/原始颜色 | ⚠️ 只保留 theme token |
| `layout` 里出现像素坐标 | ❌ 坐标只能出现在 `LayoutResult` |

---

## 3. 分层 IR

```
Question
  │
  ▼
Semantic IR        ContentModel / DirectionPlan        （讲什么）
  │
  ▼
FigurePlan DSL     entities / relations / data / intents（画什么，LLM 输出）
  │  normalize + validate
  ▼
FigureGraph IR     nodes / edges / ports / groups / constraints（拓扑）
  │  deterministic layout
  ▼
LayoutResult IR    positions / transforms / routes       （几何，编译内部）
  │
  ▼
SceneDocument      components / props / beats            （场景装配）
  │  compile animation/interaction
  ▼
AnimationPlan / InteractionPlan                          （发生什么）
  │
  ▼
Kernel / Playable  shapes / timeline / camera             （渲染）
```

### 3.1 各层职责

| 层 | 谁产出 | 是否持久化 | 关键约束 |
|---|---|---|---|
| Semantic IR | knowledge/content-model/direction | 是 | 只讲内容与意图，不含视觉 |
| FigurePlan | LLM / 作者 | 是（可录制） | 不写坐标/CSS/SVG |
| FigureGraph | 编译器 normalize | 可缓存 | 只含拓扑/端口/约束提示 |
| LayoutResult | 编译器 layout | 否（可缓存） | 坐标只在这里 |
| SceneDocument | composition | 是 | 组件 + props + beat |
| AnimationPlan / InteractionPlan | direction/composition/编译 | 是（进 playable） | 声明式，运行时求值 |
| Kernel / Playable | compile | 是 | 渲染唯一输入 |

---

## 4. FigurePlan（LLM 面向的 DSL）

`FigurePlan` 描述「画什么」，不含坐标：

```ts
interface FigurePlan {
  schemaVersion: "figure-plan/1";
  domain: string;                 // "circuit" | "mechanics" | "law" | ...
  archetype: "schematic" | "composition" | "data" | "timeline";
  entities: FigureEntity[];
  relations: FigureRelation[];
  annotations?: FigureAnnotation[];
  data?: Record<string, unknown>;
  interactions?: FigureInteractionIntent[];
  layout?: FigureLayoutIntent;    // rail/rank/grid/region，不是坐标
}

interface FigureEntity {
  id: string;
  role?: string;                  // battery / wheel / step / node
  symbol?: string;                // 符号库 id
  label?: string;
  data?: Record<string, unknown>;
  style?: Record<string, string>; // theme token
}

interface FigureRelation {
  id: string;
  from: { entity: string; port?: string };
  to: { entity: string; port?: string };
  kind: "wire" | "link" | "flow" | "relation" | "constraint";
  direction?: "none" | "forward" | "both";
  label?: string;
  style?: Record<string, string>;
}
```

典型映射：

| 领域 | entities | relations |
|---|---|---|
| 电路 | 电池/电阻/电表/开关 | 导线（pin 连接） |
| 流程 | 步骤/判断 | 箭头 |
| 关系图 | 人/物/概念 | 关系 |
| 力学 | 物体/关节 | 连杆/力 |

**铁律：FigurePlan 里不出现 `x/y`。** 布局是 `LayoutResult` 的职责。

---

## 5. FigureGraph（编译器面向的 IR）

`FigurePlan` 归一化后得到 `FigureGraph`：

```ts
interface FigureGraph {
  schemaVersion: "figure-graph/1";
  domain: string;
  archetype: FigurePlan["archetype"];
  nodes: GraphNode[];             // id, kind, symbol, ports, data, style
  edges: GraphEdge[];             // from/to port, kind, style
  groups?: GraphGroup[];
  constraints?: GraphConstraint[]; // distance/coincident/align/order（示意级）
  annotations?: GraphAnnotation[];
  layoutHints?: GraphLayoutHints;  // rank/rail/grid/region
}
```

- 通用词汇：节点 + 边 + 端口 + 分组 + 提示，电路/流程/关系图共用。
- 领域差异放在 `domain`、`kind`、`data`、`constraints`、`layoutHints` 和符号库。
- `FigureGraph` 不含最终坐标；`layoutHints` 只是语义提示。
- 现有 `DiagramGraph` 是它的一个前身：把 `parts[].at` 降级为可选 `layoutHint.at` 即可演进。

---

## 6. 其余层的写法

### 6.1 LayoutResult（编译内部）

```ts
interface LayoutResult {
  nodes: Array<{ id: string; at: Vec2; rotate?: number; scale?: number }>;
  routes: Array<{ edgeId: string; d: string }>;
  canvas: { width: number; height: number };
}
```

- 只有这里允许坐标。
- 由 `layoutFigure(graph, policy)` 产出；纯函数、确定性。
- 对应现有 `layoutScene` + `routePath`，但输入是图，不是手工 spec。

### 6.2 SceneDocument（场景装配）

沿用现有合同，逐步正式化：

- `Node = { id, componentType, props, layoutIntent?, styleTokens? }`
- `Scene.layout` 用布局意图（参考旧 DSL：place/slot/grid/relative/overlay/local/flow）。
- `FigureGraph + LayoutResult → SceneDocument`（组件 + props）。

### 6.3 AnimationPlan / InteractionPlan

- 动画词汇表参考旧 DSL：`tween/show/hide/move/highlight/draw/annotate/morph/focus/wait` + `sequence/parallel`。
- 现有 `playable.timeline` 的 `show/hide/highlight/move/tween/morph/camera` 是其子集，按需扩展。
- 交互参考旧 DSL：`click/drop/when/drag` + `select/reveal/hide/pulse/seek/set/add` + variables。
- 运行时只求值，不调用 LLM。

### 6.4 Kernel / Playable

维持现状：`shape-kernel`（group/transform/path/text/image/clip）+ `timeline` + `camera` + `viewport`。renderer 只认内核。

---

## 7. 确定性 / 版本 / 校验

- 每层都带 `schemaVersion`；编译记录 `implementationVersion`、`symbolLibraryVersion`、`layoutVersion`。
- 缓存键 = 上游 contentHash + FigurePlan hash + 上述版本。
- LLM 输出**录制**；重放时完全确定。
- 校验分层：
  1. schema（zod）
  2. 引用完整性（entity/relation/port）
  3. 领域不变量（电路/力学/会计…）
  4. 布局/动画（越界、冲突、目标存在）
  5. 回归（golden + 视觉基线）
- LLM 失败：有界 repair → 模板兜底；不阻塞整条链路。

---

## 8. 迁移路线

1. **正式化 SceneDocument**：`layoutIntent` / `timeline` / `interaction` 从 `passthrough` 收敛为 schema（参考旧 DSL）。
2. **FigurePlan / FigureGraph**：合同 + `normalize` + `validate`（本阶段）。
3. **layoutFigure**：rails/rank/grid + 正交路由，先电路/流程/关系图。
4. **AnimationPlan / InteractionPlan**：旧 DSL 词汇 → playable/runtime。
5. **LLM 适配器**：题目 → FigurePlan，录制/校验/修复/兜底。
6. **按学科扩 DomainPack**：符号库 + 模板 + 规则 + golden；不加渲染代码。

---

## 11. 布局层的耦合风险与拆分

`layoutFigure` 很容易把「图 IR、符号库、渲染合同、编译管线」搅在一起。拆分规则：

### 11.1 依赖方向

```text
contracts（纯类型/Schema）
   ↑
core（纯策略/测量工具：layout policy、text metrics；只依赖 contracts）
   ↑
figures（FigurePlan/Graph + 通用布局 + LayoutResult；不 import components/engine）
   ↑
components（符号库 + diagramRecipe + schematic 适配器；可 import figures）
   ↑
authoring（编排：figures + components + engine）
   ↑
engine（只吃 SceneDocument → playable；不 import figures/components）
```

### 11.2 硬规则

1. **engine 不 import figures/components**：图编译发生在 authoring 侧，engine 继续只读 `SceneDocument`。
2. **figures 不 import components/engine**：布局需要符号尺寸/引脚时，用注入的 `SymbolMetricsResolver`，不直接依赖符号库。
3. **components 可以 import figures**：它提供 `figureToDiagramSpec`（schematic 适配）和领域布局策略。
4. **layout 只产出 `LayoutResult`**（坐标/画布），不产出 `SceneDocument`；适配器负责转 `DiagramSpec`/props。
5. **v1 不重复布线**：layout 只算节点位置；connector 仍由 `diagramRecipe`/`routePath` 路由。需要预布线时再加可选 `routes`。
6. **领域布局策略注入**：`circuitRailLayout`/`flowRankLayout` 放在 domain pack/components，通过 `FigureLayoutStrategy` 传入；`figures` 只提供通用 `grid`/`rank`。
7. **文本测量只有一份**：`@aniany/core` 提供确定性 `measureText` + `DEFAULT_LABEL_FONT_SIZE`，engine 与 figures 共用；真实字体 metrics 后续由上层注入。
8. **连线路由避障留在 components**：`diagramRecipe` 调 `routePathAvoiding`，布局层仍只算节点/label 坐标，不重复布线。

### 11.3 接口

```ts
interface FigureSymbolMetrics { bounds: Rect; pins: Record<string, Vec2>; pivot?: Vec2 }
type SymbolMetricsResolver = (symbolId: string) => FigureSymbolMetrics | undefined;

interface FigureTextMetrics { width: number; height: number }
type TextMeasure = (text: string, options?: { fontSize?: number }) => FigureTextMetrics;

interface FigureLayoutContext {
  width?: number; height?: number; gap?: number; padding?: number;
  symbols?: SymbolMetricsResolver;
  measureText?: TextMeasure;       // 缺省 deterministic approximate
  labelFontSize?: number;          // 缺省 18
  labelGap?: number;               // 缺省 8
}

interface FigureLayoutResult {
  nodes: Array<{ id: string; at: Vec2; rotate?: number; scale?: number }>;
  labels?: Array<{ id: string; at: Vec2; width: number; height: number }>;
  canvas: { width: number; height: number };
  diagnostics: Diagnostic[];
}

interface FigureLayoutStrategy {
  id: string;
  layout(graph: FigureGraph, ctx: FigureLayoutContext): FigureLayoutResult;
}
```

这样：
- 符号库只在 components；
- 布局算法可插拔；
- engine 零改动；
- 多端只共享 contracts/figures 的类型，不共享 DOM。


---

## 12. 领域布局策略（domains/circuit 示例）

下一步不是把电路逻辑塞进 `figures`，而是新增领域层：

```text
contracts
   ↑
figures（通用 IR/布局接口）
   ↑
components（符号库 + schematic 适配器）
   ↑
domains/circuit（电路策略：rail 布局 + 规则 + composeProps）
   ↑
authoring/workflow（注入 DomainPack；engine 不变）
```

### 12.1 规则

1. `figures` 只留通用 `grid/rank` 和 `FigureLayoutStrategy` 接口；
2. 领域布局（电路 rail、流程 rank 变体）放 domain pack；
3. domain pack 可以 import `figures/components`，**不能 import engine/authoring**；
4. domain pack 通过 `DomainComposer.composeProps` 或显式调用，把 `FigurePlan` 编译成 `DiagramSpec`；
5. engine 继续只吃 `SceneDocument`，零改动。

### 12.2 circuit 策略

- `circuitRailLayout`：识别简单回路（所有节点度 2，含两节点双导线 2-环）→ 按回路顺序放到矩形轨道；
- 两节点电路 → 左右并排；
- 非简单回路（并联/多回路）→ 从电源/首节点 BFS 分层：串联向右、并联上下（`CIRCUIT_LAYOUT_BRANCH` warning）；只有不连通时才回退 `grid`；
- `compileCircuitFigure(plan)`：
  `normalizeFigurePlan → layoutFigure(strategy=circuitRailLayout) → figureToDiagramSpec`；
- `circuitComposeProps(plan)`：给 `DomainComposer.composeProps` 用的薄封装。

### 12.3 耦合检查

- `domains/circuit` 依赖：`contracts`、`figures`、`components`；
- 不依赖：`engine`、`authoring`、`renderer-web`、`runtime`；
- 因此加学科 = 加 domain pack，不改 engine/renderer。


---

## 13. LLM 接入（用库，不自研 provider 客户端）

目标：OpenCode Go / DeepSeek / GPT / GLM 等都能换，而不改图编译器。

### 13.1 依赖方向

```text
contracts
   ↑
models（Vercel AI SDK 适配 + ChatModel 接口；provider SDK 只在这里）
   ↑
figures（IR/布局，不认识 LLM）
   ↑
figure-plan（prompt + schema 校验 + 有界 repair；只接收 ChatModel）
   ↑
domain packs（examples / portResolver / 领域规则）
   ↑
workflow/authoring（注入具体模型）
```

### 13.2 规则

1. 除 `models` 外，任何包不得 import `ai` / `@ai-sdk/*` / provider SDK；
2. `figure-plan` 只依赖 `ChatModel` 接口，不认识 AI SDK / OpenAI / Anthropic；
3. 领域包只提供 examples、portResolver、规则，不提供 provider；
4. provider 通过 `AiSdkChatModel` / `createOpenAICompatibleChatModel` 注入：
   - OpenAI 兼容端点（DeepSeek / GLM / OpenCode Go / 自建网关）用同一个工厂；
   - GPT 用 OpenAI provider 或同一兼容工厂；
   - Anthropic/Gemini 用对应 AI SDK provider 构造 model 后传给 `AiSdkChatModel`；
5. 结构化输出仍走项目 `Schema.parse`，不把 zod 绑进 contracts；
6. 录制/回放用 `RecordingChatModel`/`ReplayChatModel`，保证同输入同结果。

### 13.3 有界 repair

`planFigure` 最多首轮 + N 次 repair：
- schema/JSON 失败 → 把错误反馈给模型重试；
- `normalizeFigurePlan` 引用/端口错误 → 把 diagnostics 反馈重试；
- 仍失败 → 返回 diagnostics（不阻塞上游可做兜底）；
- transient 错误向上抛，由 pipeline 的 retry 策略处理。


---

## 14. Provider 配置：OpenCode Go（DeepSeek V4.1 Flash）

### 14.1 依赖边界

```text
models（AI SDK / ChatModel；`opencode-go` 子路径只读本地 auth/config，不依赖 engine/authoring）
   ↑
scripts/figure-plan.ts（CLI：planFigure + domains/circuit + 可选 compile）
```

- `models` 的 `opencode-go` 子路径是唯一读本地 auth 的地方；
- `figure-plan`/`domains/circuit` 不知道 provider；
- 不再自研 HTTP 客户端，统一走 `models` 的 AI SDK 适配。

### 14.2 本地配置

默认读取：

- `~/.local/share/opencode/auth.json`
- `~/.config/opencode/auth.json`
- `$XDG_DATA_HOME/opencode/auth.json`

结构：

```json
{ "opencode-go": { "type": "api", "key": "..." } }
```

默认值：

- baseURL：`https://opencode.ai/zen/go/v1`
- model：`deepseek-v4.1-flash`
- header：`x-opencode-session`（OpenCode Go 路由/缓存要求）

环境变量覆盖：

- `OPENCODE_GO_API_KEY`
- `OPENCODE_GO_BASE_URL`
- `OPENCODE_GO_MODEL`
- `OPENCODE_SESSION_ID`

**安全**：key 只在内存中使用；不写日志、不写产物；错误信息只描述缺失项。

### 14.3 CLI

```bash
pnpm figure:plan "画一个电池、电阻、灯泡串联的电路"
pnpm figure:plan --out tests/visual/__output__/llm-circuit.json "..."
```

链路：

```text
OpenCode Go(DeepSeek V4.1 Flash)
  → planFigure（schema/repair）
  → FigurePlan
  → domains/circuit rail
  → DiagramSpec
  → （可选）compile
```

实测：live 调用成功，产出 3 symbols / 3 connectors、0 diagnostics。


---

## 15. 把 FigurePlan 接进 workflow

### 15.1 阶段

新增 `figure-plan` 阶段（authoring，model）：

```text
source + content-model
  → figure-plan（planFigure + 有界 repair）
  → FigurePlanBundle
  → composition（composeProps 消费）
```

- 未注入 `figureModel` → 输出空 bundle + warning（旧 workflow 零回归）；
- 注入模型才调用 LLM；
- provider/本地 auth 仍只在 `models/opencode-go`/CLI，阶段只认 `ChatModel`。

### 15.2 composition 接入

- composition 增加依赖 `figure-plan`；
- `DomainComposer.composeProps(beat, componentType, figurePlan?)`；
- `domains/circuit` 提供 `circuitDomainComposer`：`diagram + FigurePlan → DiagramSpec`；
- composition 只传 plan，不 import 任何领域包/provider。

### 15.3 边界

```text
contracts
  ↑
figure-plan (model) ──→ figures
  ↑
authoring（figure-plan 阶段 + composition）
  ↑
workflow（注入 figureModel/domainPack）
  ↑
CLI/scripts（models/opencode-go 创建模型）
```

- 阶段不 import `@aniany/models/ai-sdk` 以外的 provider 细节；
- `models/opencode-go` 不被 authoring/workflow import（由调用方注入模型）；
- engine/renderer 零改动。


---

## 16. 运行时模型装配（默认 OpenCode Go）

### 16.1 选择顺序

`scripts/lib/llm.ts`：

1. `ANIANY_API_KEY` 存在 → AI SDK OpenAI-compatible（`ANIANY_BASE_URL/MODEL`，可选 `ANIANY_FIGURE_MODEL`）；
2. 否则 → 读本地 OpenCode auth，默认 OpenCode Go `deepseek-v4.1-flash`；
3. 都不可用 → 报安全错误，提示 `--offline` 或 `/connect`。

provider 细节仍只在 `models` 的 `opencode-go` 子路径；workflow 阶段只认 `ChatModel`。

### 16.2 图规划领域过滤

- workflow 新增 `figureDomains`，透传给 figure-plan 阶段；
- 当前 `scripts/run` 设 `figureDomains: ["circuit"]`；
- 代数题会跳过图规划（`FIGURE_PLAN_DOMAIN_SKIPPED`），不额外调用 LLM；
- 旧 workflow（无 `figureModel`）仍输出空 bundle。

### 16.3 结构化输出

OpenCode Go 不支持 `responseFormat` JSON Schema，因此：

- 用 AI SDK `generateText` 调用（库，不自研客户端）；
- 若 schema 是 zod，自动把 `z.toJSONSchema` 注入 system prompt；
- 用项目 `parseStructured` 解析，容忍 Markdown JSON fence；
- 失败仍走 `MODEL_CONTRACT` + repair/重试。

### 16.4 实测

`pnpm generate "解方程 2x + 3 = 7"`：

- 模型：`opencode-go/deepseek-v4.1-flash`
- 7 个阶段全部 succeeded
- 产出 `ai-runs/<runId>/playable.json`
- figure-plan 因领域过滤跳过（不产生多余调用）


---

## 17. 电路 DomainPack 接入 workflow

### 17.1 拆分

```text
contracts
  ↑
figures / components（图 IR、符号、schematic 适配）
  ↑
domains/circuit（DomainPack：circuit 规则 + composeProps + rail 布局）
  ↑
workflow（注入 domainPack/figureModel）
  ↑
scripts/run-circuit.ts（OpenCode Go）
```

- `domains/circuit` 不 import engine/authoring/renderer；
- composition 仍只接收 `FigurePlanBundle` + `composeProps`；
- provider 仍只在 `models/opencode-go`/scripts。

### 17.2 关键规则

1. `DirectionPolicy.visualCapabilities`：领域可强制视觉能力（circuit 强制 `visual.diagram.circuit`，不被 knowledge 的 frame 覆盖）；policy = 数据，Director 零改动。
2. composition 每个 FigurePlan **默认只消费一次**；没有 beatId 的整题图不会在多个 beat 重复出图。
3. diagram 组件没有 plan 时**跳过该 beat 的视觉节点**（旁白保留），避免用无效 props 或用宽文本撑爆画布。
4. `circuitDomainPack`：direction 策略 + `circuitDomainComposer` + coverage；semantic 省略（narrative）。

### 17.3 实测

`pnpm circuit "画一个电池、电阻、灯泡串联的电路"`：

- 模型：`opencode-go/deepseek-v4.1-flash`
- knowledge → content-model → figure-plan → direction → composition → compile 全部 succeeded
- `compiledOk = true`
- playable 含 `scene-1:n-beat-step-cl1#b1` / `#w1` 等电路节点
- 多个文本步骤不再产生越界文本节点（无图 beat 直接跳过视觉）


---

## 18. AnimationPlan（动画层正式化，第一批）

### 18.1 拆分

- **contracts**：`AnimationPlan`（场景级声明式动作）+ `Scene.animation?`；
- **compile**：把 actions 编译成现有 `playable.timeline`，runtime/renderer 零改动；
- **authoring**：后续由 Composition/DomainComposer 产出 `Scene.animation`，不直接改 playable。

### 18.2 支持的动作

| 动作 | 编译为 |
|---|---|
| `show` / `hide`（可 fade） | `show` / `hide` |
| `highlight` | `highlight`（可选 partId） |
| `move` | `move`（from/to） |
| `tween` | `tween`（translate/rotate/scale/opacity/dashOffset） |

- 目标使用结构化引用 `{kind:"node"|"group", id}`（与 `Scene.animations` 一致）；
- 时间相对场景起点；compile 加 `sceneStart`；
- 显式动作晚于旁白时，场景/总时长按最大结束时间扩展；
- 与 `Scene.animations`（纯 tween 轨道）并存，additive。

### 18.3 暂未做

- `wait` / `annotate` / `focus` / `draw` / `morph` 动作；
- 动作冲突/覆盖策略（当前 additive，不覆盖自动 show/hide）；
- InteractionPlan 运行时（下一步）。
- 更复杂的时序分组（sequence/parallel）。


---

## 19. 播放器内 AI 生成

### 19.1 拆分

```text
apps/player-web（Vite 客户端）
  │ POST /api/generate { question }
  ▼
vite.config.ts dev middleware（Node）
  → scripts/lib/generate-playable.ts
     → createAuthoringWorkflow + runPipeline（in-memory）
     → playable JSON
  ▼
客户端 PlaybackEngine + WebRenderer（生成后自动播放）
```

- 客户端只拿 `playable`，不碰 provider/key；
- provider/config 仍在 `models/opencode-go` / `scripts/lib/llm.ts`；
- 生成逻辑不进入浏览器 bundle。

### 19.2 题型路由（LLM + Profile 注册表）

播放器不再让用户选“电路图/通用”。`generatePlayable` 调用 `classifyQuestionDomain`（`packages/authoring/src/router.ts`），在 `scripts/lib/profiles.ts` 注册的领域中选择：

| profile | 链路/配置 |
|---|---|
| `circuit` | circuitComponents/capabilities/compileSettings + circuitDomainPack + figure-plan（circuit） |
| `algebra` | 通用 text/equation 组件 + algebraDomainPack（含确定性求解器） |
| `general` | 通用 text/equation 组件 + `@aniany/domains/general`（无求解器，knowledge.conclusion → steps） |

- `authoring` 不写死领域；领域描述、关键词兜底、workflow 装配都在 profiles。
- 模型返回未知 id 或失败 → 关键词兜底 → `general`；路由结果带 `source: model/fallback`，进入 API 返回/日志，便于审计。
- `generatePlayable`、`scripts/run.ts`、`scripts/run-circuit.ts` 共用 `buildWorkflow(profile, models)`，不再各拼一套。

### 19.3 实测

在 5173 播放器里输入：

> 画一个电池和电阻串联的电路

- 约 18 秒完成
- 模型：`opencode-go/deepseek-v4.1-flash`
- 生成后自动加入案例下拉并直接播放
- 状态栏显示 LLM 路由结果（电路/通用）、模型/时长；章节/进度/倍速仍可用

### 19.4 边界

- 当前 API 只在 Vite **dev server**；`vite build/preview` 需要单独 Node API。
- 生成内容质量受 LLM 影响；label 已按确定性文本测量做避让/画布扩展；极端密集/长文本会触发 `FIGURE_LABEL_OVERLAP` error，作为质量门拒绝出图。布局/校验仍由确定性编译器负责。
- 未加图片输入/取消/流式进度；后续可参考旧 studio 的 stream/abort。


---

## 9. 非目标

- 不做自由文本 → 任意 SVG/HTML 的“万能绘图”。
- 不让 LLM 产出坐标、CSS、渲染代码。
- 不做 CAD 级约束求解；示意级 PBD/规则即可。
- 不要求所有学科共用一套语义；共享的是图元、图 IR、布局与渲染。
- 不把旧 `AnimationDocument` 原样搬回来。

---

## 10. 验收（本阶段）

- `FigurePlan` / `FigureGraph` zod 合同可解析、拒绝非法输入。
- `normalizeFigurePlan`：引用完整性、重复 id、自环、注释目标校验；确定性输出。
- 单元测试覆盖正例/反例。
- `typecheck` / `test` / `lint` 全绿。
