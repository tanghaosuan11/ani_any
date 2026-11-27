# 组件 / 示意图 / 动画系统 —— 设计（复核版）

> 状态：**Phase 0-4 已实现**（补帧/编组/示意图/物理/回归）。本文把最近几轮代码演进与「电路图 / 单车 / 受力图 / 补帧 / 物理」讨论收敛成一版可执行规格。
> 代码基线：`8af377b`（布局策略 C + compile 自动推导画布 + timeline 模板感知）。复核时 `pnpm typecheck` / `pnpm test`（156 passed）/ `pnpm lint` 均通过。
> 关联：`docs/v2-contracts-spec.md`（§2.6 依赖红线、§5.5 composition、§5.6 compile、§5.7 横向能力）、`docs/direction/design.md`、`docs/canvas-camera/design.md`。

## 实现进度（2026-11-05）

| 能力 | 状态 | 位置 |
|---|---|---|
| 补帧轨道（translate/rotate/scale/opacity/dashOffset/morph） | ✅ | `contracts/src/animation.ts`、`playable.ts` |
| 场景级补间 `Scene.animations`（at 相对场景起点） | ✅ | `contracts/src/composition.ts`、`engine/src/timeline.ts` |
| 场景级编组 `Scene.groups`（跨节点整体动画） | ✅ | `composition.ts`、`engine/src/expand.ts` |
| runtime 采样 `state.animated` | ✅ | `runtime/src/engine.ts` |
| renderer 基础矩阵 + delta 合成（不再压平旋转/缩放） | ✅ | `renderer-web/src/renderer.ts` |
| 绕 pivot rotate / scale、dashOffset、path morph | ✅ | 同上 |
| renderer `clip`（rect/ellipse/path → `clip-path: path()`） | ✅ | 同上 |
| renderer `stroke.dash` | ✅ | 同上 |
| 组件 `propsSchema` 真校验（text/equation + 校验调用） | ✅（text/equation 仍宽松 passthrough） | `contracts/src/component-recipe.ts`、`engine/src/validate.ts` |
| 编组/动画几何校验（目标存在、时间单调、值类型） | ✅ | `engine/src/validate.ts` |
| 组件级测量钩子 `recipe.measure` | ✅ | `contracts/src/component-recipe.ts`、`engine/src/compile.ts` |
| 组件级校验钩子 `recipe.validate` | ✅ | `contracts/src/component-recipe.ts`、`engine/src/validate.ts` |
| 示意图合同（`SymbolDef` / `SymbolLibrary` / `DiagramSpec`） | ✅ Phase 2 | `contracts/src/diagram.ts` |
| 电路符号库 + straight/orthogonal/arc 路由 + `diagram` recipe | ✅ Phase 2 | `packages/components/src/*` |
| 电路领域校验（结构 + 短路） | ✅ Phase 2 | `packages/components/src/circuit.ts` |
| 动画可指向组件内部部件（`n1#w1` → `s1:n1#w1`） | ✅ Phase 2 | `engine/src/validate.ts`、`timeline.ts` |
| 力学/受力符号库 + 力学组图 | ✅ Phase 3 | `packages/components/src/mechanics.ts` |
| 运动学（滚轮/斜面/抛体 → 轨道，`@aniany/figures` 的 `motion`） | ✅ Phase 3 | `packages/figures/src/motion.ts` |
| 单车符号库 + 参数化模板 | ✅ Phase 4 | `packages/components/src/bicycle.ts` |
| 示意图图模型 `DiagramGraph`（parts/constraints/anchors） | ✅ 后续 | `packages/contracts/src/diagram-graph.ts` |
| 示意级 PBD 约束求解（distance/coincident/anchor） | ✅ 后续 | `packages/constraints/src/index.ts` |
| 单车改为「图 + 约束求解」（前轮初值偏离 → 解回目标轴距） | ✅ 后续 | `packages/components/src/bicycle.ts` |
| 示意图 golden corpus | ✅ Phase 4 | `packages/golden/src/diagrams.ts` |
| 视觉基线（equation / circuit / mechanics / bicycle） | ✅ Phase 4 | `scripts/visual-check.ts`、`tests/visual/baselines/` |
| render-qa runner（Playwright 冒烟） | ✅ Phase 4 | `scripts/lib/render-qa-runner.ts`、`scripts/render-qa.ts` |
| 能力一致门（G4） | ✅ Phase 4 | `packages/engine/src/capabilities.ts` |

