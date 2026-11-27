# 画布 / 相机 / 坐标系 —— 实现版设计

> 状态：**待实现（v1）**
> 定位：给「大画布 + 正交相机」提供一份可直接照做的实现规格。跨 `composition` / `compile` / `runtime` / `renderer` 四个包，**但改动都收敛在确定性半区（compile 之后）**。
> 关联：`docs/v2-contracts-spec.md` §4/§5.6/§2.6、`docs/direction/`。

---

## 0. 一句话

**视口固定（preset，默认 1920×1080）；画布按 scene 可大可小（默认 = 视口）；相机会在「画布 > 视口」时，按 beat 自动取景、平移缩放，绝不切场景。坐标只在 `compile` 诞生，上游永不见坐标。**

### 0.1 2026-11-05 代码复核（实现前必读）

最近几轮改动直接命中本方案，**评估结论：有影响，且非零**：

1. **layout 从「垂直堆叠」变成「居中覆盖/原地替换」**（配合公式 term morph）。大画布需要节点分散，而现状刻意居中——两者是相反的布局哲学。→ **硬前置改为「新增并存模板」，且不得改默认居中行为**（§8 已更新）。
2. **direction 转向「一个推导一个场景」** + 新增 `beat.formula` / `beat.transform`。这是**小画布、切场景**的方向，与「大画布、相机代替切场景」相反。两者可并存，但大画布需要 scene 级"这是探索型大画布"的标记（谁标记、用什么 template）需先定。
3. **timeline 已被大幅增强**（term morph / fade / move.from），且 `compile` 顺序改为 `layout→expand→timeline`。相机关键帧生成**不要塞进复杂的 buildTimeline**，应做成独立的纯函数 `computeCamera(...)` 与 timeline 并行产出。
4. 文件都是热点（`compile/timeline/layout/playable/renderer` 近期连续重构）。工作树当前干净，可在此基础上**增量、不重排**地改。

---

## 1. 目标 / 非目标

### 目标
- 单场景内放**大画布**，相机在其上移动，替代"拆多个 scene 切镜头"。
- 大部分场景仍是**小画布**（= 视口），行为与今天完全一致。
- 正交相机：`{cx, cy, zoom}`（无透视；旋转后置）。
- 不引入跨阶段耦合：direction / composition 不产生坐标。

### 非目标（v1 明确不做）
- 跨 scene 共享一张白板（连续从第 1 幕平移到第 2 幕）——**保留为未来扩展**。
- 透视 / 旋转 / 3D。
- 跟随运动节点（follow）、显式电影化运镜脚本。
- 交互命中测试的逆变换（但**相机状态必须进 playable**，为将来留口子）。

---

## 2. 对「限制设计」的评估（深度结论）

| 限制 | 结论 | 说明 |
|---|---|---|
| 视口固定 1920×1080 | ✅ 合理，但**做成 preset** | 默认 1080p，允许 9:16/1:1，别写死散落 |
| canvas 按 scene、默认=视口 | ✅ 合理 | 零回归；大画布=某 scene 的 canvas 大 |
| 相机仅在 canvas>视口时激活 | ⚠️ **松绑** | 触发条件改为「canvas≠视口 或 有显式运镜」，避免小画布想做轻微推近却做不到 |
| 大画布 = 单个 scene，不跨 scene | ✅ 合理（你的场景就这样） | 迁移路径见 §12 |
| 正交 only | ✅ 合理 | 你明确要的 |
| 只有 World/Screen 两个架构空间 | ✅ 合理 | Local/Clip/Device 是内部量，不上架构 |
| 坐标只在 compile 诞生 | ✅ 合理 | 但**图/流程类内容**会让 `layoutIntent` 逼近坐标，需提前定（见 §8 附注） |
| 相机 auto 推导、v1 无显式运镜 | ⚠️ **必须加 hold 分组** | 否则每 beat 都动 → 眩晕 |
| 相机 clamp 到 canvas | ✅ 合理 | 注意 zoom 上下限 |
| branded type 只标 World/Screen | ✅ 合理 | 别给 6 层都标 |
| narration 屏幕空间 | ✅ **天然成立** | renderer 已把字幕作为场景树的兄弟节点 |
| 「加相机不碰上游」 | ❌ **不完全成立** | 大画布需要 **2D 布局**（§8），这是必须先补的前置 |

