# 画布 / 相机 · 改动清单（CHANGES）

## 2026-11-08（续二）· 默认不用相机：放不下就翻页（幻灯片式）

- **大画布模式未启用前，默认一屏一页。** flow（宽度预算不超过视口、无显式画布）与 derivation 在安全取景框内排版，
  放不下就翻页：布局输出 `pageStarts`，timeline 在新一页首个节点出现时把上一页内容淡出（300ms），画布始终等于视口。
- **相机只服务大画布。** compile 只在「累积显示且画布确实大于视口」时才交给相机逐步取景；一屏放得下的幕不产生相机轨道。
  演示数据 8 个案例全部无相机轨道。
- **默认策略**：步骤类、通用领域默认 `widthBudget: "viewport"`；大画布需策略显式声明 `overflow: "pan"`
  （宽度预算只表示横向排多宽，不再兼任大画布开关）。是否逐步取景由相机按「画布是否大于视口」自行判断。
- **已知未修（大画布模式启用时再处理）**：逐步取景每个 beat 只发一个关键帧，运行时在相邻关键帧之间整段插值，
  镜头会缓慢推拉；应改为「保持帧 + 约 0.6s 缓入缓出到位」。取景留白 0.9 与布局的放得下定义也需统一。

## 2026-11-08（续）· 抽离相机职责：相机只负责取景，不承担字号适配

**职责边界：**

| 模块 | 负责 | 不负责 |
|---|---|---|
| layout | 所有尺寸适配：画布不小于视口；内容按 `canvasScale` 统一放大；`contentFit=fill` 时单个内容填满 | 取景 |
| camera | 取景：画布比视口大时平移；当前必须完整看到的内容比视口还大时缩小（兜底） | **永不放大**（`ZOOM_MAX = 1`，含整画布取景 `fitCanvas`） |
| 播放器宿主 | 把 1920×1080 舞台适配到浏览器窗口 | — |

**改动：**
- `layoutScene`：声明的画布（`limits` / `scene.layout.canvas`）按视口取下限。1080p 下「一屏放得下」的幕，画布就是视口。
- `fitCanvas`：画布比视口小只居中、不放大；比视口大才缩小。
- 新增 `contentFit: "natural" | "fill"`（策略 `SceneLayoutRule` 与 `scene.layout`）：只表达意图，倍数由布局决定
  （center 单内容上限 = 画布比例 × 1.8，与 lecture 一致，仍受放得下约束）。
- 去掉演示数据与 AI 电路编译里的 560×360 小画布；示意图改为声明 `fill`。8 个演示案例相机缩放全部为 1。

**与设计的关系：** §6.2 原本允许 `zoom` 推近到 2.5。现在自动取景一律不推近；
将来「推近锚点强调」（lesson-forms P6）属于显式镜头语言，作为单独的取景动作设计，不与尺寸适配混用。

## 2026-11-08 · 逐步取景回到设计意图，以及与设计的偏离

**已对齐设计：**
- 大画布逐步取景按 §6.4「shot hold」实现：当前 beat 的内容已在取景框内就沿用当前镜头，否则平移过去；
  缩放保持稳定，只有当前 beat 内容本身超出视口才缩小。此前实现以「累计可见内容」为焦点、只缩不放，
  内容越多越缩越小（一次法考运行从 1 缩到 0.48），违背了验收「x 单调递增、zoom 稳定」。

**与设计的偏离（有意为之，记录在此）：**
- **步骤类默认不再用宽画布。** §8 把 `flow` 定位为「横向大画布 + 相机平移」。core 默认策略中步骤类
  （procedural）的宽度预算改为视口宽：卡片竖向累积、相机只纵向滚动。原因：宽度为 2 倍视口时每行两张卡，
  相机跟随会左右折返。宽画布能力仍保留，策略显式写 `widthBudget: "wide"` 即可使用；比较类（grid）仍为 wide。
  另外，这次触发问题的法考选择题被知识抽取判成了 procedural，属于分类问题，应走「做题」讲解形式
  （见 `docs/lesson-forms/design.md`），不应仅靠布局策略修补。
- **相机不放大（早已存在的偏离）。** §6.2 写的是 `zoom = clamp(…, 1, ZOOM_MAX=2.5)`（允许推近），
  实现中逐步取景 `ZOOM_MAX = 1`，只缩不放（整画布取景的放大分支已在同日「抽离相机职责」中去掉）。推近锚点放在 lesson-forms 的 P6。
- **内容放大改由布局负责。** 1080p 下内容按「画布相对基准画布 800×600」的比例由布局放大（`canvasScale`），
  字幕按 playable 的 `uiScale` 放大；相机只负责取景，不承担字号适配。