---

## 0. 一句话

**图是数据，不是组件；动画是变换轨道，不是逐帧绘制；物理是编译期能力，不是客户端运行时。**

组件只负责「合法 props → 合法内核」；领域正确性由 DomainPack 的确定性求解器/校验器签字；视觉正确性由 render-qa/golden 签字。三者不能混。

---

## 1. 代码复核（现状事实）

> 以下为 `8af377b` 的实测结论。「声明」与「实现」分开标注。

### 1.1 已实现

| 层 | 能力 | 位置 |
|---|---|---|
| 内核 | `Shape = rect / ellipse / path / text / image`；`KernelNode = leaf / group / transform`；`group.clip? / opacity?`；`Paint = fill / stroke / gradient / shadow`；`stroke.dash?` | `packages/contracts/src/shape-kernel.ts` |
| 组件 | `textRecipe`；`equationRecipe`（**已按 term 拆成 group + 每 term 一个 image leaf**，支持逐项出现/滑移） | `packages/contracts/src/component-recipe.ts` |
| 编译 | measure（文本；公式用 MathJax 真实 SVG 尺寸）→ layout（`center/flow/grid`，flow/grid 按宽度预算自动推导画布）→ expand → timeline → validate → package | `packages/engine/src/*` |
| 布局策略 | `LayoutPolicy`（数据）：公式→center；`procedural`→flow/wide；`comparative`→grid/wide；否则 center。经 `DomainComposer.layout` 注入 | `packages/contracts/src/domain-pack.ts`、`packages/authoring/src/layout-policy.ts` |
| 时间轴 | `show`（可 `fade`）、`hide`（可 `fade`）、`highlight`、`move`（可带 `from`）、`narration`；term 级 morph（同文本 term 从旧 bbox 滑入 + 交叉淡出） | `packages/contracts/src/playable.ts`、`packages/engine/src/timeline.ts` |
| 相机 | 正交 `{cx,cy,zoom}`，按幕整画布取景，幕间 `cut` 硬切；`viewport` + 可选 `camera` 进 playable | `packages/engine/src/camera.ts`、`packages/contracts/src/playable.ts` |
| 运行时 | `opacities`（渐显/渐隐）、`movingNodes`（`move` + `from`）、`animated`（tween/morph 采样）、相机采样 | `packages/runtime/src/engine.ts` |
| 渲染 | text/image/rect/ellipse/path；group 的 `opacity` / `clip`（rect/ellipse/path）；`stroke.dash`；基础矩阵 + translate/rotate(绕 pivot)/scale/opacity/dashOffset/pathD 合成；相机矩阵 | `packages/renderer-web/src/renderer.ts` |
| 补帧合同 | `tween`（translate/rotate/scale/opacity/dashOffset）、`morph`；`Scene.animations`（相对场景起点）；`Scene.groups`（跨节点整体动画） | `packages/contracts/src/animation.ts`、`playable.ts`、`composition.ts` |
| 横向 | `verification`（claim）、`coverage`（strict）、`render-qa`（runner 可选，未注入时 `not-run`）、golden（2 例） | `packages/horizontal/src/*`、`packages/golden/src/cases.ts` |

### 1.2 声明了但没实现（最危险：静默画错）

| 声明 | 现状 | 影响 |
|---|---|---|
| `paint = gradient / shadow` | renderer 只取 `fill`/`stroke`，gradient/shadow 被忽略 | 云、球体、立体感做不出来 |
| `ComponentRecipe.parts/references/anchors` | 仅 `equation.anchors` 返回左右边，无解析/路由/校验 | 跨节点连线无法落地（示意图的内部连线已由 assembly 局部坐标解决） |
| `AnchorRef.port` | 合同注释里说「将来加」，当前只有 `nodeId/side/offset` | 跨节点命名引脚无法表达 |
| `clip` 的 text/image | `clip-path: path()` 只支持 path/rect/ellipse | 用文字/图片做遮罩暂不支持 |

