# 组件 / 补帧 / 编组 —— 改动清单（CHANGES）

> 对应设计：[`design.md`](./design.md)。本次实现 **Phase 0（补闸门）+ Phase 1（补帧地基）** 与「跨节点整体动画」。
> 验证：`pnpm typecheck` ✅、`pnpm test`（175 passed）✅、`pnpm lint` ✅。

## 一句话

补齐了「基础矩阵不被动画覆盖」「通用补帧轨道」「场景级编组」「renderer 的 clip/dash」四条路径；示意图/物理仍未实现。

## 合同（contracts）

| 文件 | 改动 |
|---|---|
| `packages/contracts/src/animation.ts` | **新增**：`EasingSchema`、`TweenPropertySchema`（translate/rotate/scale/opacity/dashOffset）、`TweenKeyframeSchema`、`SceneAnimationSchema` |
| `packages/contracts/src/playable.ts` | 新增 `TweenEntry`（`kind:"tween"`）与 `MorphEntry`（`kind:"morph"`），并入 `TimelineEntrySchema` |
| `packages/contracts/src/composition.ts` | `SceneSchema` 新增可选 `groups`（场景级编组）与 `animations`（场景级补间轨道） |
| `packages/contracts/src/component-recipe.ts` | `ComponentRecipe` 新增 `measure?(props)`；`text/equation` 的 `propsSchema` 从 `passthrough` 换成真 zod schema（仍 `.passthrough()` 兼容扩展字段） |
| `packages/contracts/src/index.ts` | 导出 `animation.ts` |

### 语义约定

- `tween.translate` 是**偏移量**（叠加在布局位置之上），`rotate` 单位是**度**、绕 `pivot`（节点局部坐标，缺省原点），`scale` 是倍数。
- `SceneAnimation.keyframes.at` 相对**场景起点**；compile 时加上场景起始时间。
- 编组目标写作 `group:<groupId>`；compile 映射到内核 id `scene:<sceneId>:group:<groupId>`。
- `morph` 的 `d` 由编译期烘焙，运行时按时间取当前帧（不做形状插值）。

## 编译（engine）

| 文件 | 改动 |
|---|---|
| `packages/engine/src/timeline.ts` | `Scene.animations` → 全局 `tween` 条目；场景级编组在场景开始时 `show`（结构可见，成员仍各自 show） |
| `packages/engine/src/expand.ts` | `Scene.groups` 把成员节点包进 `transform(identity) → group(id=scene:<sceneId>:group:<id>)`，供整体动画 |
| `packages/engine/src/validate.ts` | 新增：`recipe.propsSchema` 校验；编组 id/成员/重复入组；动画目标存在、关键帧时间单调、值类型匹配、pivot 有限 |
| `packages/engine/src/compile.ts` | measure 优先使用 `recipe.measure`（组件自带尺寸），再退回文本/公式测量 |

## 运行时（runtime）

| 文件 | 改动 |
|---|---|
| `packages/runtime/src/engine.ts` | `PlaybackState` 新增 `animated: Map<nodeId, AnimatedNodeState>`；`tween` 按关键帧线性/`easeInOut` 采样；`morph` 按时间取烘焙帧；保留 `movingNodes` 兼容 |

`AnimatedNodeState`：`translate? / rotate? / scale? / opacity? / dashOffset? / pathD? / pivot?`。

## 渲染（renderer-web）

| 改动 | 说明 |
|---|---|
| 基础矩阵 + delta 合成 | 不再把 `transform` 重写成纯平移；`move`/tween 只叠加 delta，保留内核里的旋转/缩放 |
| 绕 pivot 的 rotate/scale | 合成为 `T(delta) · B · T(p) · R · S · T(-p)` |
| `dashOffset` | 写入目标下所有 `path` 的 `stroke-dashoffset` |
| `pathD`（morph） | 写入目标 path 的 `d` |
| `stroke.dash` | path 设置 `stroke-dasharray` |
| `group.clip` | rect/ellipse/path → `clip-path: path("…")`（text/image 暂不支持） |
| 浮点归一 | 90° 旋转产生的 `6.1e-17` 归零，保证输出可回归 |

