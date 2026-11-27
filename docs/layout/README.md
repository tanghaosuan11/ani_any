# 布局（Layout）架构与解耦约定

> 目标：布局是可替换的**确定性引擎**。换布局算法时，只动 `packages/engine` 的 layout 模块，
> direction / composition / runtime / renderer 一行不改。

## 一、两条 seam（真正要守的边界）

```
composition ──[SEAM 1: 声明式意图]──► compile ──[SEAM 2: rect + 中立信号]──► runtime/renderer
```

| Seam | 内容 | 谁写 / 谁读 | 换算法会变吗 |
|---|---|---|---|
| 1. 输入 | `SceneDocument.scene.layout`（template 策略 id / widthBudget / reveal / canvas 提示）+ `LayoutPolicy` | composition 写，compile 读 | 不变（只在 `template` 词典里加值 = 新能力） |
| 2. 输出 | `PlacedNode[]` + `canvas` + 中立信号 `accumulate` / `spread` → 进 playable | compile 写，timeline/camera/expand/renderer 读 | 不变（纯 rect + 布尔） |

## 二、可插拔的 LayoutEngine

`CompileSettings.layoutEngine: { id, version }` 选择引擎（并进缓存键）。引擎契约：

```ts
interface LayoutEngine {
  id: string;
  version: string;
  layout(scene: Scene, measurer: Measurer, opts: LayoutOptions): LayoutResult;
  // LayoutResult = { nodes: PlacedNode[]; canvas: Rect; accumulate: boolean; diagnostics: Diagnostic[] }
}
```

- 换实现（flex → Cassowary → ELK）：只换这个实现。
- `template`（center/flow/grid/graph…）是**稳定策略词汇**，由引擎识别；换实现不改词汇。
- 新增模板类型 = 新能力（要改 composition 可产出 + engine 实现），不是"换算法"。

## 三、中立信号：下游禁止读 template

| 消费者 | 读什么 | 现状 |
|---|---|---|
| timeline（累积 vs 原地替换） | `layout.accumulate`（layout 输出） | ✅ 已解耦（`displayByScene`） |
| camera（静态 vs 按 beat 取景） | `layout.accumulate` → `spread`（layout 输出） | ✅ 本轮解耦 |
| `readTemplate` | **只在 `layout.ts` 内部使用** | ✅ 不外泄 |

> 换算法时，新引擎只要仍产出 `{ rects, canvas, accumulate }`，timeline/camera 无需改。

## 四、路线图

1. **Design tokens**：字号阶梯 / 间距阶梯 / 安全区 / 字体配对 / 颜色角色（compile 侧常量或 theme 数据）。
2. **声明式 LayoutSpec（box 树）**：语义区域（title/body/figure/subtitle）+ `direction/gap/padding/align/justify/wrap/sizeHint`，**不放引擎专有旋钮**（flexGrow/端口排序留引擎内部）。
3. **LayoutEngine 实现**：flexbox-subset（自研，可控）或 Yoga；`center/flow/grid` 退化为 box 树预设。
4. **真实测量 + 断行**：font-metrics（已有 `@aniany/core` 文本度量）+ Knuth–Plass/贪心断行。
5. **conformance / 不变量测试**：一批 spec fixture，断言"安全区内、必要对齐、gap≥阈值、不重叠、顺序正确"，**不比对像素**——这是"敢换算法"的保障。
6. 之后：示意图约束（`packages/constraints` PBD 已有，面向 figure graph）、ELK 图布局、LLM 仅产出 spec（LayoutGPT 式）。

## 五、红线

- `runtime` / `renderer` 禁止 import `engine/layout`（依赖方向红线）。
- playable 只含展开后的 rect + camera，**不含布局算法细节**。
- 换算法只升 `layoutEngine.version` / `implementationVersion`，`contractVersion` 不动（§2.4）→ 下游 diff=0。

## 六、算法参考（详见讨论）

Cassowary（线性约束，补充关系型）、Yoga（flexbox 主模型）、Knuth–Plass（断行）、
ELK/dagre（图层级布局）、LayoutGPT（LLM 只做结构化 spec）、LayLab/CLAY 与 Sketching Slides（演示布局当约束优化）。
