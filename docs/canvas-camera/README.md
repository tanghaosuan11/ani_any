# 画布 / 相机 / 坐标系（跨阶段）

> 本目录保存「大画布 + 正交相机」的实现规格，供多对话并行开发对照。
> 主文档：[`design.md`](./design.md)。

## 一句话

视口固定（默认 1920×1080）→ 画布按 scene 可大可小（默认=视口）→ 相机会在「画布>视口」时按 beat 自动取景、平移缩放，不切场景。**坐标只在 compile 诞生，上游永不见坐标。**

## 涉及包与边界

| 包 | 改动 | 是否碰上游合同 |
|---|---|---|
| `engine`（compile） | 2D 布局 + camera 解算 + playable 输出 | 否（只读 document） |
| `contracts` | `playable` 加 `viewport` + 可选 `camera` | 局部（compile→runtime） |
| `runtime` | `state()` 插值出 camera | 否 |
| `renderer-web` | scene wrapper 应用矩阵；narration 移出 wrapper | 否 |
| `authoring`（composition） | 可选声明 `scene.layout.canvas/template`（passthrough） | 否（不写坐标） |

## 必读结论（详见 design.md §2）

- 「大画布」的真正前置是 **2D 布局（grid/flow）**，不是改尺寸——现在垂直堆叠，放大画布也没东西可平移。
- 相机必须做 **shot 分组 / hold**，否则每个 beat 都动会眩晕。
- narration **已经是屏幕空间**（renderer 把它作为场景树兄弟节点），相机 wrapper 别包住它。
- 跨 scene 共享白板、跟随运镜、交互逆变换 = 未来扩展，v1 不做，但 playable 先带上 camera 状态留口子。

## 验证入口

见 `design.md` §13（6 条用例：小画布回归、大画布单幕、hold、边界硬切、字幕不缩放、clamp）。