## Phase 2：示意图装配（电路垂直切片）

| 文件 | 改动 |
|---|---|
| `packages/contracts/src/diagram.ts` | **新增**：`DiagramSpecSchema`、`SymbolInstance`、`ConnectorSpec`、`DiagramLabel`、`SymbolDef`、`SymbolLibrary` |
| `packages/contracts/src/component-recipe.ts` | 新增 `validate?(props): Diagnostic[]` |
| `packages/contracts/src/domain-pack.ts` | `DomainComposer.composeProps?(beat, componentType)`：领域把 beat 映射成组件 props（如 DiagramSpec） |
| `packages/authoring/src/composition.ts` | 选择组件后优先用 `composeProps` 生成 props，否则回退 `{text}` |
| `packages/workflow/src/workflow.ts` | 透传 `domainPack.composition.composeProps` |
| `packages/contracts/src/index.ts` | 导出 `diagram.ts` |
| `packages/components/` | **新增包**：`symbols.ts`（电池/电阻/电容/灯/开关/接地/节点）、`routing.ts`（straight/orthogonal/arc + 箭头）、`diagram.ts`（`diagramRecipe` + 结构校验）、`circuit.ts`（短路校验）、`circuitDiagramRecipe()` |
| `packages/engine/src/validate.ts` | 调用 `recipe.validate`；动画目标允许 `nodeId#part` |
| `packages/engine/src/timeline.ts` | `addImplicitPartShows`：组件内部符号/连线/标注随节点根自动 `show`（否则 renderer 里永远 opacity=0）；已有 show 的 term 不受影响 |
| `tests/diagram-integration.test.ts` | 电路端到端：compile → playable → runtime；内部连线 dashOffset；短路失败；内部部件可见性 |

### 用法

```ts
const components = {
  /* ... */
  components: [circuitDiagramRecipe()],
};

const scene = {
  id: "s1",
  layout: { template: "center" },
  nodes: [{ id: "n1", componentType: "diagram", props: circuitSpec }],
  beats: [{ id: "b1", narration: { text: "看这个电路" }, timeline: [] }],
  animations: [
    { nodeId: "n1#w1", property: "dashOffset", keyframes: [{ at: 0, value: 0 }, { at: 500, value: 20 }] },
  ],
};
```

走完整管线时，由 `DomainPack.composition.composeProps(beat, componentType)` 产出 `DiagramSpec`；
`composition` 选中 `diagram` 后调用它（返回 `undefined` 时回退通用 `{text}`）。
真正的电路拓扑仍应由确定性求解器/DomainPack 产出，而不是让 LLM 直接编。

## Phase 3：物理烘焙（运动学 → 轨道）

| 文件 | 改动 |
|---|---|
| `packages/physics/` | **新增包**：`simulateRolling` / `simulateIncline` / `simulateProjectile`（固定步长、纯函数、确定性）；`bakeMotionTracks`（translate 相对首帧 + rotate 绝对角度）；`bakeScaleTrack`（力大小/箭头） |
| `packages/components/src/mechanics.ts` | **新增**：力学符号库（wheel/ground/incline/forceArrow/block）、`mechanicsDiagram()` 组图、`validateMechanics`（力大小为负报错）、`mechanicsRecipe()` |
| `package.json` / `pnpm-lock.yaml` | 加入 `@aniany/physics` workspace |
| `tests/physics-integration.test.ts` | 滚轮 translate/rotate + 力 scale 由物理采样驱动；编译确定性；内部部件可见性 |

### 用法

