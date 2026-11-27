# 布局 · 改动清单（CHANGES）

## 第八步（公式观感：按比例放大 + 推导板书）

- **按画布比例放大**：`TYPE_SCALE` / `MATH_EM` 以 `REFERENCE_CANVAS`（800×600）为基准；
  center、lecture（含标题带）按 `canvasScale(canvas)` 统一放大（1080p = 1.8），同一幕一个比例、
  只放大不缩小、保证放得进区域。基准及更小画布（示意图小画布交给相机）不变。
  lecture 单内容节点上限改为 `canvasScale × 1.8`。
- **derivation 模板**：内容逐行竖向堆叠，带 `alignX`（公式等号锚点，来自组件 measure）的行按等号对齐，
  其余居中；整块统一缩放（≤ 画布比例，放不下时缩小，下限 0.5）。`accumulate = true`、`dimHistory = true`。
  默认策略 `hasFormula → "derivation"`（取代 lecture）。
- **中立信号**：`LayoutResult` 新增 `pinned`（标题带节点整幕常驻）与 `dimHistory`（累积时旧内容变淡），
  timeline 只消费信号，不解析模板 / 布局意图。
- 注册表：`layoutStrategies = { center, lecture, derivation, flow, grid }`。

## 第九步（复查后的解耦修正）

- **标题带由策略声明**：`SceneLayoutRule.titleBand`，composition 只读该声明生成标题节点，不再维护模板名单。
- **默认策略收窄**：`hasFormula + computed → derivation`；其它 `hasFormula → lecture`（带标题带）；
  `procedural → flow / viewport`（竖向累积）；`comparative → grid / wide`。
- **flow 接入按比例放大**：按视口相对基准画布放大节点与间距，单个节点不超出视口。
- **相邻重复内容**：composition 对同一幕内组件与 props 完全相同的相邻节点只保留一个（与组件类型无关）。
- **字幕缩放**：compile 写 `playable.uiScale`，渲染器照用，不再自行按共享常量推算。

## 第十二步（复查后的去重与语义修正）

- **放大只看屏幕**：`layoutScene` 统一计算 `screenScale = canvasScale(viewport)` 放进 `LayoutContext`，所有模板只用它
  （此前 center/lecture/derivation 按画布、大画布 flow 按视口）。显式大画布不再让内容按画布放大。
- **溢出意图 `overflow`**：`paginate`（缺省，翻页）| `pan`（大画布 + 相机）。不再由宽度预算 / 是否显式画布推断；
  显式画布等于视口时照常分页。截图用例 equation-stack 显式声明 `pan`。
- **flow 只有一套排版**：大画布 = 区域高度无穷的分页排版，统一使用安全区（pan 幕上边距由 48px 变为安全区）。
- **单内容放大统一走 `contentFit=fill`**：lecture 不再隐式放大；默认策略「其它带公式 → lecture」声明 fill。
- **翻页不跨页飞行**：翻页那一行的公式项只淡入。
- **相机自行判断是否逐步取景**：compile 只传 accumulate；时间轴原地替换与翻页叠加时不重复隐藏。

## 第十一步（幻灯片式分页）

- `LayoutResult.pageStarts`：开启新一页的节点（中立信号），timeline 据此翻页。
- flow：未声明大画布时在安全区内按页排版（扣除字幕带），下一行放不下另起一页；声明 wide / 显式画布时保留大画布行为。
- derivation：比例只受宽度与单行高度约束，按累计行高分页，每页垂直居中，等号列跨页统一；不再因行数多缩小。
- 通用领域包默认 `flow / viewport`。

## 第十步（抽离相机职责）

- **画布不小于视口**：`layoutScene` 把声明的画布按视口取下限，尺寸适配全部由布局完成，相机不再为放大而缩放。
- **contentFit**：`natural | fill`，fill 时 center 单内容节点上限放宽到画布比例 × 1.8（受放得下约束）。
  电路领域策略与演示示意图声明 fill，取代原先「560×360 小画布 + 相机放大 3 倍」。

## 第四~七步（观感 + 可插拔策略）

### 4. 内容缩放（lecture）
- `PlacedNode.scale`；lecture 场景**恰有一个内容节点**时等比放大填满内容带（1..1.8），标题不缩放；多内容节点保持 1（不破坏 term morph）。
- `expand` 应用缩放矩阵 `matrix(scale,0,0,scale,x,y)`。

### 5. 标题视觉
- `textRecipe` 支持 `props.weight` / `props.colorToken`；renderer 按 `style.weight` 设 `fontWeight`。
- composition 标题：`"01 · 移项"`（步骤序号）、加粗、`accent.primary` 强调色。

### 6. 动效缓动 + 换幕交叉
- timeline：非首幕 scene group `show` 带 240ms 淡入、幕末 `hide` 带淡出 → 换幕交叉过渡。
- runtime：`show` 的 fade 用 `easeOutCubic`（先快后慢），替代线性淡入。
- layout：`GAP/PADDING` 改用 `SPACING` token（同值 token 化）。

### 7. 可插拔布局策略
- `LayoutStrategy { id, accumulate, layout(scene, sizes, ctx) → { nodes, canvas } }` + `LayoutContext`；
- 内置注册表 `layoutStrategies = { center, lecture, flow, grid }`；
- `LayoutOptions.strategy` 可注入自定义策略（换算法只替换实现）；`accumulate` 由策略给出（中立信号）。

### 8. 标题分隔线 + term 滑移缓动
- `expand`：`region:"title"` 节点展开为 `group[文本, 分隔线 path]`（accent.primary 2px），强化标题/内容分区。
- `move` 合同增加可选 `easing`；timeline 的 term morph move 标 `easeOut`；renderer 按缓动映射进度（不改 progress 语义）。

