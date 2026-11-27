# 注释风格

> 适用：`packages/*/src`、`apps/*/src`、`scripts`、`tests`。
> 一句话：**注释解释“为什么”和“坑”，不解释“是什么”。默认不写；写就写透。**

## 1. 一条判断标准

删掉这条注释，读者会不会丢失**代码里看不出来**的信息？

- 会 → 保留，并写具体：触发条件、后果、约束。
- 不会 → 删。

## 2. 默认不写

能从签名、类型、命名、测试看出来的，都不写。
**能用类型、断言或测试表达的约束，不要用注释。** 注释是最后手段。

```ts
// 删
/** 语义 ID 的宽松格式校验。 */
export function isSemanticId(id: string): boolean

// 删
/** 节点的 props。 */
props: z.record(z.string(), z.unknown())

// 删
// 返回结果
return result;
```

## 3. 只写这三种

1. **不变量 / 约束**：不满足会坏，但代码本身看不出来。
2. **非显然的取舍**：为什么不用更直观的做法。
3. **外部世界的坑**：浏览器、字体、协议、模型、文件系统。

```ts
// 留：外部坑
// Safari 下 inline <svg> 默认 300×150 且会裁剪，必须 1×1 视口 + overflow: visible。

// 留：不变量
// 时间轴条目必须按 at 排序；同一节点多条时取第一条（见 firstBy）。

// 留：取舍
// 这里用同输入重试而不是 repair：执行器拿不到校验错误；真正的 repair 在 figure-plan 内部。
```

## 4. 不写这六种

- **版本历史**：`// 2：…… // 3：……`。只在阶段上留 `implementationVersion`，历史进 `CHANGES.md`。
- **规格章节号**：`§5.2`、`§2.6`。开源后没有上下文，改成一句人话。
- **文件分工散文**：`本文件只做……；各类节点在同目录……`。import 已经说了。
- **字段翻译**：`/** 是否启用。 */ enabled: boolean`。
- **口号式强调**：`注意：`、`关键：`、`必须`、`禁止`、`唯一`、`红线`、`收口`。如果是真约束，写“什么条件 + 什么后果”。
- **未完成标记**：`讨论草稿`、`暂不改任何实现`、`未来/后续/暂时`。要么做，要么删；已知问题用 `TODO`。

## 5. 文件头

- 最多 2 行；
- 只有模块职责不直观时才写；
- 简单文件（barrel、常量、纯类型、工具函数）**不写**。

```ts
// 好
/** 渲染层封闭词汇表：SVG 子集；组件在 compile 展开成这棵树。 */

// 不好
/**
 * L0 形状内核（shape-kernel）—— 渲染层的封闭词汇表。
 *
 * 这是「讨论草稿」：只定义类型 + zod Schema，暂不改任何实现……
 * 三条铁律……
 * 1. ……
 * 2. ……
 * 3. ……
 */
```

## 6. TODO

已知但没修的问题，必须留 `TODO`，不要藏在“未来/后续”里。

```ts
// TODO: execute 抛异常时整次运行会丢 manifest；在 orchestrator catch 成 INTERNAL，并 finally 落盘。
// TODO: ChatModel 没有 signal/timeout；provider 无响应会一直挂。
```

TODO 写“现象 + 建议动作”，不要写“优化一下”。

## 7. 测试名

- 行为 + 预期，≤ 25 字；
- 细节放 fixture 或注释；
- 不要“注册 / 链路 / 验收 / 合同里每个……”这种论文式前缀。

```ts
// before（89 字）
it("注册 physics / circuit / mechanics / structured / general；历史里的 algebra 按通用重放（代数已并入通用的求解器能力）", ...)

// after
it("注册 5 个 profile，algebra 回退到 general", ...)
```

## 8. 密度目标

不是平均值的艺术，是**分布**的艺术。

| 指标 | 现在 | 目标 |
|---|---|---|
| 全仓注释比例 | 14.2% | 8–10% |
| 零注释文件（>20 行） | 0 | 40–60 |
| 注释 8–20% 的文件 | 85 | ≤ 30 |
| JSDoc 块 / 导出数 | 1,201 / 946 | 约 0.5 |
| 文件头 ≥10 行 | 20 | ≤ 5 |
| `§` 引用 | 134 | ≤ 20 |
| 代码内 changelog | 67 行 | 0 |
| TODO | 0 | 4–6 个真实问题 |
| 测试名平均长度 | 30.4 字 | ≤ 25 |

原则：**复杂模块可以 25–30%，简单文件 0–3%。** 不要每个文件都落在 10–15%。

## 9. 存量怎么处理

- 不专门开“去注释”重构 PR；
- 改动某个文件时，顺手删该文件的 changelog、`§`、文件头散文；
- 优先清理 `packages/contracts`（注释密度最高：29%，`ids.ts` 63%、`anchor.ts` 53.6%）；
- 行为不变，只删注释/改注释，提交里说明“仅注释”。

## 10. 提交前六问

1. 这条注释是在翻译代码吗？是 → 删。
2. 它解释了为什么/坑/不变量吗？不是 → 删。
3. 文件头超过 2 行了吗？是 → 砍。
4. 有 `// 2：`、`§`、`本文件`、`讨论草稿` 吗？有 → 换成一句人话或删。
5. 已知问题有 `TODO` 吗？没有 → 补。
6. 测试名能再短一点吗？能 → 短。

自查命令（在仓库根目录跑）：

```bash
grep -rn '^ *// [0-9]\+：' packages/*/src          # 代码内 changelog
grep -rn '§[0-9]' packages/*/src                   # 规格章节号
grep -rn '本文件\|文件分工\|讨论草稿' packages/*/src # 文件头散文 / 未完成标记
grep -rn '\bTODO\b' packages/*/src | wc -l         # 已知问题有没有留痕
```


## 11. 一段对照

**`contracts/src/ids.ts`**

```ts
// before：27 行，17 行注释
/**
 * ID 与引用规范（§2.5）。
 * 关键规则：
 * - 跨阶段引用使用全局语义 ID……
 * - ……
 */
/**
 * 语义 ID 的宽松格式校验。
 * 允许字母 / 数字 / `-` / `.` / `_` / `/`……
 */
export function isSemanticId(...)
/** 抛出式校验…… */
export function assertSemanticId(...)

// after：12 行
// 语义 ID 只做长度校验；语义由引用上下文决定，不用前缀推断。
export function isSemanticId(...)
export function assertSemanticId(...)
```

**`authoring/src/composition.ts`**

```ts
// before：20 行文件头，列了 7 个模块的分工
/**
 * composition 阶段（§5.5）：……
 * 本文件只做阶段定义与逐幕编排；各类节点的生成在同目录的模块里：
 * composition-content（……）、composition-board（……）……
 */

// after
/** composition 阶段：DirectionPlan + 内容事实 → SceneDocument。 */
```

**`authoring/src/knowledge.ts`**

```ts
// before：10 行版本历史
// 2：给出原文片段并要求逐项评判……
// 3：模型不再输出……
// 4：……

// after：删掉，只留
implementationVersion: "14",
```

## 12. 一句话

**让一些文件闭嘴。**
代码不是逻辑像 AI，是每个文件都在给读者讲课；把“讲课”压到真正需要的地方，剩下的交给命名、类型和测试。
