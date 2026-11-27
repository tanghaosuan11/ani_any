# Debugger Workbench 设计规范

**状态：** 已实施（P0–P4；验收记录见 6.3）
**日期：** 2026-11-16
**上手：** `docs/debugger-quickstart.md`（5 分钟 + 三个剧本 + agent 示例）
**定位：** 调试器（`apps/debugger` + `scripts/debugger` + `scripts/lib/debug`）的整体重设计。定义现有功能基线、未来扩展清单、核心契约、实施顺序与验收方式。不定义具体算法实现。

**前提：** 调试器尚未启用为日常/CI 工具，允许完全重写应用层；`packages/pipeline` / `runtime` / `renderer-web` 的公共 API 不动。

---

## 实施进度

| 阶段 | 状态 | 交付 |
|---|---|---|
| P0 | ✅ | `packages/debug-core` 骨架；nodes / overlay / timeline-tracks / payload-diff / model-calls 原样移植，测试迁移 |
| P1 | ✅ | `packages/debug-contracts`（图/adapter/source/session/event/command/timing/diff）；`debug-core` 的 graph / trace / impact / diff / cache 解释 / validate；12 个 kind adapter |
| P2 | ✅ | `scripts/debugger/` 拆分（index/routes/http/events/watch/search/commands/sources）；新端点 `/api/graph`、`/api/commands`、`/api/events`；旧端点与旧 UI 完全兼容 |
| P3a | ✅ | `session/store.ts`（SessionStore + useSyncExternalStore）、`session/url.ts`（hash ↔ session）、`data/client.ts`（所有端点收口）；App 改为 store 驱动；组件不再直接拼 URL |
| P3b | ✅ | `types.ts` re-export contracts；`DebugSource.stage` 经图；产物图面板（`__graph`）；visualizer 注册表（compile 抽取）；⌘K = 搜索 + 命令面板；FixtureSource + 来源切换；多标签（Cmd/中键新建、切换、关闭） |
| P4 | 完成 | API 验收 13/13；cache 解释、回归验证、并排对比、多标签关闭、诊断/审计/对比/缩放通过；已知限制见「遗留」 |

**实施调整**：`debug-server` 不单独建包。它依赖 `scripts/lib` 的运行层（rerun/live-run/run-artifacts 等，被 CLI 共用），建包会造成「包依赖 scripts」的倒挂，因此放在 `scripts/debugger/` 目录内按职责拆分。`debug-contracts` / `debug-core` 仍是独立包。

---

## 0. 结论

1. 扩展性瓶颈不在 UI，在三个没抽象出来的契约：**artifact 图**、**kind 适配器**、**数据来源**。
2. 重写范围：`apps/debugger` + `scripts/debugger.ts` + `scripts/lib/debug`；纯逻辑算法（overlay 几何、payload-diff、timeline-tracks、nodes）连同测试移植，不凭记忆重写。
3. 目标形态是**多会话调试工作台**，不是"围绕单个 run 的查看器"。
4. 第一版只追求「现有功能对齐 + 新契约」，多标签/调试脚本/字段编辑留接口不实现。

---

## 1. 现状

### 1.1 规模

| 部分 | 规模 |
|---|---|
| `apps/debugger/src` | ~4400 行，约 35 个业务文件（含 13 个 shadcn ui 组件） |
| `scripts/debugger.ts` | ~460 行（HTTP 路由 + esbuild 构建 + SSE + HTML） |
| `scripts/lib/debug` | 8 个文件，~900 行 |
| 测试 | `tests/debugger` 14 个文件，65 个用例（纯逻辑） |

### 1.2 功能矩阵（现状）

**运行与导航**

| 功能 | 交互 | 落点 |
|---|---|---|
| 运行列表 | 状态圆点、问题两行、label/domain、runId 尾号 | sidebar/RunList |
| 运行搜索 | 按 runId/问题/标签/领域/source 过滤，持久化 | App + sidebar |
| 只看失败 / 只看收藏 | 开关，持久化 | App |
| 收藏与备注 | localStorage，按 runId | lib/run-notes |
| 阶段列表 | 状态点、attempts/repairs/skipReason tooltip、伪阶段（模型调用/对比） | sidebar/StageRail |
| 运行信息 | 元信息表、run 级错误、路由决策 JSON、阶段耗时条 | sidebar/MetaPanel |
| 深链 | hash `run/stage/node/panel/t`，复制链接 | App |
| 前后台模式 | live（现算）/ disk（回退）徽标 | App |

**阶段查看**

| 功能 | 交互 | 落点 |
|---|---|---|
| 阶段头 | status/attempts/repairs/contract/implementation/hash/时间/skipReason/cacheKey | stage-view/StageHeader |
| 失败块 | 失败 JSON + 从该阶段重跑 | stage-view |
| 摘要 | 按 kind 提取字段，未知 kind 回退顶层字段 | views/registry |
| 专用视图 | knowledge/content-model/direction/composition/coverage/verification/figure-plan（图）/scenario（情景面板）/flow-plan（流程图） | views/typed + view-blocks |
| 诊断表 | severity 着色、targetRef 可点联动选中 | diagnostics |
| 输入产物 | 每个上游 envelope + hash/contract + JSON 树 | generic-stage/InputsBlock |
| 输出 JSON | 树形展开、大数组截断、长字符串截断 | json-tree |
| 输出 JSON 定位 | focusPath 展开祖先 + 高亮 + 滚动 | json-tree |

**compile 专项**

| 功能 | 交互 | 落点 |
|---|---|---|
| 播放器 | 播放/暂停、逐帧（, .）、逐拍（[ ]）、进度条、时钟、速率、按拍跳转 | player-view + debugger-player |
| 画布自适应 | ResizeObserver letterbox | debugger-player |
| 画布选中 | 左键命中面积最小的带 id 框 | overlay |
| 叠加层 | 布局框 / 相机十字 / 命中区域 / hover / 选中 | overlay-layer + overlay |
| 节点表 | id/kind（缩进+折叠）/at/可见/shape | compile-inspector |
| 节点过滤 | 搜索、只看有 id、只看当前可见（500ms 刷新）、显示 transform | compile-inspector |
| 节点详情 | 身份、状态、祖先链、时间轴条目、跳到首次出现、复制 id/JSON | node-detail |
| 溯源 | 节点 → composition → direction → content-model → knowledge → source，逐步带 JSON 路径，可点击跳转 | trace + node-detail |
| 时间轴 | 节点/相机/旁白轨道、播放头、点击跳转、选中高亮 | timeline-view + timeline-tracks |
| 帧导出 | 当前时刻 PNG（Playwright 渲染） | frame API + visual-diff |
| 弹窗同步 | `?embed=1` 只读播放器，BroadcastChannel 同步播放头 | embed-view |