### 1.3 缺失

- 电路/力学/单车符号库、物理烘焙、golden、视觉基线、render-qa runner、能力一致门均已落地（Phase 2-4）。
- 仍未实现：renderer 的 `gradient` / `shadow`；`clip` 的 text/image；跨节点连线；子部件动画（如开关杠杆）。
- `propsSchema` 已接真校验，但 `text/equation` 仍是宽松 `passthrough()`；示意图组件使用严格 schema。
- `validateDocument` 已查 props / 编组 / 动画 / 组件领域校验，但仍不查跨节点连线路由（该能力未实现）。
- `measure` 对非文本默认仍为 `120×44`；示意图组件用 `recipe.measure` 给出画布尺寸。

**结论：补帧与「跨节点整体动画」的地基已落地；做示意图之前，Phase 2 的 symbol/connector/diagram + 领域校验仍是必需，否则是在沙子上盖楼。**

---

## 2. 问题定义

要同时支持：

1. **电路图**：器件（电池/电阻/电容/开关/灯泡/接地）+ 正交连线 + 节点；
2. **单车示意图**：轮/车架/坐垫/车把/脚踏 + 连杆 + 关节；
3. **滚轮 / 受力图**：轮、地面/斜面、力矢量、运动参数；
4. **补帧**：位置、旋转、缩放、透明度；必要时形状 morph；
5. **物理**：示意图上的运动要「大致正确」，且可回放、可回归。

共同点：**都是「局部坐标系里的一组符号实例 + 连接关系 + 少量可动画参数」**。因此不需要「一图一组件」，需要一套**装配体（assembly）+ 符号库 + 轨道动画 + 领域校验**。

---

## 3. 设计原则（决策）

1. **图 = 数据**：示意图是一个 `diagram` 组件的 `props`（数据），不是新代码。加一种图 = 加符号库数据 + 拓扑数据，不写新 recipe。
2. **单节点自包含**：整张示意图是**一个场景节点**，内部用局部坐标。连线在 `expand` 内部就能算，不依赖全局 layout 的跨节点锚点解析——这避开了 `anchor.ts` 里未实现的「解析/路由」。
3. **变换优先**：可动画的变化一律表达成 `translate / rotate / scale / opacity / dashOffset`；只有拓扑真的变了才用 `path morph`，且 morph 在**编译期烘焙**，运行时不做通用插值。
4. **物理编译期化**：物理只在构建机跑，输出**关键帧/采样/轨道**进 playable；客户端只插值。优先自写确定性运动学；需要碰撞用 Planck.js；需要跨端完全可复现用 Rapier deterministic。
5. **责任单一**：组件不判断物理/电路对错；领域正确性归 DomainPack；结构正确性归 contracts；视觉正确性归 render-qa。
6. **零回归**：`center` 仍是默认布局（公式 morph 依赖）；新能力全部走可选字段/新模板。

---

## 4. 目标架构

```
L2  DomainPack（领域知识与正确性）
      solve(semantics) → DiagramSpec（拓扑/参数） + Domain validator
                    │
L1  Composition（能力 → 组件 → props）
      capability(visual.diagram.circuit) → componentType=diagram, props=DiagramSpec
                    │
L0' Compile（几何/动画/物理烘焙，确定性）
      measure(diagram.bounds)
      expand(DiagramSpec → kernel groups)
      route(connectors)            ← 纯函数
      bakePhysics(params → tracks)
      validate(geometry/animation/capability)
                    │
      playable（kernel + timeline + camera + viewport）
                    │
L0  Runtime（按 t 采样：opacity/transform/dashOffset/camera）
                    │
    Renderer（只认内核；应用采样值；无领域知识）
```

