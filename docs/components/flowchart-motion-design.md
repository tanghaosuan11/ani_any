# 流程图 / 示意图动画的架构问题与改造方案

> 记录时间：2026-11-10
> 基线：`a1dca7a`
> 涉及：`packages/components/src/diagram.ts`、`relation.ts`、`scenario.ts`、`packages/engine/src/timeline*.ts`、`packages/authoring/src/composition-reference.ts`
> 范围：只讨论「图怎么动、怎么长得不一样」，不改生成链路的事实抽取和讲解编排。

## 0. 对象说明

代码里没有叫 `flowchart` 的组件。本文所说的「流程图」首先是知识卡片里的关系图：

- `packages/components/src/relation.ts`：把 `ContentModel` 的 entities / relations 转成 `DiagramSpec`
- `packages/components/src/diagram.ts`：把 `DiagramSpec` 展开成符号 + 连线 + 标注的内核树

如果你指的是 `scenario` 情景图（`packages/components/src/scenario.ts`），本文的诊断和方案同样适用，区别只在于组件内部的部件命名和图形词汇。

## 1. 为什么现在生硬

不是缺一个「动画开关」，而是链路里少了一层「图 → 动作」：

1. **整张图被当成一个节点。**
   `diagram.ts` 的 `expand` 一次性把符号和连线全部吐出来；`timeline.ts` 只给整张图发一次 `show`。所以它只能是「整体淡入 / 直接出现」，无法逐节点、逐边出现。

2. **内部元素基本不可寻址。**
   符号组有 id，但框、图标、箭头、箭头标签没有独立 id；`measure` 也没有返回每个部件的描边长度（`measure.ts` 只有节点级 `strokeLength`）。
   因此「先画节点、再画线、最后出箭头」没有抓手。

3. **没有 motion 生产方。**
   运行时其实支持把 tween 打到 `scene:node#part`，但 composition 目前只给了 `mode: "diagram"`（`composition-reference.ts`），没有生成 `partChanges` / `animations`。
   也就是说：地基有了，但没有人使用。

4. **样式写死在符号库里。**
   `relation.ts` 只有一种直角概念框、一种宽度档；`DiagramSpec` 的 connector 也只有 `stroke / width / dash`，没有节点语义、边语义、色调、形状。
   所以「样式少」不是审美问题，而是合同里没有可表达的维度。

5. **版式没有节奏。**
   整张图统一 rank、统一框宽、直线连接，天然像静态海报。动画只能整体出现时，这种「均匀感」会被进一步放大。

## 2. 核心判断

要加的不是「更多 CSS 动画」，而是一层**声明式的图动作计划**：

```text
事实（nodes / edges）
  → 图的语义样式（节点种类、边种类、preset）
  → 确定性 motion plan（按 rank / 拓扑顺序揭示）
  → 编译成 show / tween / highlight（仍可 seek、可回归）
```

关键边界不能变：

- LLM 只决定「画什么、强调什么、用哪个 preset」，**不写坐标、不写毫秒**。
- 时间由旁白分句驱动，不额外拉长讲解。
- 不用 CSS keyframes / 随机动画；所有动作都进 timeline。
- `expand` 保持纯函数，动画不在组件里「自己开始」。

## 3. 具体改法

### 3.1 合同：给图加「语义」而不是像素

在 `DiagramSpec` 上增加可选字段，保持向后兼容：

```ts
style?: {
  preset?: "card" | "sketch" | "minimal" | "flow";
  node?: { shape?: "rounded" | "pill" | "diamond" | "circle"; tone?: string };
  edge?: { kind?: "solid" | "dashed" | "flow"; arrow?: "end" | "both"; tone?: string };
};
motion?: {
  reveal?: "rank" | "order";
  enter?: "fade" | "pop" | "draw" | "slide";
  stagger?: number;          // 只给相对节奏，编译会 clamp
  edge?: "draw" | "fade";
  flow?: boolean;            // 有方向的边持续流动
};
```

如果要做真正的流程图，还需要节点 / 边的语义：

```ts
node.kind?: "start" | "end" | "process" | "decision" | "io";
edge.kind?: "sequence" | "branch" | "yes" | "no" | "loop";
```

否则永远只是「关系图换皮」，做不出流程图该有的判断分支和主干顺序。

### 3.2 组件：把内部部件暴露出来

- `SymbolDef.draw` 返回带稳定 id 的部件：`box`、`icon`、`label`。
- `diagramRecipe.expand` 给每个部件加前缀，例如：
  - `n1#s-a-box`
  - `n1#s-a-label`
  - `n1#c-e1-line`
  - `n1#c-e1-arrow`