**模型调用**

| 功能 | 交互 | 落点 |
|---|---|---|
| 单阶段调用 | 按 stage 过滤；source 额外含 vision | model-calls |
| 全量总览 | 总耗时、调用数、tokens、routing/pipeline | model-calls |
| 调用详情 | system/user/prompt/temperature/schema/result.text/parsed | model-calls |

**对比**

| 功能 | 交互 | 落点 |
|---|---|---|
| 阶段 hash diff | before/after hash、status 迁移、变化计数 | diff-view + diff.ts |
| 阶段内容 diff | 叶子级 added/removed/changed（上限 250） | payload-diff |
| compile 节点 diff | 新增/删除节点 id、字段迁移 | payload-diff |
| 视觉 diff | 任意时刻像素对比、三图并排 | visual-diff + pixel-diff |

**搜索**

| 功能 | 交互 | 落点 |
|---|---|---|
| run 内搜索 | 扫全部阶段字符串/数字，按阶段分组 | search-dialog + debugger.ts |
| 跨 run 搜索 | 先搜元信息，可深度扫描 compile（约 40 条） | search-dialog |
| 命中跳转 | 带 path 定位到 JSON 字段 | search-dialog + focusPath |

**编辑与执行**

| 功能 | 交互 | 落点 |
|---|---|---|
| 产物编辑 | 6 种模型产物、textarea、schema 校验 | payload-editor |
| dry-run 保存 | 内存跑下游，失败不落盘 | edit-payload |
| 强制保存 | 跳过 dry-run 落盘 | edit-payload |
| 撤销 | 回滚最近一次编辑（edit-history） | edit-payload |
| 影响范围 | 会重算 / 沿用旧产物的阶段 | impact |
| 重算 | 从指定阶段复用模型产物重跑（新 run） | rerun-run |
| 重调模型 | 只重调该模型阶段（新 run，消耗 token） | recall-stage |
| 离线试跑 | 脚本化模型跑全链路 | run-offline |
| 冻结 | 写 tests/fixtures/runs | freeze |

**系统**

| 功能 | 交互 | 落点 |
|---|---|---|
| 热重载 | esbuild rebuild → SSE；tsx watch 重启；构建失败提示 | debugger.ts + main.tsx |
| URL 状态 | hash 五参数，600ms 节流写 `t` | App |
| UI 持久化 | sessionStorage（搜索/过滤/折叠）、localStorage（备注/分栏比例） | use-persistent-state |
| embed 模式 | 只读弹窗 | embed-view |
| 组件编辑器联动 | 组件节点表外链到 component-editor | component-editor-link |
| 错误边界 | 渲染异常兜底 + 复制报告 | error-boundary |

### 1.3 现有架构的问题

| 问题 | 证据 | 后果 |
|---|---|---|
| 数据模型以 run 为中心 | `RunDetail` / `StageDetail` / `ManifestView` | fixture、live 会话、单阶段执行都无法作为一等对象 |
| kind 视图散落 | `views/typed.ts` switch + `views/registry.ts` switch + `payload-editor` schema 映射 + `impact` kind 判断 + `stage-view` 的模型 kind 白名单 | 新增一个 kind 要改 5 处 |
| 来源写死 | `DebugSource` 直接绑 ai-runs + live/disk 双模式 | 无法接 fixture、live、合成源；隐式回退导致"播放器与 JSON 不一致" |
| 前端状态三处同步 | App 的 `useState` + `useRef` + URL hash | 竞态 token、恢复时序、跨 run 跳转都靠手工维护 |
| 编辑传播不透明 | 依赖 `reuseModelOutputs` 语义，只能事后提示 | 用户不知道改动会到哪、在哪断 |
| 服务端路由瀑布 | `scripts/debugger.ts` 的 if-else + 内联 HTML/构建 | 10+ 端点后难维护，命令/查询/事件混在一起 |
| 无实时能力 | HTTP 请求-响应 | 跑 run 时无法跟随，长任务无进度 |
| agent 不可用 | UI 操作语义没有抽象 | AI 无法复用调试能力 |

---

## 2. 调试场景与角色

### 2.1 四条工作流

| 工作流 | 典型动作 | 核心诉求 |
|---|---|---|
| **看** | 打开 run → 阶段 → 产物视图 → compile 播放 → 节点/时间轴/叠加层 | 产物可读、因果可见 |
| **改** | 发现一处不对 → 编辑产物/重调模型 → 重算 → 看效果 | what-if 快、可撤销、传播可见 |
| **比** | 两次运行/两个产物 → hash/payload/视觉/节点 diff | 差异定位到字段/像素/节点 |
| **守** | 冻结回归 → 多 run 批量对比 → 门禁模拟 | 回归可自动化、可追踪 |

### 2.2 角色

| 角色 | 入口 | 需要的形态 |
|---|---|---|
| 开发者（人） | Web UI | 可视化、交互、快捷键 |
| AI agent | HTTP/事件 | 机器可读图 + 统一命令语义 |
| CI/脚本 | CLI/HTTP | 批量执行、机器可读结果 |

三角色共用同一套契约，不允许"UI 能改、agent 不能"的分叉。

---

## 3. 未来扩展清单（需求侧）