依赖方向不变：`renderer/runtime` 只依赖 playable；`compile` 只读 document；`composition` 不产生坐标；`DomainPack` 只依赖 contracts。

---

## 5. 数据合同（已实现部分在标题下标注；其余为提案）

### 5.1 符号库（数据）——✅ 已实现（`contracts/src/diagram.ts` + `packages/components`）

```ts
// packages/contracts/src/diagram.ts
export interface SymbolDef {
  id: string;                         // "resistor" | "wheel" | "arrow"
  bounds: Rect;                       // 名义包围盒（局部坐标），供 measure
  /** 参数化几何：本地坐标 → 内核子树（含 paint）。纯函数、确定性。 */
  draw(params?: Record<string, unknown>): KernelNode[];
  /** 命名引脚：连线端点。 */
  pins: Record<string, Vec2>;
  /** 旋转中心（轮轴、开关支点）。 */
  pivot?: Vec2;
  /** 允许被哪些轨道驱动（编译期做能力/动画校验）。 */
  animatable?: Array<"translate" | "rotate" | "scale" | "opacity" | "dashOffset">;
}
```

符号库是**版本化数据**（`symbolLibraryVersion` 进 `capabilityVersion` / cache key）。加电阻 = 加一条 `SymbolDef`，不改组件。

### 5.2 示意图装配体（`diagram` 组件的 props）——✅ 已实现（`DiagramSpecSchema`）

```ts
export interface DiagramSpec {
  canvas: { width: number; height: number };   // 局部设计坐标（不是屏幕坐标）
  symbols: Array<{
    id: string;
    ref: string;                                // SymbolDef.id
    at: Vec2;
    rotate?: number;
    scale?: number;
    pivot?: Vec2;                               // 覆盖符号默认 pivot
    params?: Record<string, unknown>;           // 参数化几何（如 arrow.length）
  }>;
  connectors: Array<{
    id: string;
    from: { ref: string; pin: string };
    to: { ref: string; pin: string };
    route: "straight" | "orthogonal" | "arc";
    style?: { stroke: string; width?: number; dash?: number[] }; // theme token
    arrow?: "none" | "end" | "both";
  }>;
  labels?: Array<{
    id: string;
    at: Vec2;
    text: string;                               // 或 { latex }
    anchor?: { ref: string; pin: string };
  }>;
}
```

`expand` 的输出：

- 每个 symbol → `{ kind:"group", id: ctx.ref(symbol.id), children:[ transform(pivot) → path... ] }`；
- 每条 connector → `{ kind:"path", id: ctx.ref(connector.id) }`（正交/弧线在 expand 内算）；
- 整体 → 根 group（`ctx.ref("root")`），尺寸取 `canvas` 或内容 bbox。

> **为什么放单节点**：`ComponentRecipe.expand(props, ctx)` 拿不到兄弟节点的布局坐标；单节点自包含后，引脚坐标在局部坐标系内已知，路由可以用纯函数完成，不需要改 compile 的全局锚点解析。跨节点连线（比如两幕之间）明确留到 v2。

### 5.3 动画轨道（扩 `playable`）

```ts
type TweenEntry =
  | {
      kind: "transform";
      nodeId: string;
      property: "translate" | "rotate" | "scale" | "opacity";
      keyframes: Array<{ at: number; value: number | Vec2; easing?: "linear" | "easeInOut" }>;
    }
  | {
      kind: "dashOffset";
      nodeId: string;
      keyframes: Array<{ at: number; value: number; easing?: "linear" }>;
    }
  | {
      kind: "morph";                 // 仅拓扑变化；d 由编译期烘焙
      nodeId: string;
      keyframes: Array<{ at: number; d: string; easing?: "easeInOut" }>;
    };
```

保留现有 `show/hide/highlight/move/narration`（`move` 等价于 `translate` 的语法糖），新增 `TweenEntry`。`at` 全局毫秒，单一播放头，`seek(t)` 可复现。

### 5.4 锚点/端口（小幅扩展）