**最关键的一条隐藏依赖（2026-11-05 更新）：** `engine/src/layout.ts` 已从「垂直堆叠」改为 **「整幕节点居中覆盖 + timeline 原地替换」**（配合公式 term morph 的「原地演变」）。也就是说：

- 现在**所有节点都在画布中心、互相重叠、一次只显示一个**（`layout.ts:62-68`），横向没有任何铺开的节点。
- `composition` 虽写 `layout.template: "stack"`，但 **layout 已忽略 template**，一律居中。

后果：**大画布 + 相机平移与当前「居中原地演变」是两种相反的布局哲学。** 相机要知道"平移到哪个区域"，前提是节点真的分散在画布上。所以「大画布」不是改尺寸，必须新增一种 **能铺开节点的二维模板（grid/flow）**，且**不能改默认的居中行为**（否则公式 morph 会坏）。这是 v1 的硬前置，也是当前最大的不确定点。

---

## 3. 坐标模型

```
World(画布空间, 单位=逻辑像素)  --Camera{cx,cy,zoom}-->  Screen(视口空间, 输出像素)
        ▲                                                      ▲
   由 layout 产生                                    narration/HUD 直接在此层（不经相机）
```

- **World**：节点被 layout 摆放后的坐标。可大于视口。原点 `(0,0)` 为画布左上角。
- **Screen**：输出画面坐标，范围 `[0,viewport.width]×[0,viewport.height]`。
- **Camera**：`world → screen` 的单一变换。不是"一个空间"，是变换参数。
- 变换（唯一漏斗，禁止跨级直乘）：

```
screenX = (worldX - cx) * zoom + viewport.width  / 2
screenY = (worldY - cy) * zoom + viewport.height / 2
即矩阵 matrix(zoom, 0, 0, zoom, vpW/2 - cx*zoom, vpH/2 - cy*zoom)
```

- **Local（节点自身 transform）/ Device（DPR）**：实现细节，不进数据合同、不做 branded type。
- **branded type**：只区分 `World` vs `Screen`（穿过合同的那两个）。

---

## 4. 数据合同（最小改动）

### 4.1 `scene.layout.canvas`（composition 声明，零合同改动）

`LayoutIntentSchema` 是 `.passthrough()`，`layout.ts` 已经在读 `layout.align`。沿用同一路数：

```ts
// Scene.layout（passthrough，不新增字段也能用；后续可正式化）
canvas?: { width: number; height: number };  // 缺省 = 视口
template?: "stack" | "grid" | "flow";        // 见 §8
```

- **composition 只声明"画布多大 / 用什么模板"，不写节点坐标**——不违反「composition 不算坐标」。
- 解析优先级：`scene.layout.canvas ?? settings.limits.canvas ?? viewport`。

### 4.2 `CompileSettings.viewport`（compile 输入，可选）

```ts
viewport?: { width: number; height: number };  // 默认 {1920,1080}
render?: { scale?: number };                   // 超采样，默认 1
```

### 4.3 `playable` 增加 `viewport` + `camera`（compile → runtime）

```ts
// contracts/src/playable.ts
export const ViewportSchema = z.object({ width: z.number(), height: z.number() });

export const CameraKeyframeSchema = z.object({
  at: z.number(),          // ms，全局时间轴
  cx: z.number(),          // 视口中心在世界坐标的 x
  cy: z.number(),
  zoom: z.number(),        // world→screen 缩放
  easing: z.enum(["linear", "easeInOut"]).optional(),
  cut: z.boolean().optional(), // true = 在此帧硬切（场景边界），不插值
});
export const CameraTrackSchema = z.array(CameraKeyframeSchema);

// PlayableDocumentSchema 追加：
viewport: ViewportSchema,           // 必填（compile 总能算出来）
camera?: CameraTrackSchema,         // 可选；缺省 = identity（旧 renderer 无感）
```

> `camera` 是**可选**字段 → 老 playable 没有它也能播（identity），满足 §8.2「下游 diff=0」。

---

## 5. 阶段职责与边界

