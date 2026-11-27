# 设计系统速查（2026-11-15）

调视觉只需要看三个文件，验证只需要两条命令。

## 改什么 → 改哪里

| 想改 | 改这里 | 影响面 |
|---|---|---|
| 颜色（某一类） | `packages/runtime/src/theme.ts` 的 `CLASSROOM_BASE` | 所有用该 token 的节点 |
| 字号阶梯 | `packages/core/src/design-tokens.ts` 的 `TYPE_SCALE` | 所有文本；公式跟 `body` 走 |
| 行高 | `packages/core/src/design-tokens.ts` 的 `LINE_HEIGHT_RATIO` | 测量与渲染同时生效 |
| 间距 / 安全区 | `design-tokens.ts` 的 `SPACING`、`SAFE_AREA_RATIO` | 所有版式 |
| 行长、行数、描边、命中区 | `packages/core/src/design-rules.ts` | 见下表 |
| 文本角色（标题/正文/结论用哪档） | `design-tokens.ts` 的 `TEXT_ROLES` | 按角色生成的所有文本 |
| 新名字（`ui.*`）指向哪个值 | `design-tokens.ts` 的 `TOKEN_ALIASES` | 迁移期两套名字 |

改完跑：

```bash
pnpm design-check        # 数值：行长 / 行数 / 描边 / 命中区
pnpm visual              # 像素：与 14 张基线逐张对比
```

调阈值后的数字在 `design-check` 里，像素变化在 `visual` 的 `-diff.png` 里。两个都看完再提交。

## 规则与阈值

| 编号 | 规则 | 阈值 | 执行点 | 现状 |
|---|---|---|---|---|
| R1 | 行长 | `LINE_CHARS_MAX = 42` | `engine/layout.ts` 的 `wrapWidth` 封顶 | 已接；当前实测最长 41 |
| R7 | 示意图描边 | `STROKE_WIDTH_MIN = 1.5` | 组件符号库的线宽（轮廓 2 / 细节 1.5） | 已清零 |
| R8 | 交互命中区 | `HIT_AREA_MIN = 66` 视口 px | 组件尺寸（入口按钮 37 × 界面缩放 1.8） | 已清零 |
| R9 | 单块行数 | `TEXT_LINES_MAX = 6` | 无（只报告） | 0 处 |
| R2 | 正文字号下限 | `BODY_FONT_MIN = 28` | 单测守着 token 表 | 已满足 |
| R11 | 字幕字号 | `NARRATION_FIT_MIN = 0.3` | `runtime/paint.ts` 的 `narrationFontFit` | 已接；字幕保持单行，长句缩放 |
| R12 | 孤字 | 末行不为单字 | `core/line-break.ts` 的 `fixOrphan` | 已接；避头标点与西文不硬拉 |
| R5 | 内容重叠 | 容差 2px | compile 的 `COMPILE_OVERLAP`（警告） | 已接；按「同时可见」判，分镜替换与交叉淡入不算 |
| R6 | 同屏强调色 | — | 未实现 | 计数口径待定 |

`LINE_CHARS_MAX = 42` 是"不改现状"的值：1920 画布下安全区宽 1690 ÷ 1.44 ≈ 1173，除以正文 28 正好 42。往下调会立刻收窄所有正文栏，`visual` 会大面积变红——这是预期，不是回归。

## 现在的词表

**颜色**（`CLASSROOM_BASE`，旧名与新名同值）

```
背景  canvas.background / ui.paper.base        #f7f4ec
正文  text.primary      / ui.ink.900           #1f2430
次级  text.secondary    / ui.ink.500           #6b7080
描边  line.strong       / ui.line.strong       #3a4050
辅助  line.primary      / ui.line.soft         #a39b88
卡片  fill.surface      / ui.paper.surface     #ffffff
浅底  fill.soft         / ui.paper.soft        #efe9dc
强调  accent.primary    / ui.accent.base       #2f6fde
浅强调 accent.primarySoft / ui.accent.tint     rgba(47,111,222,0.10)
高亮  accent.highlight  / ui.accent.highlight  #e2771d
判分  accent.warn|success|error / ui.status.*
浅底  accent.successSoft|errorSoft / ui.status.successTint|errorTint（判分色 16% 透明度）
```