```ts
// 现有 AnchorRef + port（注释已预留，加字段不改结构）
export interface AnchorRef {
  nodeId: string;
  port?: string;      // "left" | "collector" | "p1" ...
  side?: Side;
  offset?: number;
}
```

示意图内部用命名 `pin`（见 `DiagramSpec.connectors`），跨节点连线才用 `AnchorRef`。

### 5.5 `ComponentRecipe` 增补

```ts
export interface ComponentRecipe extends ComponentManifest {
  propsSchema: AnySchema;                          // 必须是真 schema（禁止 passthrough）
  expand(props: unknown, ctx: RecipeContext): KernelNode;
  measure?(props: unknown): Size;                  // 或经 measurementCapability 注册
  validate?(props: unknown): Diagnostic[];         // 组件级不变量
  // parts/references/anchors 保持现状
}
```

`RecipeContext` 建议加 `measure(node: KernelNode): Size`，供 diagram 内部对 label 测宽；缺省用朴素测量。

---

## 6. 责任划分（谁产出、谁签字）

| 产物 | Owner | 说明 |
|---|---|---|
| 示意图拓扑 + 参数（谁连谁、力多大） | **DomainPack**（`SemanticProvider` / `DomainComposer`） | 领域知识，LLM 不可靠；复用 `SemanticSolution.payload` |
| 符号库 | 组件目录 owner | 版本化数据；加符号不改组件 |
| 组件选择、props 组装 | **Composition** | 只映射能力→组件；不写坐标 |
| 引脚解析、连线路由、测量、布局 | **Compile** | 纯函数；不读上游 |
| 动画轨道 | Composition/DomainComposer 产出声明式轨道；Compile 校验/烘焙 | 运行时只采样 |
| 物理运动学 | **`@aniany/figures` 的 `motion`（编译期能力）** | 输出轨道；客户端零依赖 |
| 渲染 | **Renderer** | 只认内核 |
| 视觉正确性 | **render-qa + golden + visual baseline** | 截图/像素回归 |

**LLM 的边界**：只能决定「讲什么、用哪条定律、强调什么」，**不能决定拓扑**（谁连谁、力朝哪）。拓扑必须来自确定性求解器或人工 golden，否则不可复现、不可回归。

---

## 7. 正确性：三层 + 五道闸门

### 7.1 三种「正确」

| 类型 | 判据 | Owner |
|---|---|---|
| 结构正确 | props/schema/kernel 合法 | contracts + recipe |
| 领域正确 | 电路网表合法、力自洽、关节闭合 | DomainPack |
| 视觉正确 | 截图与基线一致 | render-qa |

### 7.2 五道闸门（每道必须「会失败」）

**G1 合同门**
- 每个组件有真 `propsSchema`（zod）；Composition 产出前校验一次，Compile 展开前再校验一次。
- 失败：`CONTRACT_*` / `COMPOSITION_CONTRACT`。
- **当前缺口**：所有 recipe 的 `propsSchema` 是 `{ parse: x => x }`，必须优先补。

**G2 领域不变量门（DomainPack）**
- 电路：引脚连接数、无悬空线、回路闭合、无短路、元件参数存在。
- 受力：力矢量方向/量纲存在，合力可校验；原点有效。
- 单车：连杆端点引用存在的关节、尺寸为正、闭环。
- 输出 `Diagnostic[]`，error 阻断；失败：`SEMANTIC_*` / `DIAGRAM_*`。

**G3 几何/动画门（compile validate）**
- 引用的 symbol/pin/connector id 存在；connector 两端不同；route 参数合法；label 引用存在。
- bounds 有限（非 NaN）、在画布内或触发画布扩展。
- tween 目标节点存在；property 合法；keyframes 时间单调、值有限；同 node+property 轨道冲突 → `PROPERTY_CONFLICT`。
- 失败：`COMPILE_GEOMETRY` / `COMPILE_TIMELINE`。
- **当前缺口**：`validateDocument` 只查类型和 id 重复。

