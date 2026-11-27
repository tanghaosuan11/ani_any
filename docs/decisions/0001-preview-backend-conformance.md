# 预览后端一致性

> 背景：知识图谱标签整体下移并互相压住。根因是「transform 包装优先、矩阵只作用一次」这条规则只写在
> `renderer-web` 的 `animTargets` 里，Skia 后端只能靠读代码去猜，猜成两边各用一次。

## 规则

1. 两个后端都要遵守的语义，**只能**定义在 `packages/runtime`，后端 import，不重写。
2. 某条语义确实只能在某一端实现时，写进下表，并给出「另一端怎么验」。
3. 新增后端必须先跑 `tests/renderer-conformance.test.ts` 里的同一组断言。

## 清单

| 语义 | 共享载体 | 后端负责 | 验证 |
|---|---|---|---|
| 矩阵归属：包装优先，同一 id 只出现一次 | `FramePlan.wrapper` / `.self`；`wrapperTransform` / `ownTransform` / `targetTransform` | 把矩阵挂到包装或节点上 | runtime 单测 + conformance「包装/自身互斥」 |
| 节点不透明度是自身的，不继承；组带静态 opacity 时已在 FramePlan 里相乘 | `nodeOpacity` | 叶子乘 alpha；组做整组合成 | runtime 单测 + conformance「子节点不重复乘」 |
| 组不透明度 = 整组合成（不是逐叶相乘） | 无（各端机制不同） | Web 用 CSS 父级 opacity；Skia 用 `saveLayer` | Skia 探针 ④ 的重叠处对照 |
| 高亮只改已有画法，不新增描边 | `NodeFrame.highlight` + `themeColors` | 按图元类型决定改哪个属性 | Web 渲染测试 + 探针 |
| `draw` 是 0..1 语义，不下发虚线参数 | `NodeFrame.draw` | Web 用 dasharray 模拟；Skia 用路径裁剪 | 探针 ③ |
| 文字行盒 = `fontSize × (style.lineHeight ?? LINE_HEIGHT_RATIO)` | `textBox`（`resolveTextStyle` 之上） | 各端按同一倍数设行高 | runtime 单测；Web 仍是 CSS `normal`，见残差 |
| 颜色只走 token；内联 SVG 用 `currentColor` | `resolvePaint` / `themeColors` | Web 靠 CSS `color`；Skia 替换成主题色 | runtime 单测 + 探针 |
| 字幕版式与字号 | `SUBTITLE_LAYOUT` / `resolveNarrationStyle` | 各端排版 | runtime 快照 |
| 断行在 compile（一行一个 leaf） | engine | 渲染端不换行 | engine 测试 |

## 新增后端验收

- `features.ts` 登记支持的特性；缺什么由 `missingFeatures` 报出来。
- 跑 `tests/renderer-conformance.test.ts`：矩阵、透明度两条必须在同一份 fixture 上通过。
- 无法在 Node 里验证的（字体度量、`saveLayer` 性能），写进 README 的真机清单，不进 CI。

## 已知残差

- **Web 的文字行高仍是 CSS `normal`**（≈1.44em），`textBox` 给的是 1.4em。统一会改动 Web 的视觉基线，暂未做；
  新增后端用 `textBox`，不要跟着 Web 用 `normal`。
- **字体度量**：Web 用 Geist Mono / Noto Sans SC，原生用系统字体，基线与字宽会有 1–2px 级差异，只能靠打包同一套字体消除。
- **阴影叠加方式**：Web 对整元素做 `drop-shadow`，Skia 只对填充层做一次，避免填充与描边各画一次影。