**字号**（基准画布 800×600，大画布按 `canvasScale × CONTENT_RATIO` 放大）

```
display 48   title 32   subtitle 24   body 28   label 18   caption 15
公式 MATH_EM = round(body × 1.1) = 31
```

## 三条注意事项

1. **改名和调值分开提交。** 别名机制就是为了这个：先改值、看 `visual`，确认后才动名字。
2. **`TYPE_SCALE.body` 参与编译指纹**（`FONT_METRICS_PROFILE`），改字号会让所有缓存失效、回归快照的 hash 变化。这是预期，不是 bug；快照 diff 里应只出现 hash 与命中区变化，出现别的就要查。
3. **`design-check` 只报告不失败。** 作为调参仪表盘用；等阈值稳定了再加 `--strict` 进 CI。

## 组件基线：谁负责什么

| 谁 | 管什么 |
|---|---|
| 设计系统（本仓库维护者） | 发现机制、命名、对比阈值、`defineVisualCase` / `recipeCase` 工厂、模板基线、课件基线 |
| 组件作者 | 每个 recipe 一个 `tests/visual/cases/<type>.ts`：**只用数据**描述"这个组件长什么样" |

加一条组件基线（新 recipe 必须自带）：

```ts
// tests/visual/cases/plot-cartesian.ts
import { plotRecipe } from "@aniany/components";
import { recipeCase } from "../../../scripts/lib/visual-case";

export default recipeCase("plot-cartesian", plotRecipe(), { /* 代表性 props */ }, {
  layout: { contentFit: "fill" },   // 图示类加；文本类不要
  narration: "函数图像",
});
```

三条约定：

1. **文件名 = 基线名**，一个文件一条（多人同时加组件不会冲突，脚本会拒绝重名）。
2. **props 要代表性**：不是空对象，而是一个真实课件里会出现的状态（多行、极值、超长文本）。
3. 改完跑 `pnpm visual --update`，`tests/visual/baselines/<name>.png` 随 PR 一起提交。

版式模板（`layout-*`）和课件（`lesson-*`）不归组件作者：前者是模板，后者是整条管线。

## 覆盖率门禁

`pnpm visual` 末尾对照**所有已注册领域 profile**（`DOMAIN_PROFILES`）的组件检查基线覆盖：

```
组件基线覆盖：5 已覆盖 / 6 缺 / 2 不适用
  缺 visual.steps（要点/步骤列表）
  缺 visual.diagram.relation（关系图）
  缺 visual.board（题板）
  缺 visual.reference（参考内容）
  缺 visual.scenario（情景面板）
  缺 visual.flow（解题流程图）
  不适用 visual.annotation：依附在宿主文字框上，单独渲染没有可画的线
  不适用 visual.entry：界面层节点，不属于 scene 内容
```

- **需求侧** = 所有 profile 里组件的 `implements`，新增 profile / 组件自动纳入；
  不看能力目录的 `source`（那是「内容由哪层产出」，坐标图是 engine、流程图是 plan，但都有组件）；
- **覆盖侧** = 每条基线带的 recipe 的 `implements`（`capability` 字段只在没有 `implements` 时补用）；
- 用**能力**而不是组件 `type` 做身份：同一个 `type` 在不同领域是不同的 recipe；
- 默认只报告，`pnpm visual --strict` 才因缺基线失败（CI 门禁用）。

缺的能力清单就是组件作者的任务列表。

## 还没接的部分

- 画面占用没有做成规则：实测公式页合法地只占 8～40%，按面积报警必然误报；
  图示放不满的正确开关是 `scene.layout.contentFit = "fill"`（composition / 领域包声明，布局执行，上限 `MAX_CONTENT_SCALE`）。
- `R6`（强调色预算）需要颜色语义，口径未定。
- 强调手法还只有 `fill / box / underline`（`highlight` 契约），`marker / ring / tint-box` 只在规划里。
- 交互态（hover / pressed / correct / wrong）还没有共享样式，等交互运行时落地。
- 每个 recipe 的独立基线（`tests/visual/recipes/`）还没建，现在是课件级基线。