**G4 能力一致门（编译期）**
- 组件声明的 `rendererCapabilities` + 所需特性（rotate/scale/clip/dash/morph）必须被目标 renderer **真正实现**。
- 例如：声明 `clip` 但 renderer 不处理 → `COMPILE_CAPABILITY`，而不是静默画出错误结果。
- **当前缺口**：内核声明了 clip/dash/gradient，renderer 未实现。

**G5 回归门**
- 每种图一条 golden 结构化用例（netlist / free-body / 关节图）+ contentHash。
- 每个关键帧一张截图基线（`tests/visual`）；render-qa 注入真实 runner。
- 失败：CI 红灯。
- **当前缺口**：golden 只有 2 例、视觉基线 1 张、render-qa 未接线。

### 7.3 诊断规范

所有诊断带 `targetRef`，能定位到具体 `symbolId` / `pin` / `connectorId` / `nodeId`；strict 错误 = 阶段 `failed`，不产出半成品（对齐现有 `coverage` strict）。

---

## 8. 补帧模型

### 8.1 变换优先

| 需求 | 轨道 | 说明 |
|---|---|---|
| 车轮自转 | `rotate`（绕 pivot，linear 循环） | 需要 renderer 支持绕点旋转 |
| 开关开合 | `rotate`（绕引脚 pivot） | 同上 |
| 整车前进 | `translate` | 现有 `move` 可复用 |
| 力矢量大小 | unit arrow 的 `scale`（沿轴） | 不做「重新生成 path」 |
| 力方向 | `rotate` | |
| 电流流动 | `dashOffset` | 需要 renderer 支持 `stroke-dashoffset` |
| 渐显/渐隐 | `opacity` | 已有 fade |
| 水滴形变 | `morph`（编译期烘焙逐帧 d） | 仅拓扑变化；不做运行时通用插值 |

### 8.2 采样与应用

- `runtime.state()` 增加 `animated: Map<nodeId, { translate?, rotate?, scale?, opacity?, dashOffset? }>`；
- renderer 对每个节点合成变换：`translate(p) · rotate(θ) · scale(s) · translate(-p)`，与布局 transform 叠加而不是覆盖；
- **不要**继续往 `transformEls` 上打 `move` 专用补丁；改成「runtime 产出 t 时刻属性，renderer 无状态应用」，这样 seek/暂停/回放稳定。

### 8.3 形变（morph）边界

- 通用 path 插值要求命令结构/点数一致；直接线性插值贝塞尔会怪。
- 策略：**编译期烘焙**（设计时存同一控制点序列的关键姿势，或用 flubber 类库离线生成逐帧 `d`），运行时只切 `d`。
- 因此在合同里，`morph` 是「关键帧 d」，不是「参数化插值」。

---

## 9. 物理接入

### 9.1 定位

物理运动学是 **compile 期能力**（`@aniany/figures` 的 `motion`），不是 runtime/renderer 依赖。输出动画轨道，不输出画面。
当前实现：`simulateRolling` / `simulateIncline` / `simulateProjectile`（固定步长、纯函数）→ `bakeMotionTracks` / `bakeScaleTrack` → `SceneAnimation[]`。

### 9.2 选型矩阵

| 库 | 实现 | 多端 | 跨端确定性 | 适用 |
|---|---|---|---|---|
| 自写运动学 | 纯 TS | 全 JS 端 | 完全可控 | 滚轮/斜面/单摆/抛体（首选） |
| **Planck.js** | 纯 JS（Box2D 移植） | 全 JS 端（含 RN/小程序） | 同 runtime | 需要碰撞/关节 |
| **Rapier** (`@dimforge/rapier2d-deterministic`) | Rust→WASM | 浏览器/Node | **官方保证跨端** | 需要严格可复现/回放 |
| Jolt | C++→WASM | 浏览器/Node | 预编译包未开 | 仅 3D，不选 |
| Matter.js | 纯 JS | 全 JS 端 | 弱 | 快速示意，不精确 |

### 9.3 铁律