- `measure` 除了 `width / height`，返回：
  - `parts`：部件包围盒（已有机制）
  - `partStrokes`：每个 path 部件的描边长度
- 连线 path 统一带 `dash: [L, L]`（和 `annotation.ts` 同一套做法）。
  静止时看起来仍是实线，编译时用 `dashOffset: L → 0` 做「画出来」。

这样不需要推翻「图是单节点」的架构，动画可以直接打到内部部件。

### 3.3 编排：给 `partChanges` 加效果

现在 `Beat.partChanges` 只有 `show / hide`。建议扩展成：

```ts
{ part: "n1", action: "show", sentence: 0, effect: "pop" }
{ part: "n1#c-e1-line", action: "show", sentence: 1, effect: "draw" }
```

由 composition 根据图拓扑生成：

1. 容器先淡入；
2. 节点按 rank / 拓扑序错开出现（pop：scale 0.92→1 + 淡入）；
3. 边的两端都出现后再画线；
4. 线画完箭头淡入；
5. 标签最后出现；
6. 讲到某条边时加流动虚线或高亮脉冲。

这层逻辑是纯函数，放在 composition，不放进 `expand`，保持组件无副作用。

### 3.4 运行时 / 渲染：补两个小能力

- `dashOffset` 已经能作用到 path；需要给可绘制 path 设置 `pathLength=1` 或 `stroke-dasharray`，否则没有虚线时 `dashoffset` 无效。
- 增加 `repeat: "loop"` 的 tween（或专门的 `flow` 动作），让「电流 / 流程方向」持续流动，而不是一次性画完就停。
- `highlight` 目前只改颜色；想让「讲到」更明显，可以叠加一个短 scale / tween 脉冲，仍然走现有轨道。

### 3.5 样式：先给 3 个 preset，不要堆参数

推荐：

- `card`：圆角卡片 + 柔和填充 + 细边框，适合知识点；
- `flow`：流程图形状（起始胶囊、处理圆角矩形、判断菱形）+ 正交连线 + 明确箭头；
- `sketch`：手绘感、略粗描边、轻微错位，适合讲解。

preset 映射到 theme token，不要在各组件里写死颜色。
再加「按节点文本自适应宽度」「入口节点强调色」「边标签小胶囊」，视觉层次就会明显不一样。

## 4. 落地顺序

### P0：让现有关系图先动起来（性价比最高）

- 暴露 diagram 内部部件和 `partStrokes`；
- composition 生成节点 / 边 / 标签的 `partChanges`；
- 边 draw-in、节点 pop、按 rank stagger；
- 加 `card` / `flow` 两个 preset。

主要改动：

- `packages/contracts/src/diagram.ts`
- `packages/contracts/src/composition.ts`
- `packages/engine/src/measure.ts`
- `packages/engine/src/layout.ts`
- `packages/engine/src/timeline-parts.ts`
- `packages/components/src/diagram.ts`
- `packages/components/src/relation.ts`
- `packages/authoring/src/composition-reference.ts`
- 对应 golden / regression / visual 基线

### P1：真正的流程图语法

- 节点 `kind`、边 `kind`、分支 / 合流；
- 纵向 / 横向布局、swimlane、判断节点；
- 按主干顺序揭示，分支在被讲到时才展开。

### P2：更强动作

- `move / replace / focus`（比如讲到某节点时轻轻上浮、其余变淡）；
- 持续流动、聚焦脉冲、跨幕常驻图；
- scenario 的移动 / 替换 / 数值变化。

## 5. 几个不要做的事

- **不要**在 `expand` 里塞动画状态，`expand` 必须保持纯函数。
- **不要**让 LLM 输出 `at`、时长、坐标；只输出语义顺序和 preset。
- **不要**用 CSS animation；会破坏 `seek` 和回归截图。
- **不要**为了动画把每一拍拉长；编排必须能压进旁白时间。
- **不要**所有边都一直流动；流动只给「当前在讲的方向」，否则画面会吵。

## 6. 验收标准

- 同一份 `playable` 在任意 `t` 上 `seek` 结果一致；
- 新增动画不改变旁白时长，只占用 beat 内部时间；
- 每个可动画部件都有稳定 id，validate 能报出非法引用；
- 至少一条 golden timeline 快照 + 一张视觉基线覆盖「节点 stagger + 边 draw + 箭头」；
- 历史 run 重新编译后，结构不变、时间轴只多出可选 tween 条目。

## 7. 一句话总结

现在的图是「一次成型的静态装配体」，要变成「按讲解顺序长出来的动态图」，缺的不是动画库，而是**把图的语义部件暴露给时间轴，并让 composition 生成确定性的 motion plan**。先做 P0，能在不改大架构的前提下把「生硬的一张贴图」变成「跟着旁白出现的图」。