| 阶段 | 做什么 | 不做什么 |
|---|---|---|
| direction | 每 beat 的 `emphasisRefs`（已有） | 不出坐标 / 不出 camera |
| composition | 声明 `scene.layout.canvas` / `template`；node id 保持 `n-<beatId>` | 不算节点坐标 |
| **compile** | 解算相机关键帧、clamp、烘焙进 playable；输出 `viewport` | 不读 bindings/上游 |
| runtime | `state()` 增加 `camera`（在 t 处插值） | 不画 |
| renderer | 把相机矩阵作用在**场景 wrapper**；narration 不进 wrapper | 不 import layout / 创作阶段 |

---

## 6. 编译期相机算法

数据来源：`buildTimeline` 已按 beat 迭代并持有 `placements`（含每个节点 x/y/w/h）与时间 `t`。把相机生成**并进 timeline 构建**，避免二次遍历。

### 6.1 每 beat 取景 bbox

- 当前 composition 每个 beat 一个节点：`node.id = n-<beatId>`。
- 取 `bbox = placements.get(node.id)`；无则沿用上一个。
- 多节点/运动节点 → v2（见 §12）。

### 6.2 zoom / center（正交取景）

```
pad = 0.9                                  // 留白
zoom = clamp(min(vpW/bw, vpH/bh) * pad, 1, ZOOM_MAX)   // ZOOM_MAX 默认 2.5
cx = bbox.center.x ; cy = bbox.center.y
```

### 6.3 clamp 到画布（防滚出边界）

```
halfW = (vpW / zoom) / 2 ; halfH = (vpH / zoom) / 2
cx = (canvasW >= 2*halfW) ? clamp(cx, halfW, canvasW - halfW) : canvasW/2
cy = (canvasH >= 2*halfH) ? clamp(cy, halfH, canvasH - halfH) : canvasH/2
```

### 6.4 shot 分组 / hold（避免每 beat 乱晃）——**必做**

- 相邻 beat 的 bbox 变化小于阈值（如中心位移 < 8% 视口、或 bbox 被当前取景包含）→ **不产生新关键帧**，沿用当前镜头。
- 只有真正需要移动/缩放时才发关键帧；`easing = "easeInOut"`。
- 目标：多数连续讲解 beat 共用同一镜头，只在重点切换时运镜。

### 6.5 插值

- `cx, cy` 线性；`zoom` 在 **log 空间**线性（`zoom = exp(lerp(log z0, log z1, s))`），视觉匀速。
- 场景边界：上一幕末尾发一个 `cut:true` 关键帧，下一幕起始发新关键帧 → renderer 硬切，不跨场景平移。

---

## 7. 渲染端应用

`WebRenderer.mount()` 现在把场景树直接渲染进 `container`，再 append `narrationEl`。改为：

```
container
 ├── sceneWrapper (div, 绝对定位，apply camera matrix)   ← renderNode(scene, wrapper)
 └── narrationEl   (屏幕空间，不受相机影响)
```

`render(engine)` 里：

```ts
const cam = engine.state().camera ?? identity;
wrapper.style.transform = `matrix(${cam.zoom},0,0,${cam.zoom}, ${vpW/2 - cam.cx*cam.zoom}, ${vpH/2 - cam.cy*cam.zoom})`;
```

- narration、将来的 HUD / 交互按钮一律**不进 wrapper**。
- 高亮 marker 在场景树内 → 自动跟随相机（正确）。

---

## 8. 前置依赖：2D 布局（否则大画布无意义）

**现状（2026-11-05）**：`layout.ts` 是「整幕节点居中覆盖」，不是堆叠；`scene.layout.template` 被忽略。这一行为是公式 term morph「原地演变」依赖的，**必须保留为默认**。

因此大画布的做法是**新增一种并存的二维模板**，而不是改默认：

**最小改法**（`scene.layout.template` 分派）：
- `"center"`（新的默认语义 = 现状：所有节点居中覆盖、原地替换）——**零行为变化**
- `"flow"`：节点横向排列，超宽换行（大画布用）
- `"grid"`：按列数在画布内均匀铺开（大画布用）

注意：`composition` 目前写死 `template: "stack"`，需要改成 `"center"` 或让 layout 把 `"stack"` 视作 `"center"`（二者取其一，避免命名歧义）。同时 layout 的越界判定要改为对**该 scene 的 canvas 尺寸**（现在用全局 canvas）。