> 本轮范围：**「先铺路」零回归**。只把相机轨道/合同/渲染通路铺好并留好扩展点；**不动布局默认行为、不启用 per-beat 自动运镜**。
> 依据：`design.md` §0.1 / §11。

## 已实现（本轮）

| 文件 | 改动 | 说明 |
|---|---|---|
| `packages/contracts/src/playable.ts` | 修改 | 新增 `ViewportSchema` / `CameraKeyframeSchema`；`PlayableDocument` 增加**可选** `viewport` + `camera`（缺省 = identity，兼容旧 playable） |
| `packages/contracts/src/compile.ts` | 修改 | `CompileSettings` 增加可选 `viewport`（缺省 = 画布，零回归） |
| `packages/engine/src/camera.ts` | **新增** | `computeCamera({canvas, viewport})`：画布==视口 → `undefined`（identity）；否则整画布静态居中取景 |
| `packages/engine/src/compile.ts` | 修改 | 计算 `viewport`（缺省=画布）与 `camera`，写入 playable |
| `packages/engine/src/index.ts` | 修改 | 导出 `camera` |
| `packages/runtime/src/engine.ts` | 修改 | `PlaybackState.camera?`；`sampleCamera()` 按 t 采样（cx/cy 线性、zoom 对数空间、`cut` 硬切）；新增 `viewport` getter |
| `packages/renderer-web/src/renderer.ts` | 修改 | 场景包进 `.aniany-scene`（`position:absolute; transform-origin:0 0`）；相机矩阵作用其上；**字幕仍是兄弟节点，不受相机影响**；无相机时 `transform=""` |
| `packages/engine/test/camera.test.ts` | 新增 | computeCamera：==视口→undefined、大画布→缩小取景、小画布→放大 |
| `packages/runtime/test/camera.test.ts` | 新增 | 相机插值：cx 线性、zoom 对数、无 camera→undefined、cut 不插值 |
| `packages/renderer-web/test/renderer.test.ts` | 修改 | 场景包在 `.aniany-scene`、字幕在外；有相机时 wrapper 得到 `matrix(...)` |

## 第二轮：2D 布局模板（center/flow/grid）+ 按幕画布

| 文件 | 改动 | 说明 |
|---|---|---|
| `packages/engine/src/layout.ts` | 修改 | `readTemplate`：`flow`/`grid` 分派，`stack`/缺省/其它 → `center`（保持现状）；`readSceneCanvas`：`scene.layout.canvas` 按幕覆盖全局；新增 `placeFlow`（横向排列、超宽换行）、`placeGrid`（`ceil(sqrt(n))` 列）；越界检测改用按幕画布 |
| `packages/engine/test/layout.test.ts` | 修改 | +4：`stack≡center`、flow 的 x 递增、grid 2×2、per-scene canvas 覆盖全局 |

- 零回归：`composition` 仍写 `template: "stack"` → 视作 `center`，端到端行为不变；无 scene 设 `canvas` 时仍用全局 800×600。

## 第三轮：按幕取景 + 场景边界硬切

| 文件 | 改动 | 说明 |
|---|---|---|
| `packages/engine/src/timeline.ts` | 修改 | `FlatTimeline` 增加 `sceneSpans[{sceneId,start,end}]`，供相机按幕取景 |
| `packages/engine/src/camera.ts` | 重写 | `computeCamera({scenes:[{canvas,start,end}], viewport})`：按幕 `fitCanvas` 取景，场景边界 `cut:true`；全部 identity → `undefined`（零回归）。导出 `fitCanvas` |
| `packages/engine/src/compile.ts` | 修改 | 用 `readSceneCanvas` + `timeline.sceneSpans` 组装 per-scene 相机输入 |
| `packages/engine/test/camera.test.ts` | 重写 | 全 identity→undefined、大画布幕→fit+cut、fitCanvas 放大/缩小 |
| `packages/engine/test/compile.test.ts` | 修改 | +1：按幕 canvas>视口时 playable 带 camera 轨道 |

- 效果：只要某幕声明 `scene.layout.canvas`（>视口），该幕就自动整画布取景，幕间硬切。**无需上游改动即可端到端生效。**
- 零回归：无幕声明 canvas 时 → 全部 identity → `computeCamera` 返回 `undefined` → playable 无 camera 字段 → renderer 不变。

## 第四轮：布局策略（C）+ compile 自动推导画布 + timeline 模板感知

决策：**模板归 Composition，由 DomainPack 的声明式 `LayoutPolicy` 决定（C）；canvas 归 compile 按内容自动推导**（不再由 composition 声明尺寸）；Director 不加 layout 字段（靠"分幕"表达大白板）。