- **固定步长**（1/60），不跟 rAF 的 delta；
- 坐标系：物理库 y 向上、米/千克/秒；烘焙时转成画布 y 向下、像素；
- 禁 `Math.random`、多线程、未 pin 的版本；
- 注意超越函数（`Math.sin/cos`）本身不跨端确定（Rapier 文档明确）；
- 物理输出做 contentHash + golden 比对；升级物理库必须过回归。

---

## 10. 三类图落地拆解

### 10.1 电路图 ——✅ 已实现（Phase 2 垂直切片）

- 符号：`battery / resistor / capacitor / switch / lamp / ground / junction`，带命名 pin（`packages/components/src/symbols.ts`）。
- 数据：`DiagramSpec`；连线支持 `straight / orthogonal / arc`，可带箭头。
- 校验：结构（符号/引脚/id）+ 领域（电池两极被导线直接连通 = 短路）。
- 动画：符号 `rotate`、电流 `dashOffset`、元件 `highlight`。
- 正确性在**网表**，不在图形；`circuitDiagramRecipe().validate` 已接入 compile 的 `validate`。

### 10.2 单车示意图 ——✅ 已实现（图 + 约束求解）

- 符号：`bikeWheel`（圆 + 辐条，pivot=轴心）、`bikeJoint`、`saddle`、`handlebar`、`crank`（`packages/components/src/bicycle.ts`）。
- `bicycleGraph({ wheelRadius, wheelbase, groundY })` 给出 parts + 车架连杆距离约束 + 关节重合 + 锚点。
- `bicycleDiagram()` = `solveGraph()` + `graphToDiagramSpec()`；前轮初值故意偏离，求解器把它拉回目标轴距，车架闭环保持一致。
- 求解只解**平移**；旋转/缩放保持初值；拓扑仍由人写（谁连谁）。
- 校验：至少两个车轮、轮径为正（`BICYCLE_*`）。

### 10.3 滚轮 / 受力图 ——✅ 已实现（Phase 3）

- 符号：`wheel`、`ground`、`incline`、`forceArrow`（unit，`scale` 控大小、`rotate` 控方向）、`block`（`packages/components/src/mechanics.ts`）。
- `mechanicsDiagram()` 产出自由体图；`@aniany/figures` 的 `motion` 烘焙 `translate/rotate/scale` 轨道。
- 校验：力大小为负 → `MECHANICS_INVALID_FORCE`。
- 动画：轮 `translate + rotate`，力箭头 `rotate + scale`，斜面 `rotate`。

### 10.4 复用现有 `flow/grid + camera`

示意图本身是**单节点自包含**，所以：

- 一幕内多张示意图 → `flow/grid` + 自动大画布 + 相机按幕取景（已实现）；
- 单张示意图内部 → 局部坐标 + 节点自包含（新）；
- 两者不冲突：`center` 默认不动，公式 morph 零回归。

---

## 11. 与现有管线的边界 / 零回归

- **不新增内核图元**：`path/rect/ellipse/text/group/transform/clip` 已足够表达三类示意图。
- **不改 `center` 默认**：公式 term morph 依赖「原地演变」。
- **不改 playable 必填字段**：`camera`/新增轨道全部可选；旧 playable 仍可播（identity）。
- **不破坏依赖红线**：物理/符号库/路由都在 compile 侧；`renderer/runtime` 不 import 上游。
- **样式走 theme token**：背景 / 高亮 / 字号 / 字体由 theme 提供，renderer 不按组件硬编码；多端需实现同一套 token。
- **内容几何是数据**：符号 path / 坐标 / 线宽属于 content（手写素材），不是 renderer 针对单图调样式。
- **文字测量仍近似**：显示字体已统一为 `AniAny Stage`（Geist Mono + Noto Sans SC，`assets/fonts/`）；但引擎测量仍是近似，未接字体 metrics/精确排版。
- **图/约束层是示意级**：`DiagramGraph` + PBD 只解平移（distance/coincident/anchor）；旋转/角度约束、自动布局、避障布线、从语义自动生成拓扑都未做。
- **能力版本**：符号库、组件、字体、renderer 特性都进 cache key / `capabilityVersion`。