```ts
const samples = simulateRolling({ radius: 18, velocity: 120, duration: 1000, dt: 100 });
const animations = [
  ...bakeMotionTracks({ nodeId: "n-b1#wheel", samples, pivot: { x: 0, y: 0 } }),
  bakeScaleTrack("n-b1#f1", 0, 1.5, 0, 1000),
];
// 把 animations 放进 scene.animations；compile 后由 runtime 采样。
```

## Phase 4：单车 + 回归体系

| 文件 | 改动 |
|---|---|
| `packages/components/src/bicycle.ts` | **新增**：`bikeWheel` / `bikeJoint` / `saddle` / `handlebar` / `crank` 符号；`bicycleDiagram({wheelRadius,wheelbase,groundY})` 参数化模板；`validateBicycle`；`bicycleRecipe()` |
| `packages/golden/src/diagrams.ts` | **新增**：`circuitGolden` / `mechanicsGolden` / `bicycleGolden` / `diagramGoldenCases` |
| `packages/engine/src/capabilities.ts` | **新增** G4：`RENDERER_FEATURES` + `checkComponentCapabilities`（声明了未实现能力 → `COMPILE_CAPABILITY`） |
| `packages/engine/src/compile.ts` | 接入能力一致门 |
| `scripts/visual-check.ts` | 支持多案例（equation-stack / circuit / mechanics / bicycle）与 `--update` |
| `scripts/visual-entry.ts` | 截图取时间轴 60%（避免淡入/换幕的 opacity=0） |
| `scripts/lib/render-qa-runner.ts` | **新增**：Playwright runner（渲染冒烟，非空白检查；浏览器不可用 → skipped） |
| `scripts/render-qa.ts` | **新增** CLI：`pnpm render-qa <playable.json> [w] [h]` |
| `tests/visual/baselines/*.png` | 新增 circuit / mechanics / bicycle 基线；equation-stack 因 60% 取帧重新生成 |

### 验收

- `pnpm typecheck` ✅
- `pnpm test`（**209 passed**）✅
- `pnpm lint` ✅
- `pnpm visual`（4 张基线全部通过）✅

## 主题 / 多端收口（渲染样式不针对单图）

| 文件 | 改动 |
|---|---|
| `packages/renderer-web/src/theme.ts` | 新增 `canvas.background` / `accent.highlightFill` / `narration.color`；`Theme` 增加 `fontSize(token)` / `fontFamily(token)`；字号 token `text.body/text.label/text.small/narration` |
| `packages/renderer-web/src/renderer.ts` | 背景、旁白、label 字号/字体、fallback stroke、highlight 全部走 theme；移除 `#4c9aff` / `rgba(...)` / `#8b8b9e` 硬编码 |
| `packages/components/src/diagram.ts` | 示意图 label 设置 `TextStyle { token: "text.label" }`，不再依赖宿主 `.aniany-text` 字号 |
| `scripts/demo.ts` / `scripts/visual-check.ts` / `scripts/lib/render-qa-runner.ts` | 移除宿主 CSS 的 stage 背景、`.aniany-text` 字号；样式由 theme/renderer 决定 |
| `packages/renderer-web/test/theme.test.ts` | 自定义 theme 验证背景/文字字号字体/高亮/旁白均来自 token |

**边界**：符号几何、坐标、线宽仍属于内容数据（正常，不破坏多端）；文字排版目前仍用系统字体（`fontFamily` 可注入），未接字体资产/精确测量。

## 统一字体（迁移旧项目 assets）

| 文件 | 改动 |
|---|---|
| `assets/fonts/` | **新增**：从 `aniany_bk/apps/player-web/src/fonts` 迁移 `AniAny Stage`（西文 Geist Mono 400/600/700 + 中文 Noto Sans SC 子集 + `stage-fonts.css` + OFL 许可） |
| `packages/renderer-web/src/theme.ts` | 新增 `STAGE_FONT_FAMILY = '"AniAny Stage", "PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif'`；默认 fontFamily 使用它 |
| `scripts/lib/stage-fonts.ts` | **新增**：把字体复制到输出目录 `fonts/`，把 CSS 里的 `url(./…)` 重写为 `url(./fonts/…)` |
| `scripts/demo.ts` / `scripts/visual-check.ts` / `scripts/lib/render-qa-runner.ts` | 宿主内联字体 CSS，并在截图前 `await document.fonts.ready` |
| `tests/fonts.test.ts` | 字体资产存在、theme 字体族、CSS URL 重写 |