| 文件 | 改动 | 说明 |
|---|---|---|
| `packages/contracts/src/domain-pack.ts` | 修改 | 新增 `LayoutPolicy` / `SceneLayoutRule` / `LayoutRule`；`DomainComposer.layout?: LayoutPolicy` |
| `packages/authoring/src/layout-policy.ts` | **新增** | `defaultLayoutPolicy`（公式→center；procedural→flow/wide；comparative→grid/wide；否则 center）+ `resolveSceneLayout` |
| `packages/authoring/src/composition.ts` | 修改 | `CompositionCapabilities.layoutPolicy?`；按 `resolveSceneLayout` 写 `scene.layout.{template,widthBudget}`（不再写死 "stack"） |
| `packages/workflow/src/workflow.ts` | 修改 | 透传 `domainPack.composition.layout` 给 composition |
| `packages/domain-algebra/src/algebra.ts` | 修改 | `composition.layout` 声明 center（演示策略注入） |
| `packages/engine/src/layout.ts` | 修改 | `LayoutResult.canvas`；`LayoutOptions.viewport`；`readExplicitCanvas`/`readWidthBudget`；flow/grid 按宽度预算布局并**自动推导画布 = max(视口, 内容 bbox+padding)**；center 仍用视口/全局画布 |
| `packages/engine/src/timeline.ts` | 修改 | 模板感知：center 隐藏上一个（原地替换）；flow/grid **累积显示**（大画布铺开） |
| `packages/engine/src/compile.ts` | 修改 | 把 viewport 传给 layout；相机用 `layout.canvas` 按幕取景 |
| 测试 | 新增/改 | +11：layout-policy(5)、composition 策略(2)、layout 自动画布(2)、timeline 累积/替换(2) |

- 零回归：默认策略对 `computed`（代数/物理）仍是 center；`composition` 产出仍是 center（除 procedural/comparative）；旧文档 `template:"stack"` 仍中心。
- 现在：**只要内容 `kind` 是 procedural/comparative（或某 DomainPack 的 layout 策略这样规定），就自动 flow/grid + 大画布 + 相机按幕取景**，无需手写 canvas。

## 第五轮：按 beat 取景（flow/grid 大画布运镜）

| 文件 | 改动 | 说明 |
|---|---|---|
| `packages/engine/src/timeline.ts` | 修改 | `FlatTimeline` 增加 `beatSpans[{sceneId,beatId,start,end}]`，供相机按 beat 取景 |
| `packages/engine/src/camera.ts` | 修改 | `CameraScene` 增加 `template?` + `beats[{at,focus}]`；center 幕整画布静态；flow/grid 幕按 beat 以「累计焦点 bbox」取景：`zoom<=1`（不放大、保文字尺寸）、必要时缩小、中心 clamp 在画布内；场景边界 `cut` |
| `packages/engine/src/compile.ts` | 修改 | 组装 per-scene（template + 每 beat 的节点 bbox + 时间）相机输入 |
| `packages/engine/test/camera.test.ts` | 修改 | +1：flow 幕按 beat 累计焦点平移、不放大、clamp |

- 行为：`flow/grid` 幕相机随 beat 平移（游戏式 1:1，必要时缩小以容纳更多内容），像"在移动相机而非切场景"；`center` 幕（公式推导）保持原地静态 → 公式 morph 不受影响。
- 零回归：无 flow/grid 场景时相机仍为 identity/静态；所有原测试通过。

## 明确未做（后续）

- **显式 hold 分组 / 运镜时长控制**：目前相邻 beat 焦点相近时靠"位移小"自然近似静止；如需"停住再快速转场"的节奏，需加 transition 时间窗。
- **缩放上限可配置**：当前 `zoom<=1`（只缩小不放大）；若要局部特写，需放开 `ZOOM_MAX` 并配置。
- **Director 的分幕策略**：要"少切场景/一推导一块板"，需在 `DirectionPolicy` 层把连续 beat 归到一个 scene（不是新合同字段）。
- **canvas 默认改 1920×1080**：未改（避免居中位置变化回归）。
- **图/流程类专用布局**（树/力导向）：v2 走 DomainPack 布局策略 + compile 新模板。

## 兼容性 / 零回归核对

- `viewport`/`camera` 均为**可选**：旧 playable（含 `apps/player-web/src/demo-playable.ts`）解析与渲染不变。
- 缺省 `viewport = 画布` → `computeCamera` 返回 `undefined` → renderer `transform=""` → **无视觉变化**。
- 容器 `#stage` 是 `position:relative; 800×600`，新 wrapper 在原点铺满，绝对定位子节点仍相对原根 group 定位 → 布局不位移。

## 验证

- `pnpm typecheck` ✅
- `pnpm test` ✅（140 passed，含新增 8 条相机相关）
- `pnpm lint` ✅
- 建议：若在意像素基线，跑一次 `pnpm visual` 复核 `tests/visual/baselines/*`。