| # | 扩展 | 触发场景 | 依赖的扩展点 | 改动面 |
|---|---|---|---|---|
| E1 | 新阶段 / 新 domain | circuit/mechanics 之外继续加领域 | kind adapter | 新增 1 个 adapter |
| E2 | 新 artifact kind 视图 | 新产物类型需要专属摘要/表格/卡片 | kind adapter | 新增 1 个 adapter |
| E3 | 新可视化器 | 电路图、几何图、公式推导动画 | visualizer 注册表 + adapter 声明 | 新增 1 个 visualizer |
| E4 | 字段级 / 批量编辑 | 只改一个 claim，不手写整段 JSON；一次改多阶段再重算 | adapter.edit.patchable + 图级事务 | adapter 声明 + 字段编辑器 |
| E5 | 多标签 / 多锚点 / 分屏 | 两个 run 的同一阶段并排、同步播放 | DebugSession 多实例 + pin | workbench 布局 + session |
| E6 | 实时跟随 | 跑 run 时阶段逐个点亮，失败即停 | ArtifactSource(live) + DebugEvent | 1 个 source + 事件 |
| E7 | 调试脚本 | 改产物→重算→截图→对比 固化为可重放脚本 | 命令注册表 + 事件录制 | 录制器 + 回放器 |
| E8 | 回归矩阵 | 改 prompt/compile 后验证 N 个 fixture 不回归 | FixtureSource + 批量执行 | 1 个 source + 结果视图 |
| E9 | agent 调试 API | AI 自动定位问题 | 复用命令/查询/事件 | 0（设计即接口） |
| E10 | cache 解释 / 成本 | 「为什么没命中」「这轮花了多少 token」 | 图 inputRefs 比对 + timing 聚合 | core 派生 + 面板 |
| E11 | 时间轴增强 | 长动画缩放、音频轨、交互轨 | visualizer 能力 | visualizer 扩展 |
| E12 | pipeline 断点 / 单步 | 阶段执行前后暂停观察 | pipeline 执行钩子 + 事件 | pipeline + server |
| E13 | 发布门禁模拟 | 发布前看 coverage gate 结果 | core 复用 coverageGate | 1 个面板 |
| E14 | 模型对比 | 同阶段同输入换模型 | recall 参数化 + adapter.diff | recall 扩展 |
| E15 | 任意产物 diff | 跨 run/跨 fixture 两个 artifact 对比 | adapter.diff + 图 | core + UI |
| E16 | 交互调试 | 触发 choice/fill/match/slider/drag，看作答反馈 | visualizer + runtime 交互 API | visualizer 扩展 |
| E17 | 音频调试 | 带音频的课程对齐音频与画面 | visualizer 扩展 | 1 个轨道组件 |
| E18 | 调试器审计 | 记录谁在什么时候改了什么 | DebugEvent 持久化 | 事件落盘 + 查看器 |
| E19 | prompt 版本追踪 | 同一阶段不同 promptVersion 的输出对比 | adapter.diff + 模型调用元数据 | 面板 + 图派生 |
| E20 | 调试包导出 | 把 run + 编辑历史 + 截图 + diff 打包分享/存档 | 命令 + 图 + 视觉 diff | 1 个导出命令 |

### 3.1 扩展点映射

| 扩展点 | 承载的扩展 | 新增代码形态 |
|---|---|---|
| kind adapter | E1 E2 E4 E10 E13 E14 E15 E19 | 一个声明文件（视图+校验+编辑+diff） |
| visualizer | E3 E11 E16 E17 | 一个组件 + 一行注册 |
| ArtifactSource | E6 E8 | 一个实现文件 |
| DebugSession | E5 E7 | store 字段/标签，不改契约 |
| DebugEvent | E6 E7 E12 E18 | 联合类型加一个成员 |
| 命令注册表 | E7 E9 E12 E20 | 一个命令声明 |

结论：**除 E12（需要 pipeline 提供执行钩子，属系统层能力）外，没有任何扩展需要改调试器框架代码**，这是"扩展性"的验收标准。

---

## 4. 目标架构

### 4.1 分层

```
UI 工作台      apps/debugger：多标签、面板、visualizer、命令面板
    │  只依赖 contracts + store
会话层        DebugSession store：focus / pins / history / filters
    │
服务层        debug-server：HTTP 查询/命令 + SSE 事件 + source 实现
    │
核心层        debug-core：图构建、溯源、impact、diff、编辑计划（纯函数）
    │
契约层        debug-contracts：ArtifactGraph / Adapter / Source / Session / Event
    │
系统层        packages/pipeline / runtime / renderer-web（不改）
```

依赖方向单向向下；`debug-contracts` 不依赖任何实现，前后端共享。

`debug-contracts` 与 `debug-core` 拆两个包：contracts 只有类型和接口（零依赖），server 与 app 都可以只依赖它；core 是纯实现（依赖 contracts + pipeline 类型），只有需要算法的地方才引入。

### 4.2 核心契约

#### 4.2.1 ArtifactGraph

一切围绕产物图，而不是 run 详情。**图是 manifest 的视图，不是新的存储**：构建图只读 manifest 的 stageRuns（`outputRef` / `inputRefs` / status / failure），不读 payload；payload 永远按需 `read(ref)`。这样打开大 run 的代价与产物体积无关。

```ts
interface ArtifactNode {
  ref: ArtifactRef;
  producer: ArtifactEnvelope["producer"];
  inputRefs: ArtifactRef[];
  diagnostics?: Diagnostic[];        // 小、随图带（来自 envelope 头部或 sidecar）
  producedBy: { runId: string; stageRunId: string; stageId: string; at: string; ms?: number; tokens?: TokenUsage };
  consumedBy: Array<{ runId: string; stageId: string }>;
}

interface ArtifactGraph {
  runId: string;
  nodes: ReadonlyMap<string, ArtifactNode>;   // key = contentHash
  byStage: ReadonlyMap<string, ArtifactNode>;
  status: "completed" | "failed" | "running";
  failures: StageFailure[];
}
```

派生能力（都在 `debug-core`，纯函数）：

| 能力 | 实现路径 |
|---|---|
| 溯源 | 从 compile 节点沿 `inputRefs` 反向 BFS，按 adapter 的语义投影出可读步骤 |
| impact | 从节点沿 `consumedBy` 正向 BFS，按 adapter.capabilities.model 分类 |
| cache 解释 | 两个 stageRun 的 `inputRefs` 集合比对，指出第一个不同输入 |
| diff | 两份图按 stage/kind 对齐，交给 `adapter.diff` |
| 传播边界 | impact 结果中第一个 model 节点即"断点" |

#### 4.2.2 ArtifactKindAdapter

新阶段/新产物的唯一扩展点。前后端共享同一份声明。

```ts
interface ArtifactKindAdapter<T = unknown> {
  kind: string;
  schema: ZodType<T>;
  summary(payload: T): SummaryRow[];
  blocks(payload: T): ViewBlock[];
  diff?(a: T, b: T, ctx: DiffContext): DiffView | undefined;
  edit?: {
    whole?: boolean;                 // 整段 JSON 编辑
    patchable?: FieldSpec<T>[];      // 字段级编辑（E4）
  };
  visualizer?: string;               // 关联的可视化器 id（E3）
  capabilities?: {
    model?: boolean;                 // 模型产物：可重调（E14）
    cacheable?: boolean;             // 参与缓存解释（E10）
    gate?: boolean;                  // 参与发布门禁（E13）
  };
}
```