---

## 12. 路线图（每阶段可验收）

### Phase 0：补闸门（前置，必须先做）

1. 给组件加真 `propsSchema`（至少 `diagram`；`text/equation` 也补）。
2. 扩 `validateDocument`：几何/动画/引用检查。
3. 加能力一致检查（声明 ⊆ 实现）。
4. renderer 补 `clip` / `stroke-dasharray` /（可选）`gradient`；或明确从合同删除未实现项。
5. 补 `measure` 钩子（组件级 bounds）。
6. 验收：新增负例测试（错误引脚、悬空线、冲突轨道、未实现能力）全部报错。

### Phase 1：通用补帧

1. `transform`（translate/rotate/scale/opacity）+ `dashOffset` 轨道合同。
2. runtime 采样 `animated`；renderer 合成变换（绕 pivot）。
3. `move` 映射为 translate，保持兼容。
4. 验收：`seek(t)` 确定性哈希、旋转/缩放截图基线。

### Phase 2：示意图装配 ——✅ 基础完成（电路）

1. ✅ `SymbolDef` / `DiagramSpec` 合同 + 电路符号库。
2. ✅ `diagram` recipe：expand + straight/orthogonal/arc 路由 + measure。
3. ✅ 电路领域校验（结构 + 短路）。
4. ⏳ 验收补强：电路 golden + 截图基线 + 更多领域负例（Phase 4）。

### Phase 3：物理烘焙 ——✅ 基础完成

1. ✅ `@aniany/figures` 的 `motion` 运动学内核（滚轮/斜面/抛体）+ 固定步长。
2. ✅ 输出 tween 轨道；力学/受力符号库 + 组图 helper。
3. ⏳ 验收补强：force-dir/magnitude golden、截图基线（Phase 4）。

### Phase 4：单车 + 回归体系 ——✅ 完成

1. ✅ 参数化单车模板 + 车轮/曲柄/车架校验。
2. ✅ 电路/力学/单车各 1 条 golden + 1 张视觉基线（另有 equation-stack）。
3. ✅ render-qa Playwright runner（冒烟级非空白检查）；G4 能力一致门。
4. ✅ 验收：`pnpm typecheck` / `pnpm test` / `pnpm lint` / `pnpm visual` 全绿。

---

## 13. 未决问题

1. **符号库形态**：TS 模块导出 `SymbolDef[]` vs JSON 资产。建议 TS（可复用类型、可测试），但需版本化。
2. **单节点 vs 跨节点**：本文选单节点自包含；跨节点连线（多节点装配）留到 v2，需补全局锚点解析。
3. **morph 烘焙工具**：flubber / 手写控制点序列；需离线脚本 + golden。
4. **物理是否运行时**：若将来要拖动交互，需要 runtime 物理 + 逆相机命中；本文只做编译期烘焙。
5. **布局归属**：示意图内部由 DomainPack 给局部坐标；幕级 `flow/grid` 由 `LayoutPolicy` 决定。两者边界需在实现时固定。
6. **LLM 边界**：LLM 只出意图/定律；拓扑出 LLM 的话必须「约束生成 + 领域 validator + 有界 repair」，否则不做。
7. **renderer 能力清单**：clip/dash/gradient 是补齐还是先从合同删除——决定 G4 的验收方式。

---

## 14. 验收清单（Definition of Done）

- [ ] 每个组件有真 `propsSchema`，错误 props 被拦截。
- [ ] 领域 validator 存在且 strict；负例能报错。
- [ ] 几何/动画引用检查通过；冲突轨道报错。
- [ ] 能力一致检查：声明未实现 → 编译失败。
- [ ] 变换补帧可 `seek` 且确定；截图基线通过。
- [ ] 电路/单车/受力各 1 条 golden + 1 张视觉基线。
- [ ] 物理输出哈希稳定；物理库版本 pin。
- [ ] `center` 公式行为零回归；旧 playable 可播。
- [ ] `pnpm typecheck` / `pnpm test` / `pnpm lint` 全绿。