**说明**：显示字体已统一；引擎的文字测量仍是近似（未接字体 metrics/精确排版）。字体资产较大（~17MB，390 个中文子集），按旧项目原样迁移。

## 图 / 约束层（示意级）

| 文件 | 改动 |
|---|---|
| `packages/contracts/src/diagram-graph.ts` | **新增**：`DiagramGraph`（parts / constraints / connectors）、`distance` / `coincident` / `anchor` 约束 |
| `packages/constraints/` | **新增包**：示意级 PBD 求解器（`solveGraph`），约束按 id 稳定排序、固定迭代、无随机；输出平移后的 parts + 诊断（未知引用 / 未收敛 / 过约束 / 欠约束） |
| `packages/components/src/graph.ts` | **新增**：`graphToDiagramSpec`（求解结果 → DiagramSpec；带 render 的约束转 connector） |
| `packages/components/src/bicycle.ts` | **重写**：`bicycleGraph()` 用 parts + 车架距离约束 + 关节重合 + 锚点；`bicycleDiagram()` = 求解 + 转 spec。前轮初值故意偏离，求解器拉回目标轴距 |
| `packages/components/test/bicycle.test.ts` | 新增：闭环长度收敛、确定性、graph→spec、`bicycleDiagram` 确定性 |
| `tests/visual/baselines/bicycle.png` | 重新生成（图求解后的姿态） |

**边界**：只解平移（不改旋转/缩放）；拓扑仍由人写；没有自动布局/避障/从语义生成拓扑。

## 图布局 / 可读性（2026-11-05）