`FieldSpec` 描述可编辑字段：`{ path: string; label: string; kind: "string" | "number" | "enum" | "json"; options?: string[] }`。

UI 由 adapter 派生：摘要、专用视图、编辑入口、重调入口、diff 策略、可视化器。
服务端由 adapter 派生：编辑校验、字段 patch、diff、溯源语义。

**版本策略**：adapter 按 `kind` 注册最新的 schema。旧 schemaVersion 的产物走「原始 JSON + 降级警告」（与现有 `STUDIO_VIEW_FALLBACK` 行为一致），不做多版本 adapter——调试器不是迁移工具。

**同构约束**：adapter 只允许 import `@aniany/contracts` 和纯工具；禁止 import 服务端模块（fs/child_process/playwright）。加一条 import 边界测试锁住。

#### 4.2.3 ArtifactSource

统一 run / fixture / live / 合成源。

```ts
interface ArtifactSource {
  id: string;                          // "run:xxx" | "fixture:xxx" | "live:session"
  kind: "run" | "fixture" | "live";
  listRuns(): Promise<RunSummary[]>;
  graph(runId: string): Promise<ArtifactGraph>;
  read(ref: ArtifactRef): Promise<ArtifactEnvelope<unknown>>;
  playable(runId: string): Promise<string | undefined>;
}

interface WritableSource extends ArtifactSource {
  updatePayload(ref: ArtifactRef, payload: unknown, opts?: { force?: boolean }): Promise<EditOutcome>;
  patchPayload(ref: ArtifactRef, patch: JsonPatch, opts?: { force?: boolean }): Promise<EditOutcome>;
  revert(ref: ArtifactRef): Promise<EditOutcome>;
  recompute(runId: string, opts?: { from?: string }): Promise<ArtifactGraph>;
  recall(runId: string, stageId: string, opts?: { model?: string }): Promise<{ runId: string }>;
  freeze(runId: string): Promise<{ target: string }>;
}
```

会话层不认识"文件系统"或"live 现算"，只认识 source。`run`、`fixture`、`live` 的差异被收敛在实现里。

#### 4.2.4 DebugSession

取代 App 的 state/ref/hash 三套同步。

```ts
interface DebugSession {
  id: string;
  sourceId: string;
  runId: string;
  focus: { stageId: string; node?: string; panel?: string; time?: number; jsonPath?: string };
  pins: ArtifactRef[];                 // 对比锚点（E5/E15）
  compareRunId?: string;               // 分屏对端
  filters: { search: string; onlyFailed: boolean; onlyStarred: boolean; nodeQuery: string; nodeOnlyId: boolean; nodeOnlyVisible: boolean; nodeShowTransforms: boolean; collapsed: string[] };
  history: Array<{ at: string; label: string; focus: DebugSession["focus"] }>;
}

interface SessionStore {
  tabs: DebugSession[];
  activeTabId: string;
  open(sourceId: string, runId: string, focus?: DebugSession["focus"]): void;
  close(tabId: string): void;
  update(tabId: string, patch: Partial<DebugSession>): void;
  pin(tabId: string, ref: ArtifactRef): void;
  back(tabId: string): void;
}
```

URL 是 session 的序列化，不再是独立状态源：

```
#tab=1&source=run:xxx&run=…&stage=…&node=…&panel=…&t=…&pins=hash1,hash2
```

多标签时 `tab` 指定活动标签；单标签时省略以保持短链接。播放头等高频字段仍然节流写入。

#### 4.2.5 DebugEvent

长操作与实时跟随的统一通道。

```ts
type DebugEvent =
  | { type: "build"; seq: number }
  | { type: "build-error"; message: string }
  | { type: "artifact"; runId: string; node: ArtifactNode }
  | { type: "stage-failed"; runId: string; stageId: string; failure: StageFailure }
  | { type: "progress"; taskId: string; label: string; done: number; total?: number }
  | { type: "task-done"; taskId: string; ok: boolean; error?: string };

GET /api/events?source=<id>&since=<seq>   // SSE
```

命令型 API 一律返回 `{ taskId }`，长任务进度走事件；短操作直接返回结果。

#### 4.2.6 Command

UI 命令面板与 agent 共用同一份声明，避免两套操作语义。命令分两类：

- **系统命令**（读图/编辑/重算/重调/冻结/搜索）：声明与执行都在 `debug-server`，前端从 `GET /api/commands` 拉声明（id/title/args/enabled），`POST /api/commands/:id` 执行。agent 直接走同一组 HTTP。
- **前端命令**（切标签、pin、打开面板、复制链接）：纯 UI 动作，不进服务端。

```ts
interface Command<Args = unknown> {
  id: string;                          // "stage.edit" | "run.recall" | "artifact.pin"
  title: string;
  args: ArgSpec[];                     // 参数描述（UI 生成表单、agent 读 schema）
  enabled(ctx: CommandContext): boolean; // 依据图/session 判断可用性
  run(ctx: CommandContext, args: Args): Promise<CommandResult>;
}
```

`CommandContext` 只暴露 `source` / `graph`（以及只读的 session 快照），命令本身不碰 HTTP 或 DOM。

### 4.3 扩展点矩阵

| 能力 | 扩展点 | 需要改的代码 |
|---|---|---|
| 新 artifact kind | adapter 注册表 | 新增 1 个 adapter 文件 |
| 新可视化器 | visualizer 注册表 | 新增 1 个组件 + 1 行注册 |
| 新数据来源 | ArtifactSource 实现 | 新增 1 个实现文件 |
| 新 diff 维度 | adapter.diff | 新增 1 个策略函数 |
| 新编辑粒度 | adapter.edit.patchable | adapter 声明 + 通用字段编辑器 |
| 新会话形态 | DebugSession | store 加字段，不动其它层 |
| 新事件 | DebugEvent | 联合类型加成员 + 分发处 |
| 新命令 | 命令注册表 | 1 个命令声明（UI 命令面板与 agent 自动同步） |
| agent / CI | 复用命令+查询+事件 | 0 |

### 4.4 目录结构