> 图/流程类内容（节点+边）在 v2 走 DomainPack 的布局策略；v1 只做 flow/grid，满足"偶尔用大画布"。
>
> **2026-11-08 偏离：** core 默认策略中步骤类改为视口宽竖向累积（相机只纵向滚动），宽画布需策略显式声明；
> 相机永不放大（`ZOOM_MAX = 1`，含整画布取景），画布不小于视口，字号适配全部归布局。详见 `CHANGES.md` 同日条目。

---

## 9. 边界情况

| 情况 | 处理 |
|---|---|
| canvas == viewport | camera 缺省/单关键帧 identity；行为同今天 |
| 内容 bbox < 视口 | `zoom` clamp 到 ≥1，不放大到离谱；也 clamp ≤ ZOOM_MAX |
| canvas 某维 < 视口 | 该维居中（§6.3 else 分支），必要时允许少量留白 |
| 一个 scene 只有 1 个 beat | 单关键帧，静态镜头 |
| 无 beat 节点 | 沿用上一镜头或整画布取景 |
| 旧 playable 无 camera | renderer 用 identity |

---

## 10. 向后兼容

- `scene.layout.canvas` 走 passthrough，**零合同变更**。
- `playable.camera` 可选；`playable.viewport` 必填但 renderer 可缺省 1920×1080。
- **注意**：`DEFAULT_CANVAS_*` 建议从 800×600 改为 1920×1080（你已确认 4:3 不合适）；改后需同步 layout 测试里的显式尺寸断言。
- 依赖红线不变：renderer 只读 playable，不 import layout/创作阶段。

---

## 11. 实现计划（建议顺序）

1. **layout 2D（并存模板）**：加 `template: center|flow|grid` 分派，**`center` 保持现状居中行为**（零回归）；flow/grid 才铺开节点；越界判定改用该 scene 的 canvas 尺寸；`composition` 的 `"stack"` 归一为 `"center"`。
2. **viewport/canvas 归一**：`CompileSettings.viewport`（默认 1080p）、`scene.layout.canvas`、`DEFAULT_CANVAS` 改 1920×1080。
3. **camera 生成（独立纯函数）**：新建 `computeCamera(scenes, placements, timeline, viewport)`，与 `buildTimeline` 并行产出（不塞进已经复杂的 timeline）；含 hold 分组、clamp、log 插值、场景边界 cut。
4. **playable 合同**：加 `viewport` + `camera?`。平台字段保持可选/兼容。
5. **runtime**：`state()` 插值出 `camera`（同 `opacities` 一样按 t 推导）。
6. **renderer**：scene wrapper + camera matrix；narration 移出 wrapper。
7. **测试**：见 §13。

---

## 12. 未决 / 未来扩展（不破坏 v1）

- **跨 scene 共享白板**：加 `document.world` + `scene.region`，camera 算法不变（它只认 world rect）。迁移时 `scene.layout.canvas` 降级为 fallback。
- **显式运镜**：`beat.cameraHint?: { focus: semanticRefs[]; mode }`（composition 填，compile 消费）；auto 仍为默认。
- **follow 运动节点**：camera 取景改用「beat 内动画后的实时 bbox」。
- **交互逆变换**：playable 已有 camera 状态，player 用 `screenToWorld` 反算点击。
- **旋转/**轻微透视**：`CameraKeyframe` 加 `rotation`，`worldToScreen` 升级为通用 2D 仿射/投影矩阵（正交是特例）。

---

## 13. 验证用例

1. **小画布回归**：无 `canvas` 字段 → 输出与今天逐字节一致（identity camera）。
2. **大画布单幕**：一个 scene 声明 `canvas=3840×1080`、`template=flow`，5 个 beat 节点横向分布 → camera 关键帧 x 单调递增、zoom 稳定、不越界。
3. **hold**：连续 3 个 bbox 相近的 beat → 只产生 1 个关键帧（镜头不动）。
4. **边界硬切**：两个 scene → 场景交界处 `cut:true`，不出现跨幕平移。
5. **narration 不缩放**：camera zoom=2 时字幕字号不变。
6. **clamp**：focus 在画布边缘 → 视口不越出 canvas。