| 文件 | 改动 |
|---|---|
| `packages/components/src/diagram.ts` | **修复**：箭头从导线 path 中拆成独立 leaf；导线只描边，不再因 SVG 隐式闭合被填充成大三角形；连接器接入避障路由 |
| `packages/components/src/routing.ts` | 新增 `routePathAvoiding`：正交连线穿过符号时从上方/下方（或左/右）绕行，箭头沿最后一段；`routePath` 保持纯直线/折线行为 |
| `packages/golden/src/diagrams.ts` | 电路 golden 改为真实回路（返回线走避障），视觉基线随之更新 |
| `packages/engine/src/compile.ts` | **修复**：未显式给 `limits` 时画布跟随 `viewport`，避免 1080p 播放器里的长文本按默认 800×600 判越界 |
| `packages/authoring/src/content-model.ts` | **修复**：有 DomainPack 求解器且问题可解时，强制使用求解器（不再被 LLM 的 `contentKind=procedural` 挡住），产出公式步骤 |
| `packages/domain-algebra/src/algebra.ts` | 求解步骤增加「观察原方程」首步，先展示题目再移项/化简/求解 |
| `packages/contracts/src/knowledge.ts` + `packages/authoring/src/knowledge.ts` | KnowledgePack 新增可选 `conclusion`（answer/explanation/confidence）；prompt 要求对可作答题目给出结论与逐步理由 |
| `packages/authoring/src/content-model.ts` | 无确定性求解器但有 `conclusion` 时，将理由与结论转成 steps，避免只播放题干/选项 |
| `packages/authoring/src/router.ts` + 播放器 | 移除用户模式选择；改为通用 `classifyQuestionDomain`（领域 id 由装配层注入），不写死电路关键词 |
| `scripts/lib/profiles.ts` | 新增 Profile 注册表：`circuit/algebra/general` 的 components/capabilities/compileSettings/domainPack/figure 配置；`buildWorkflow` 唯一装配入口 |
| `scripts/lib/general-components.ts` | 抽出通用 text/equation 组件与能力快照，profiles/run-offline 共用 |
| `scripts/run.ts` / `run-circuit.ts` / `run-offline.ts` | 改用 profile + buildWorkflow，删除重复的 workflow 装配 |
| `packages/contracts/src/text-metrics.ts` | 抽出共享 `measureText` / `DEFAULT_LABEL_FONT_SIZE`；engine 与 figures 不再各写一套近似算法，renderer theme 共用 label 字号 |
| `packages/contracts/src/content-model.ts` | ContentModel 新增可选 `answer`（答案/理由/置信度），不再让下游解析 steps 文本 |
| `packages/figures` + `domain-circuit` | 导出并复用 `figureNodeSize` / `centeredNodeAt`，删除 domain-circuit 内的重复几何工具 |
| `tests/dependency-boundaries.test.ts` | 从“抽查 package.json”升级为扫描 src 实际 import：未声明依赖、反向依赖直接失败 |
| `scripts/lib/profiles.ts` + API/UI | DomainProfile 增加 `label`/`validate`；播放器不再硬编码 circuit/algebra/general 文案，电路“必须有图”校验移回 profile |
| `packages/domain-general` | 新增独立通用 DomainPack 包（无求解器，flow 默认），profiles 不再内联领域包 |
| `scripts/lib/profiles*` | 拆分为 `profile-types/profile-shared/profile-circuit/profile-algebra/profile-general`，注册表只负责路由/装配 |
| `packages/authoring/src/router.ts` | 新增 `routeQuestionDomain`，显式返回 `{domain, source: model/fallback}`；`generate-playable`/CLI 返回或打印路由来源 |
| `tests/dependency-boundaries.test.ts` | 新增装配层/客户端边界：scripts 入口不得直接 import 领域包，player 客户端不得 import 创作/编译/模型 |
| `packages/core` + profiles/scripts | 字号/行高/测量 profile 单点：`DEFAULT_LABEL_FONT_SIZE` 派生自 `TYPE_SCALE.label`，`FONT_METRICS_PROFILE` 与 `TYPE_SCALE.body` 对齐，engine/figures/scripts 共用 |
| `packages/authoring` + `contracts` + `renderer-web` + `engine` | 标题样式改语义 token（`styleToken: text.title` + `divider`）；分隔线移出 `engine/expand`，由 textRecipe/renderer 负责，去掉 composition 的像素字号与 engine 视觉特判 |
| `packages/core` + contracts/runtime/renderer | 缓动单点：`EasingSchema` 支持 linear/easeOut/easeInOut，core `applyEasing/easeOutCubic` 供 runtime/renderer 共用 |
| `packages/core/src/matrix.ts` | 矩阵运算从 components 移到 core；components 只保留装配，renderer 复用 `Mat3/multiply/translate/rotateRadians/scale/matrixString` |
| `packages/components/src/symbol-helpers.ts` | `strokeNode/fillNode/circle` 从 symbols/mechanics/bicycle 三份收敛为一份 |
| `scripts/demo.ts` + `scripts/figure-plan.ts` | demo 复用 `diagramExamples`；figure-plan 复用 `CIRCUIT_EXAMPLE_PLAN/CIRCUIT_QUESTION/circuitPortResolver`，删除重复数据 |
| `packages/engine/src/layout.ts` | `LayoutTemplate` 从 contracts `SceneLayoutRule["template"]` 派生，新增模板不再改两处 |
| `scripts/visual-check.ts` + baselines | 视觉回归改用 `FONT_METRICS_PROFILE`（与生产测量一致）；确认安全区/字号/字幕变化符合预期后刷新 4 张基线，并重建 player 内置 demo playable |
| `packages/core` | 新增共享纯工具包：`defaultLayoutPolicy`、`measureText`、`DEFAULT_LABEL_FONT_SIZE` 从 contracts 移出，contracts 回归纯类型/Schema |
| `packages/domain-algebra/src/algebra.ts` | 非公式讲解改用 `flow` 累积布局（公式仍 `center`），修复“一句话切一次屏”：后续理由/结论追加到同一块画布，不再逐 beat 隐藏上一句 |
| `packages/figures/src/layout.ts` | 新增 `TextMeasure` / `approximateTextMeasurer`；`layoutFigure` 统一放置 label（优先注解 placement，其次上/下/右/左，避让节点与已放 label），必要时扩展画布；新增 `FIGURE_LABEL_OVERLAP` error（质量门） |
| `packages/components/src/figure-spec.ts` | 优先消费 `layout.labels`；旧布局结果无 labels 时保留固定偏移兜底 |
| `packages/domain-circuit/src/index.ts` | 支持两节点双导线 2-环；非简单回路改为 BFS 分支分层（串联向右、并联上下），仅不连通时回退 grid |
| `packages/components/test/diagram.test.ts` | 断言箭头独立 leaf、导线无 fill |
| `packages/figures/test/layout.test.ts` | label 测量/避让/画布扩展、可注入 TextMeasure |
| `packages/components/test/figure-spec.test.ts` | 有 layout label 时使用布局坐标 |
| `packages/domain-circuit/test/rail.test.ts` | 两节点 2-环、分支分层 |