```
packages/
  debug-contracts/
    src/
      graph.ts            ArtifactNode / ArtifactGraph / GraphInput / 视图类型
      adapter.ts          ArtifactKindAdapter / ViewBlock / FieldSpec / TraceContext
      source.ts           ArtifactSource / WritableSource / EditOutcome / StageImpact
      session.ts          DebugSession / SessionStore
      event.ts            DebugEvent
      command.ts          Command / ArgSpec / CommandContext
      timing.ts           Timing / Recordings
      diff.ts             DiffStage / DiffResult / TraceStep / VisualDiffResult
      index.ts
  debug-core/
    src/
      graph.ts            buildGraph(manifest) / graphToView / graphFromView
      trace.ts            通用溯源（图 + adapter 语义链）
      impact.ts           classifyImpact / planEdit
      diff.ts             diffGraphs / explainCache
      validate.ts         schema 校验
      nodes.ts            overlay.ts / timeline-tracks.ts / payload-diff.ts / model-calls.ts（移植）
      adapters/
        registry.ts       注册表
        authoring.ts      source-bundle / knowledge-pack / derivation-bundle / content-model / direction-plan / scene-representation
        build.ts          compiled-artifact
        horizontal.ts     coverage-report / verification-report
        visual.ts         figure-plan-bundle / scenario-bundle / flow-plan
        helpers.ts        容错读取 + summary 工具
        index.ts          注册全部
      views/registry.ts   renderStageView（adapter 驱动）
      index.ts
scripts/
  debugger/
    index.ts              入口（装配 + 监听 + 关闭）
    routes.ts             路由表（查询/命令/事件）
    http.ts               HttpError / body / runId 解码
    events.ts             SSE hub（legacy /api/watch + 新 /api/events）
    watch.ts              esbuild + tailwind 构建与热重载
    search.ts             run 内 / 跨 run 搜索
    commands.ts           系统命令注册表（UI 与 agent 共用）
    fixtures.ts           fixture 回归验证（现算 vs 冻结基线）
    html.ts               页面模板
    sources/
      file-run.ts         ai-runs（可写，包装 DebugSource）
      (future) fixture.ts / live.ts
apps/
  debugger/               （P3a/P3b 已完成，多标签留接口）
    src/
      main.tsx
      App.tsx             编排（session store + data 层 + banner + 备注）
      session/
        store.ts          SessionStore（useSyncExternalStore）
        url.ts            hash ↔ session 序列化
      data/
        client.ts         所有端点收口
      components/
        graph-panel.tsx   产物图（__graph）
        regression-panel.tsx 回归验证（fixtures.verify / verifyOne）
        diagnose-panel.tsx 运行诊断（__diagnose）
        edits-panel.tsx   跨阶段编辑审计（__edits）
        artifact-compare-panel.tsx 任意产物对比（__artifacts）
        change-table.tsx  叶子级 diff 表（pin / 审计 / 对比共用）
        search-dialog.tsx ⌘K = 搜索 + 命令
        stage-view.tsx    阶段编排 + visualizer 查表
        compile-inspector / generic-stage / payload-editor / sidebar ...
      workbench/
        tab-bar.tsx       多标签栏
      visualizers/
        registry.ts       Visualizer 注册表
        compile.tsx       第一个 visualizer（播放器 + 时间轴 + overlay）
      lib/
        verify-queue.ts   分条回归队列（进度/取消）
        verify-cache.ts   上次验证结果（localStorage）
        viewport.ts       画布缩放锚点换算
        cn / notes / persistent-state / ...
      components/ui/       shadcn（保留）
```

### 4.5 服务端

- 路由表代替 if-else 瀑布：`[{ method, path, handler, role: "query" | "command" }]`
- 三类端点：查询（图/详情/搜索/diff）、命令（编辑/重算/重调/冻结）、事件（SSE）
- 写操作统一走 `runExclusive`
- **事务边界在 source 实现里**：dry-run（内存 overlay 跑 pipeline）、落盘、edit-history、派生数据同步都由 `WritableSource` 负责；`debug-core` 只提供纯函数（校验、计划、影响分类）
- 长操作返回 `taskId` + 进度事件
- 构建与热重载拆到 `watch.ts`，入口只负责装配

### 4.6 前端工作台

- **多标签**：每个标签一个 `DebugSession`，标签栏显示 `runId 尾号 · 问题摘要`，可关闭/复制
- **可配置面板**：左侧浏览器（运行/阶段）、中栏（产物视图或视觉器）、右栏（检查器/编辑器/diff），面板可折叠、可拖拽
- **命令面板**：⌘K 保留搜索，扩展为「搜索 + 命令」——跳转、编辑、重算、钉住、对比、复制链接；命令来自注册表，与 agent 共用语义
- **状态订阅**：`useSyncExternalStore` 按切片订阅（播放头/选择/过滤互不牵连），消除全树重渲染
- **visualizer 插槽**：画布 + 控制条 + 叠加层的统一接口，compile 是第一个实现

### 4.7 Visualizer 接口

```ts
interface VisualizerProps {
  current: RunDetail;
  stage: StageDetail;
  initial?: StageInitial;
  selection: string | undefined;
  onBundle(bundle: PlayerBundle | null): void;
  onSelect(id: string | undefined): void;
  onTime(ms: number): void;
  onError?(message: string): void;
}

interface Visualizer {
  id: string;                          // "compile" | "circuit" | "figure" | "audio"
  available(stage: StageDetail): boolean;
  Component: React.ComponentType<VisualizerProps>;
}
```

`StageView` 通过 `adapter.visualizer` 查注册表，不再硬编码 compile；compile 是第一个实现（播放器 + 时间轴 + overlay 仍作为组件组合在 visualizer 内部，未来可拆成可选插件）。

---

## 5. 设计决策

| # | 决策 | 结论 | 理由 |
|---|---|---|---|
| D1 | 数据模型 | artifact 为中心，run 只是图的命名空间 | 溯源/impact/cache/diff 全部变成图操作，消除硬编码阶段链 |
| D2 | 扩展机制 | 编译期 adapter 注册表 | 不需要动态加载/插件沙箱；本地工具，静态注册足够 |
| D3 | 来源抽象 | ArtifactSource 显式传入，不隐式回退 | 消除 live/disk 双模式渗漏（播放器与 JSON 不一致） |
| D4 | 状态管理 | 外部 store + useSyncExternalStore | 高频状态（播放头）只通知订阅者；不引入库 |
| D5 | 数据请求 | 极简 useQuery（abort + cache + invalidate）或 TanStack Query | 本地工具可用；先手写，复杂度上升再引入 |
| D6 | 路由 | 保留手写 hash ↔ session 序列化 | 调试器导航语义特殊（跨 run、pin、tab），通用路由收益低 |
| D7 | 服务端框架 | 手写 http + 路由表，不引入 Hono | 端点 < 30，路由表已解决可维护性 |
| D8 | 编辑传输 | 整段 payload 为基线，字段 patch 为增强 | 先对齐现有能力，patch 依赖 adapter.edit |
| D9 | 长任务 | 命令返回 taskId + SSE 进度 | 统一现算/重调/视觉 diff 的等待体验 |
| D10 | 保留边界 | 系统层 API 不动，纯逻辑算法移植 | 降低重写风险，保住已打磨的交互 |