> 行为保持：center/lecture 画布/安全区、flow/grid 自动画布、accumulate 判定均与重构前一致。

## 第三步：字号阶梯 + 讲解模板（title / content / subtitle）+ 自动标题

| 文件 | 改动 | 说明 |
|---|---|---|
| `packages/core/src/design-tokens.ts` | 修改 | 新增 `TYPE_SCALE`（display/title/subtitle/body/label/caption）、`LINE_HEIGHT_RATIO` |
| `packages/core/src/layout-policy.ts` | 修改 | 公式场景 `hasFormula → "lecture"`（讲解模板）；procedural→flow、comparative→grid 不变 |
| `packages/contracts/src/domain-pack.ts` | 修改 | `SceneLayoutRule.template` 增加 `"lecture"` |
| `packages/contracts/src/composition.ts` | 修改 | `LayoutIntent.region?: "title" \| "content"`（语义分区，不写坐标） |
| `packages/contracts/src/component-recipe.ts` | 修改 | `textRecipe` 支持 `props.styleToken` / `props.fontSize` → 文本内核 style |
| `packages/engine/src/layout.ts` | 修改 | 新增 `lecture` 模板：标题节点进顶部标题带、内容居中于内容带、底部留字幕带；`accumulate` 仅 flow/grid |
| `packages/engine/src/compile.ts` | 修改 | 测量支持节点内联 `props.fontSize`（标题按真实字号量，居中/留白准确） |
| `packages/authoring/src/composition.ts` | 修改 | lecture 场景从首个 beat 的 `step.title` 自动生成标题节点（`region:"title"`，字号 `TYPE_SCALE.title`） |
| `packages/renderer-web/src/theme.ts` | 修改 | 字号 token 改为引用 `TYPE_SCALE`：字幕 `narration=24`、正文 `body=22`、`label=18`、新增 `text.title=32` |
| 测试 | 修改/新增 | lecture 分区布局、自动标题节点、layout-policy/集成期望更新 |

- 效果：公式讲解场景顶部有步骤标题（如「移项」32px），公式居中于内容带，字幕更大（14→24px）固定在底部安全区。
- `center` 模板行为不变；无标题的 lecture 等价安全区居中（零回归）。
- **视觉基线会变**：需重跑 `pnpm visual` 重新生成 `tests/visual/baselines/*`。

## 第二步：视觉呈现基础（tokens + 安全区 + 字幕）

> 决策：先做**场景级视觉呈现**（"丑"的主因），暂不做完整 flexbox 引擎；tokens 数据化，布局/渲染共用。

| 文件 | 改动 | 说明 |
|---|---|---|
| `packages/core/src/design-tokens.ts` | **新增** | `SPACING`（8pt 阶梯）、`SAFE_AREA_RATIO`、`safeAreaInsets(canvas)` |
| `packages/core/src/index.ts` | 修改 | 导出 design-tokens |
| `packages/engine/src/layout.ts` | 修改 | `LayoutOptions.safeArea?`；center 模板在**安全区**内居中（上移避开底部字幕带）；不传 safeArea 时等价旧行为（零回归） |
| `packages/engine/src/compile.ts` | 修改 | 布局时传 `safeArea: true` |
| `packages/renderer-web/src/renderer.ts` | 修改 | 字幕 `position:absolute` 固定底部安全区、居中、限宽、`pointer-events:none`（屏幕空间，不受相机影响） |
| 测试 | 修改/新增 | layout 安全区居中、renderer 字幕定位；`groups-animations` 期望随安全区更新（y 262→238） |

- 效果：字幕不再出现在左上角/与内容同区；公式/示意内容居中于安全区，底部留给字幕。
- 零回归（无 safeArea 的布局单测不变）；**视觉基线会变**，需重跑 `pnpm visual` 重新生成 `tests/visual/baselines/*`。

## 本次落地：相机去 `template` 化（SEAM 2 中立信号）

| 文件 | 改动 | 说明 |
|---|---|---|
| `packages/engine/src/camera.ts` | 修改 | `CameraScene.template?: "center"\|"flow"\|"grid"` → `spread?: boolean`；`spread = scene.spread === true` |
| `packages/engine/src/compile.ts` | 修改 | 移除 `readTemplate` 依赖；相机入参改为 `spread: layout.accumulate`（布局层的中立输出） |
| `packages/engine/test/camera.test.ts` | 修改 | `template: "flow"` → `spread: true` |

### 解耦效果
- **下游不再解析布局模板**：`readTemplate` 现在只在 `engine/layout.ts` 内部使用。
- timeline 早已解耦（`buildTimeline(..., displayByScene)`，`displayByScene ← layout.accumulate`）。
- camera 本轮解耦（`spread ← layout.accumulate`）。
- 换布局算法时，新引擎只要仍产出 `{ nodes, canvas, accumulate, diagnostics }`，timeline/camera 零改动。

## 现状

| 消费者 | 中立信号 | 状态 |
|---|---|---|
| timeline（累积 vs 替换） | `layout.accumulate` | ✅ 已解耦 |
| camera（静态 vs 按 beat） | `layout.accumulate → spread` | ✅ 本轮解耦 |
| `readTemplate` | 仅 `layout.ts` 内部 | ✅ 不外泄 |

## 验证

- `pnpm typecheck` / `pnpm test` / `pnpm lint` 全绿。
- 依赖红线不变：runtime/renderer 不 import engine/layout。

## 后续（见 README 路线图）

tokens → 声明式 box spec → flexbox-subset LayoutEngine（可插拔）→ 真实测量/断行 → conformance 不变量测试。