**边界**：文本测量是确定性近似（CJK 全角/西文宽度），未接真实字体 metrics；label 只避让节点/label，不避让导线；极端密集/长文本会触发 `FIGURE_LABEL_OVERLAP` error，阻止出图。

## 测试

| 文件 | 覆盖 |
|---|---|
| `packages/runtime/test/animation.test.ts` | 五类 tween 插值、关键帧前后行为、easeInOut、morph 取帧 |
| `packages/renderer-web/test/animation.test.ts` | move 保留旋转矩阵、绕 pivot rotate、dash/dashOffset、clip |
| `packages/engine/test/groups-animations.test.ts` | 场景编组展开/show、`group:` 目标映射、场景动画时间偏移、props/动画/编组校验、`recipe.measure` 影响布局 |
| `packages/components/test/diagram.test.ts` | 路由/箭头、符号/连线/标注 id、引脚坐标、measure、结构/短路校验 |
| `packages/components/test/mechanics.test.ts` | 力学组图、力箭头基础矩阵、力大小校验 |
| `packages/components/test/bicycle.test.ts` | 双轮/车架/曲柄展开、车轮缺失校验、闭环长度收敛、求解确定性、graph→spec |
| `packages/constraints/test/solver.test.ts` | distance/coincident/anchor、四连杆闭环、确定性、未知 pin、过约束、旋转 pin |
| `packages/physics/test/kinematics.test.ts` | 滚动/斜面/抛体、固定步长、末帧、方向、烘焙轨道 |
| `tests/diagram-integration.test.ts` | 电路 compile → playable → runtime 全链路 |
| `tests/diagram-golden.test.ts` | 三类图 golden：可编译、确定性、内部部件 show；G4 能力门 |
| `tests/physics-integration.test.ts` | 物理采样 → 轨道 → playable → runtime 全链路 |

## 未做（下一步）

- renderer 的 `gradient` / `shadow` 仍未实现。
- `clip` 的 text/image、跨节点连线、子部件动画（开关杠杆）未做。
- `render-qa` 目前是冒烟级非空白检查；像素回归仍用 `pnpm visual`。
- 电路/力学/单车仍缺「从题目自动生成拓扑」的 DomainPack/求解器；当前拓扑来自手工 `DiagramGraph` / `DiagramSpec` / 模板。
- 图/约束层只解平移（distance/coincident/anchor）；旋转/角度约束、自动布局、避障布线未做。