---

## 6. 实施计划

### 6.1 阶段划分

| 阶段 | 状态 | 内容 | 交付物 | 验收 |
|---|---|---|---|---|
| P0 | ✅ | 功能矩阵固化 + 纯逻辑移植 | `debug-core` 包骨架，nodes/overlay/timeline/payload-diff 原样搬入并迁移测试 | 纯逻辑测试全绿，行为一致 |
| P1 | ✅ | 契约层 + 核心 | `debug-contracts` + `debug-core`（图/溯源/impact/diff/编辑计划）+ 12 个 adapter | 单测覆盖图/溯源/impact/diff；trace 输出对齐 |
| P2 | ✅ | 服务端 | `scripts/debugger/`（路由表 + 3 类端点 + SSE + file-run source + watch） | 旧端点语义等价（旧 UI 0 报错）；graph/commands/events 可用 |
| P3 | 完成 | UI 工作台 | P3a：session store + URL 序列化 + 数据层收口 + App store 化；P3b：类型统一 + graph 化 stage 读取 + 产物图面板 + visualizer 注册表 + 命令面板 | 功能矩阵逐项通过（见 6.2） |
| P4 | 完成 | 验收与补漏 | 对真实 run/fixture 跑回归；修交互细节 | 矩阵 100%，无阻断问题 |

### 6.2 功能验收矩阵

| 组 | 功能点 | 新架构落点 | 验收方式 |
|---|---|---|---|
| 运行 | 列表/搜索/过滤/收藏/备注 | RunBrowser + session.filters | 手工对比旧版行为 |
| 运行 | 阶段列表/伪阶段/状态点 | StageList | 同上 |
| 运行 | 元信息/路由决策/耗时条 | MetaPanel | 同上 |
| 运行 | 深链/复制链接/多标签 | session/url | 手工 + 单测（序列化往返） |
| 产物 | 摘要/专用视图/诊断/输入/JSON | ArtifactView + adapters | 用现有 run 逐阶段比对渲染 |
| 产物 | 组件节点表外链到 component-editor | adapters + link 工具 | 点一次确认 URL 参数正确 |
| 产物 | JSON 定位（focusPath） | ArtifactView | 搜索命中和溯源跳转各验一次 |
| compile | 播放器全部交互 | compile visualizer | 手工对照（播放/逐帧/逐拍/拖拽/速率/缩放） |
| compile | 节点表/过滤/折叠/联动 | compile visualizer | 同上 |
| compile | 缩放/平移/时间轴缩放 | DebuggerPlayer + TimelineView | 滚轮、Alt 拖动、1x/2x/4x |
| compile | 叠加层三开关/画布选中 | compile visualizer | 同上 |
| compile | 时间轴/点击跳转/播放头 | compile visualizer | 同上 |
| compile | 节点详情/溯源跳转/复制 | TracePanel + node detail | 同上 |
| compile | 帧导出 | visualizer plugin + API | 导出对比像素 |
| 对比 | hash/payload/节点/视觉 diff/来源运行并排/任意两产物 | DiffPanel + adapter.diff + parentRunId + ArtifactComparePanel | 与现有三组 diff 输出比对 |
| 回归 | fixture 批量验证/按阶段聚合/跨次对比/摘要导出/分条进度 | RegressionPanel + debug-core/regression + verify-queue | 12 fixture 跑通，聚合数与明细一致；子集与取消不写记录 |
| 诊断 | 失败/跳过/重试/compile 诊断/编辑/最慢阶段 | DiagnosePanel + debug-core/diagnosis | 失败运行与正常运行各看一次，可跳阶段 |
| 审计 | 跨阶段编辑记录/影响范围/前后差异 | EditsPanel + runEditHistory + debug-core/edits | 编辑一次后看到影响阶段与 diff |
| 搜索 | run 内/跨 run/深度/跳转 | SearchPanel | 命中数与跳转定位 |
| 编辑 | 编辑/dry-run/强制/撤销/impact/历史差异/下游摘要 | PayloadEditor + edit 事务 + stageSnapshots | 坏编辑不落盘、好编辑重算并报变化、撤销复原 |
| 执行 | 重算/重调/离线/冻结 | commands + source | 各跑一次，产物落盘正确 |
| 系统 | 热重载/构建错误/URL/持久化/embed/错误边界 | watch + session + embed | 手工 |
| agent | 查询/命令/事件 | 与 UI 同一套 API | curl 走通一条「读图→改→验」链路 |

### 6.3 验收记录（2026-11-16）

**API 层**（脚本，13/13 通过）：运行列表、运行详情、阶段详情 ×5、产物图、溯源、命令表（16 条）、执行 `graph.read`、编辑影响范围、run 内搜索、跨 run 搜索、阶段 hash diff、坏编辑 dry-run 拦截（产物 hash 不变）、fixture 来源（12 条 fixture + 12 节点图）、运行诊断、运行编辑记录。

**UI 层**（playwright 抽查）：深链恢复、切阶段写 hash、面板参数恢复、节点选中 + reload 恢复、搜索词持久化、产物图面板、命令面板执行、compile visualizer（播放器/节点表/导出）、多标签（Cmd+点击新建、切换、关闭）、fixture 来源切换 + 只读保护（编辑/重跑按钮隐藏）、0 pageerror。

**追加验收（2026-11-16）**：

- **cache 解释**：阶段头展开显示「磁盘产物：一致 / 不同（现算改变了产物）」；产物 ref 与磁盘 manifest 的 contentHash 对比。
- **回归验证**（`fixtures.verify` 命令 + 「回归」面板）：批量现算 12 个 fixture，返回每个 fixture 的阶段变化（`+stage` 新增 / `-stage` 移除 / hash 变化）。当前仓库实测 12/12 有变化、0 失败——因为并行工作线改动了 pipeline（新增 derivation/scenario/flow-plan 阶段），verify 如实反映了相对冻结基线的演进。
- **回归聚合与跨次对比**：面板分「按阶段 / 按 fixture」两栏。按阶段聚合按影响面排序（实测 compile 12/12、composition 11/12、flow-plan 11/12、coverage 10/12），带占比条与 fixture 快捷跳转；验证结果写入 localStorage，关面板或刷新后仍显示「验证于 …」，并提示「结果是上次验证的」；再次验证显示「相比上次验证：修复 / 新增变化 / 仍有变化」。「复制摘要」输出可直接贴 PR 的 markdown（`fixture 回归：12 条，12 条有变化，0 条失败` + 每个阶段的影响面）；命令面板执行 `fixtures.verify` 也在横幅报总数/变化/失败。聚合 / 跨次对比 / 摘要抽到 `debug-core` 的 `regression.ts`，4 条单测。
- **分条验证（进度/取消/子集）**：回归面板改为逐条调用 `fixtures.verifyOne`（命令表新增，与 agent 共用），跑完一条就更新聚合与 fixture 表；带进度条、当前 fixture、耗时与「取消」。可勾选 fixture 只跑子集（实测选中 2 条 → 「范围 子集 2/12」、不写上次记录），全部跑完才持久化并做跨次对比。队列逻辑抽到 `lib/verify-queue.ts`，3 条单测覆盖取消、累计回调、空入口。
- **运行诊断**（`/api/runs/:id/diagnosis` + 侧栏「诊断」）：汇总 failed-stage / 跳过（按 reason 合并）/ 重试修复 / compile issues / 缺 compile 产物 / 编辑次数 / 最慢阶段，按严重度排序，可复制结论并跳到对应阶段；fixture 来源同样可用。状态与阶段按当前代码现算，所以历史上标 failed 的运行可能显示 `status: completed`（问题已被当前代码修好）。纯逻辑在 `debug-core/diagnosis.ts`，7 条单测。
- **编辑审计**（`/api/runs/:id/edits` + 侧栏「编辑」）：列出整个 run 的每次编辑（时间、阶段、hash 前后、影响阶段）；影响阶段来自编辑前后 hash 快照（实测一次改 knowledge 影响 6 个阶段），旧记录没有快照时明确提示；可展开 before/after 产物 diff 并跳阶段。快照在 `persist` 时写入 `edit-history.json`，映射逻辑在 `debug-core/edits.ts`，2 条单测。
- **跨进程写锁**：编辑 / 撤销 / 回滚在 `runExclusive` 之外再套 `withRunLock`（`ai-runs/<id>/.lock`，owner.json 记录 pid 与时间；10 分钟过期接管，默认等 5 秒后报错），避免另一个调试器或脚本同时写同一 run。4 条单测覆盖并发、抛错释放、过期接管、非法 id。
- **UI 冒烟进仓**：`pnpm test:debugger-ui` 自动起一个 3459 端口的服务，跑只读链路（深链、诊断、编辑入口、产物图、⌘K、fixture 只读、交互填写、pageerror），10 项断言全过；`pnpm test:debugger` 跑纯逻辑测试。也可 `DEBUGGER_URL=…` 复用已开服务。
- **列表自动刷新**：页面可见时每 8 秒重拉运行列表（实测离线新建一条 run 后 8 秒内 101 → 102 条），切到后台不轮询；配合「刷新」按钮形成手动/自动两层。
- **路由级测试**：直接调用 `handleRequest` 覆盖诊断（run/fixture 两种来源）、fixture 编辑记录为空、非法 runId 400；组合逻辑（source 选择 + 历史拼装）不再只靠手验。
- **上手文档**：新增 `docs/debugger-quickstart.md`（5 分钟 + 查失败 / 改产物 / 跑回归三个剧本 + agent curl + 快捷键 + 自测命令）。
- **任意产物对比**：伪阶段「产物对比」两侧各选 run + 阶段（默认 compile ↔ compile），走 `artifact.diff` 做叶子级 diff；实测两条 run 的 compile 比出 4 处变化（artifactHash、artifactId 等），A/B 的 run/stage 与 hash 在标题区可见。
- **画布缩放/平移**：⌘/Ctrl+滚轮以光标为锚点缩放（实测 100% → 125% → 138%），Alt+拖动 / 中键拖动平移，适应按钮复位；锚点换算抽到 `lib/viewport.ts`，3 条单测。时间轴支持 1x / 2x / 4x 横向缩放（2x 时轨道区宽 200%，可横向滚动，标签列 sticky）。
- **多标签关闭**：2 → 1 标签正常。
- **并排对比**：两条运行的 compile 左右同屏播放，左侧播放头驱动右侧 seek（可关同步）；实测拖动左侧到 50%，两侧时钟一致（0:47 / 0:47），时间轴各按自身时长渲染。
- **字段级编辑**：knowledge-pack 的「问题意图 / 内容类型」为枚举下拉、「结论」为输入框，source-bundle 的「问题」为输入框；字段改动同步到下方 JSON 文本，保存/撤销走同一事务链路（实测保存后 hash 变化、撤销后恢复原 hash）。
- **对比锚点（pin）**：阶段头可钉住当前产物，顶部「钉住」栏显示 `stageId #hash`；改产物后点 pin 与当前阶段做叶子级 diff（实测 `conclusion.answer` 的 before/after 正确），× 取消钉住。pins 存 localStorage（上限 20），刷新后保留。
- **字段级编辑（数组通配）**：`claims[].verification` / `claims[].confidence` 按数组项生成下拉（显示 `claims[0].verification` 等实际路径），改动同步到 JSON 文本。
- **编辑历史**：编辑过的阶段显示「编辑历史（N）」，列出每次编辑的时间与 hash 前后，可回滚到任意一次之前；实测回滚到第一条之前恢复原始 hash。
- **编辑改动预览**：编辑态实时显示与原始产物的叶子级 diff（path、before/after），改「结论」立即出现「改动预览（1 处）」。
- **产物与调用跳转**：输入产物 summary 与模型调用卡片都有「打开阶段」按钮（direction → content-model 实测跳转）；URL hash 的外部变化（浏览器前进/后退、手改 hash）会反向驱动会话。
- **交互调试**：compile 画布上的 reveal/choice/fill 等交互可直接点击/输入/提交，最近 3 次交互结果显示在控制条下方（如 `ii-...-fill fill 错误 10`）。修复了暂停时每帧重绘导致输入框/提交按钮被重建、无法输入的问题（暂停只更新控件，交互后手动刷新画布与 overlay）。
- **交互面板**：compile inspector 的「交互（N）」tab 列出全部交互（reveal / choice / fill / match / drag / text / slider）及实时状态；「定位」跳到 pauseAt / freezeAt（实测 fill 行跳到 1:19），「触发节点」选中触发节点或滑杆目标节点，点 id 展开 payload（answers / pauseAt 可见），「重置交互」用同一份 playable 重建引擎并回到原时刻（状态回「空 · 未提交」、最近提交清空、时钟保持）。行状态计算抽到 `debug-core` 的 `interactionRows`，7 条单测。
- **编辑后下游摘要**：保存编辑后对比前后 `stageRuns` 的 hash，横幅显示「产物已保存（hash）· 下游变化 N 个：content-model / direction / composition / compile」（实测改 knowledge 的结论出现 4 个阶段变化）；compile 失败或下游现算失败时转为错误横幅。快照对比抽到 `debug-core` 的 `stageSnapshots` / `diffStageSnapshots`，5 条单测。
- **编辑历史差异**：每条编辑记录可展开「差异」，用编辑前后的 contentHash 直接读两份产物做叶子级 diff（实测改结论后显示 `conclusion.answer` 的 before/after），与「回滚到此条之前」并列。
- **重跑血缘**：`RunMetaView.parentRunId` 贯通到侧栏「运行信息」；重跑/重调产生的运行显示「来源运行 + 并排对比」，实测点开来源运行直接进入并排对比且左侧选中来源 run。来源 run 即使没有 playable、不在运行列表里，也会作为对比选项补进下拉。
- **运行列表分组**：按问题聚合（91 条 run → 43 组），组头显示问题与次数，组内按时间倒序，减少同一问题多次运行时的导航噪音。
- **回归导航**：回归面板的 runId 与变化阶段可点击，直接切到 fixture 来源并打开对应阶段。

**未覆盖**：多标签各自独立数据缓存、visualizer 插件化（时间轴/overlay）、FixtureSource 的写操作（按设计不存在）、A/B/C 多锚点（当前只有二栏并排；pin 也只与当前阶段做二方对比）、字段级编辑仍缺嵌套对象与批量 patch、交互面板是 500ms 轮询（runtime 没有交互状态订阅）、回归验证是客户端串行请求（没有服务端任务队列，刷新页面会丢掉进行中的验证）、编辑审计从本次改动起才记录 hash 快照（更早的记录只有 hash 前后）。

### 6.4 工时（一人）

| 阶段 | 天 |
|---|---|
| P0 | 1 |
| P1 | 2–3 |
| P2 | 2 |
| P3 | 3–4 |
| P4 | 1–2 |
| 合计 | 9–12 |

---

## 7. 风险与对策

| 风险 | 对策 |
|---|---|
| 重写丢失交互细节（hover 联动、scrubbing、500ms 刷新、sticky、防抖） | 6.2 矩阵逐项验收；P0 先把交互规格写进验收表 |
| 纯逻辑移植引入回归 | 先迁移测试再迁移代码；trace 输出做快照对比 |
| 过度设计（多标签/调试脚本用不上） | 架构支持 + 最小实现：第一版只做单标签 shell；命令注册表先只接内置命令 |
| 阶段划分期间旧调试器不可用 | 尚未启用，无成本；保留旧版分支直到 P3 通过 |
| adapter 前后端同构漂移 | adapter 只放纯函数与 schema，禁止 import 服务端/node 模块；加 import 边界测试 |
| 图构建性能（大 run 上百节点） | 图只从 manifest 构建（不读 payload）；`listRuns` 不带图，打开 run 才构图；图缓存在 source 内 |
| 事件流状态一致 | 事件附带 `seq`，前端断线用 `since` 补拉；`artifact` 事件只带图节点（不含 payload），详情按需读 |
| 多开调试器并发写同一 run | 编辑事务用 `withRunLock` 的 `ai-runs/<id>/.lock`（mkdir 原子占锁、owner.json、10 分钟过期接管、5 秒等待上限）；并发写会明确报「另一个进程正在编辑」 |

---

## 8. 待定决策

| # | 问题 | 选项 | 倾向 |
|---|---|---|---|
| Q1 | 数据请求库 | 手写 useQuery / TanStack Query | 先手写，P3 结束评估 |
| Q2 | 会话持久化 | 内存 / localStorage / 文件 | 内存 + URL；多标签需要刷新保留时再存 localStorage |
| Q3 | 字段编辑协议 | JSON Patch / 自定义 set 操作 | JSON Patch（标准、可审计） |
| Q4 | visualizer 是否支持异步加载 | 静态 import / lazy | 静态（数量少），新增可视化器多起来再 lazy |
| Q5 | 调试脚本的载体 | 前端录制 / 服务端日志 / 两者 | 服务端事件日志 + 前端导出，避免双份实现 |
| Q6 | 旧调试器的保留方式 | 同分支并行 / 独立分支 | 独立分支，P3 通过后删除 |

---

## 9. 明确不做的扩展（决策记录）

以下扩展在需求清单里，但评估后不做，避免没有消费者的抽象或显著复杂化：

| 扩展 | 不做的原因 |
|---|---|
| visualizer 插件化（E3/E11） | 目前只有 compile 一个可视化器；等第二个（电路图/几何图）出现再抽象，避免空接口 |
| 多标签各自数据缓存 | 服务端 60s 会话缓存已覆盖切换场景；前端缓存需要失效逻辑，收益/复杂度不划算 |
| A/B/C 多锚点 | 二栏并排覆盖主要对比场景；三方及以上是罕见需求 |
| 批量 patch（E4） | 一次改多阶段再统一验证的场景罕见，事务语义会显著复杂化 edit-payload |

## 10. 与系统的边界

调试器可以做：

- 读任意 artifact、构建图、执行 dry-run、写 ai-runs、冻结 fixture
- 重调模型（消耗 token，必须显式确认）
- 重算确定性阶段

调试器不做（保持系统边界）：

- 修改 pipeline 的阶段实现或合同
- 修改 runtime/renderer 渲染行为
- 写 `tests/fixtures` 以外的测试目录
- 自动合并/发布（只做门禁模拟，不执行发布）
