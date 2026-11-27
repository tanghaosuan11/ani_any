# AniAny

把一个问题、文档或图片，变成可回放的结构化讲解动画。

AniAny 不是自由画布，也不是视频编辑器。它把「讲解内容」和「视觉表达」拆成两套合同：LLM 负责理解、组织和规划，确定性的编译器负责测量、布局、校验和打包。同一个 `playable` 在任何时候播放，画面和交互都应该一致。

当前是 V2 实现：默认创作链路为 `lesson-script → staging → compile`，旧的 `direction → composition` 保留为 `--staging=legacy` 回滚路径。

## 它适合做什么

- 把一道题、一个知识点或一篇文章生成一集带旁白、字幕、图形和交互的讲解动画
- 在 Web 播放器里逐幕查看、拖动进度、切换章节、全屏播放
- 在调试器里查看每个阶段的产物、诊断、重跑、编辑和对比
- 复用同一套运行时，在 Web 和移动端 WebView / Skia 上播放
- 为生成的课程配音，并按 `runId` 管理音频生命周期

它不负责：

- 通用视频剪辑、时间线合成、导出 MP4
- 开放式画布编辑
- 多用户账号、权限、云端发布
- 让 LLM 直接输出最终像素或 DOM

## 快速开始

要求：

| 依赖 | 说明 |
|---|---|
| Node.js | 24+（仓库当前在 Node 24 上开发） |
| pnpm | 12+ |
| ffmpeg / ffprobe | 生成语音音轨、测量音频时长 |
| Python 3 + edge-tts | 可选；没有腾讯云 TTS 时用它做本地语音 |
| 腾讯云语音合成 | 可选；AI 课的正式配音链路 |

```bash
pnpm install

# 如果没有 .env，复制一份；按需填模型 / TTS 配置
cp .env.example .env

# 先确认模型通道可用
pnpm llm:check

# 启动播放器演示页
pnpm dev
```

打开 <http://127.0.0.1:5173>。

播放器里可以：

- 直接选内置案例；
- 在「AI 生成」里输入题目或上传 Markdown / 文本文档；
- 打开「AI 历史」，回放已经生成的 `ai-runs/<runId>/`；
- 生成或打开课程后，等待后台语音补上，或者直接在历史里听已缓存的音轨。

> AI 生成和历史接口是 Vite dev server 的本地接口。`pnpm build` 出来的纯静态播放器不包含生成后端。

## 三条使用路径

### 1. Web 播放器 + AI 生成

```bash
pnpm dev
```

- `apps/player-web`：播放器、案例列表、AI 生成、AI 历史、语音状态。
- 生成接口：`POST /api/generate`，流式返回 `preview` → `final`。
- 历史接口：`GET /api/runs`、`GET /api/runs/playable`、`GET /api/runs/audio`。
- 音频接口：`GET /media/audio/<runId>/<narrationHash>.mp3`。

### 2. CLI 生成

```bash
pnpm generate "解方程 2x + 3 = 7"
pnpm generate --offline "解方程 2x + 3 = 7"   # 不调用真实模型
pnpm answer "什么是机会成本？"                  # 只出文本回答
```

每次运行都会写入 `ai-runs/<runId>/`：

```text
meta.json          运行标识、模型、领域、耗时、状态
playable.json      编译产物
runs/              PipelineRunManifest
artifacts/         各阶段内容寻址产物
timing.json        生成耗时与模型调用明细
audio/             AI 课语音（按旁白时间轴缓存）
```

### 3. 调试器

```bash
pnpm debugger   # http://127.0.0.1:3456
```

调试器用来回答：

- 这条运行为什么坏？
- 我改的东西影响了哪些阶段？
- 这次改动有没有回归？

它可以按阶段查看产物、看诊断、编辑产物后 dry-run、从某个阶段重跑、对比两次运行、跑冻结 fixture 回归。入口见 [`docs/debugger-quickstart.md`](docs/debugger-quickstart.md)。

## 音频

内置案例和移动端 fixture 的音轨是构建期资源：

```bash
pnpm tts:check "这是一段腾讯云语音合成测试。"
pnpm mobile:audio
```

`pnpm mobile:audio` 会读取 `demoPlayables` 和移动端 fixture，按句合成、缓存、拼轨，并更新：

- `assets/audio/lessons/*.mp3`
- `apps/player-web/src/lesson-audio.ts`
- `apps/player-mobile/src/fixtures/audio.ts`

AI 生成的课程不使用静态表。final 发布后，音频在后台写入：

```text
ai-runs/<runId>/audio/
  <narrationHash>.mp3
  <narrationHash>.json
  sentences/<voice>/<sentenceHash>.mp3
```

- 同一 run、同一旁白、同音色：直接播放，不重复调 TTS。
- 新 run：重新生成；run 是音频的生命周期边界。
- `pnpm prune-runs --delete` 删除整个 run 目录时，音频一起删除。
- 播放器没有音轨时保持静音，不会复用上一节的音轨。

配置与常见错误见 [`docs/tts-usage.md`](docs/tts-usage.md)。

## 架构

```text
问题 / 文档 / 图片
        │
        ▼
     source ──▶ knowledge ──▶ derivation
        │            │             │
        └────────────┴─────────────┴──▶ content-model
                                            │
                    ┌───────────────────────┼───────────────────────┐
                    ▼                       ▼                       ▼
              lesson-script            figure-plan            flow-plan / scenario
                    │                       ▼                       ▼
                    │                figure-material     flow-material / scenario-material
                    └───────────────────────┼───────────────────────┘
                                            ▼
                                         staging
                                            ▼
                                         compile
                                            ▼
                                         playable
                               ┌────────────┴────────────┐
                               ▼                         ▼
                        renderer-web             Skia / WebView
```

`figure-plan` / `flow-plan` / `scenario` 都依赖 `content-model`；`flow-plan` 和 `scenario` 可选读取 `lesson-script`。三类 material 都是可选的，缺失时 staging 退回其它表达。

两条执行半区：

| | 模型阶段（model） | 求值阶段（pure） |
|---|---|---|
| 阶段 | source / knowledge / derivation / figure-plan / flow-plan / scenario | content-model / lesson-script / figure-material / flow-material / scenario-material / staging / compile |
| 性质 | 非确定，可能错 | 确定性，可复现 |
| 保证 | provenance、审计、重放 | content-hash 缓存、fingerprint |
| 失败 | 有界修复、显式不确定性 | 分级诊断 |

关键边界：

- **阶段只见合同，不见实现。** 下游消费版本化 Artifact，不消费上游对象。
- **Lesson Script 是讲解顺序和旁白的唯一权威。** 它不持有 Scene、能力或视觉词汇。
- **Scene Staging 是视觉决策中心。** Scene 边界、视觉语法、对象生命周期、组件绑定和交互降级都在这里。
- **Compile 只负责测量、布局、校验和打包。** 它不静默改变视觉方案。
- **Runtime / Renderer 只负责播放。** 不重新理解内容。

术语：

| 术语 | 含义 |
|---|---|
| `playable` | 运行时可播放的文档：场景、时间轴、字幕、交互、UI |
| Artifact | 阶段输出的不可变、版本化、内容寻址产物 |
| `runId` | 一次生成的本地目录身份，对应 `ai-runs/<runId>/` |
| Lesson Script | 有序 Beat、教学意图、旁白 |
| Scene Staging | 把 Lesson Script + Material 变成 SceneRepresentation |
| Capability / Visual Environment | 当前渲染器、组件和平台可用能力 |
| Domain Pack | 领域组件、布局策略、校验规则 |

更完整的合同见 [`docs/v2-contracts-spec.md`](docs/v2-contracts-spec.md)；Scene Staging 的决策见 [`docs/decisions/0005-scene-staging-center.md`](docs/decisions/0005-scene-staging-center.md)。

## 仓库结构

```text
apps/
  player-web/        Web 播放器 + AI 生成/历史本地接口
  player-mobile/     Expo 移动端（WebView embed / Skia 两种渲染器）
  debugger/          阶段调试器
  component-editor/  组件预览与编辑

packages/
  contracts/         合同、Schema、协议函数
  core/              设计令牌、文本测量、矩阵
  pipeline/          阶段编排、Artifact / Run / Cache 存储
  models/            模型适配（OpenAI 兼容 / OpenRouter / OpenCode Go）
  horizontal/        横向检查
  figures/           图 IR、布局、约束求解、运动学
  runtime/           播放引擎、逐帧计划、主题
  engine/            compile
  components/        组件实现
  authoring/         创作阶段、Lesson Script、Staging、图规划
  renderer-web/      Web 渲染器
  domains/           领域包
  workflow/          装配 DAG
  debug-contracts/   调试器合同
  debug-core/        调试器核心逻辑

scripts/             CLI、生成、评测、音频、调试器入口
docs/                合同、决策、使用说明
ai-runs/             本地生成记录（gitignore）
.cache/              本地缓存（gitignore）
```

依赖方向严格单向，边界由 [`tests/dependency-boundaries.test.ts`](tests/dependency-boundaries.test.ts) 和 ESLint 强制。`player-web` 只依赖 `contracts`、`renderer-web`、`runtime`（外加 `katex` 渲染公式），不会把创作阶段带进播放器。

## 常用命令

| 命令 | 作用 |
|---|---|
| `pnpm dev` | 启动 Web 播放器（5173） |
| `pnpm generate "题目"` | CLI 生成一集讲解动画 |
| `pnpm answer "问题"` | 只生成文本回答 |
| `pnpm debugger` | 启动阶段调试器（3456） |
| `pnpm mobile` | 启动 Expo 移动端 |
| `pnpm webview:embed` | 生成移动端内嵌 WebView 单文件产物 |
| `pnpm mobile:audio` | 生成内置/移动端静态音轨 |
| `pnpm tts:check "..."` | 验证腾讯云 TTS |
| `pnpm inspect <runId>` | 查看运行产物 |
| `pnpm audit-visuals <runId>` | 审计画面必要性 |
| `pnpm review:visual <runId>` | 渲染帧并生成视觉评审报告 |
| `pnpm prune-runs --delete` | 清理旧 run（音频随 run 删除） |
| `pnpm typecheck` | 全仓库类型检查 |
| `pnpm lint` | ESLint |
| `pnpm test` | Vitest |
| `pnpm build` | 构建 Web 播放器 |

语音相关配置：

```dotenv
TTS_PROVIDER=tencent
TENCENT_TTS_SECRET_ID=
TENCENT_TTS_SECRET_KEY=
TENCENT_TTS_REGION=ap-guangzhou
TENCENT_TTS_VOICE_TYPE=101026
```

不填 `TTS_PROVIDER` 时，有腾讯密钥就走腾讯，否则回退 `edge-tts`。密钥只放在 `.env`，不要提交。

## 测试与质量

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```

视觉相关：

```bash
pnpm design-check
pnpm visual
pnpm audit-visuals <runId>
pnpm review:visual <runId> --fixtures --out /tmp/visual-review
```

- `pnpm visual` 是截图/像素基线，默认不在普通改动里跑；涉及布局、渲染、主题时再跑并更新基线。
- `pnpm review:visual` 默认只渲染帧和报告，`--score` 才调用识图模型。
- 视觉审计和评分是报告，不是发布门禁。

## 数据与确定性

- `ai-runs/` 是本地备份和回放来源，已在 `.gitignore`。
- `.cache/` 放内置音轨的 TTS 句子缓存、临时音频等，已在 `.gitignore`；AI 课的句子缓存跟着 `ai-runs/<runId>/` 走。
- `dist/`、`tests/visual/__output__/` 是生成物，不提交。
- 模型阶段的结果会落 Artifact；同一 Artifact + 当前代码可以现算复现。
- 编译阶段使用内容哈希和 fingerprint，缓存命中即复用。
- 同一问题重新生成，模型输出可能不同；这是模型阶段的正常行为。需要「同一个视频」时，以 `runId` / `narrationHash` 为准复用音频。

## 文档入口

| 文档 | 内容 |
|---|---|
| [`docs/v2-contracts-spec.md`](docs/v2-contracts-spec.md) | V2 合同基线、阶段边界、失败语义 |
| [`docs/decisions/0005-scene-staging-center.md`](docs/decisions/0005-scene-staging-center.md) | Scene Staging 成为视觉决策中心 |
| [`docs/llm-usage.md`](docs/llm-usage.md) | 模型 provider、环境变量、真实调用 |
| [`docs/tts-usage.md`](docs/tts-usage.md) | 腾讯云 TTS、音轨生成、AI 音频缓存 |
| [`docs/debugger-quickstart.md`](docs/debugger-quickstart.md) | 调试器 5 分钟上手 |
| [`docs/debugger-workbench.md`](docs/debugger-workbench.md) | 调试器工作台 |
| [`docs/design-system.md`](docs/design-system.md) | Tokens、设计规则、视觉检查 |
| [`docs/code-style.md`](docs/code-style.md) | 注释、测试命名、存量处理 |

模块设计：

```text
docs/canvas-camera/   画布与相机
docs/components/      组件设计
docs/direction/       旧导演链路参考
docs/domains/         领域包
docs/ir/              中间表示
docs/layout/          布局
docs/lesson-forms/    课程形态
```

## 开发约定

先读：

- [`docs/code-style.md`](docs/code-style.md)
- [`docs/v2-contracts-spec.md`](docs/v2-contracts-spec.md)

基本规则：

- 最小、可验证的改动；不顺手重构无关代码。
- 一个逻辑改动一个提交，提交前跑 `typecheck`、`lint`、`test`；改演示应用加跑 `build`。
- 不提交 `.env`、密钥、`ai-runs/`、`dist/`、测试截图输出。
- 合同和代码不一致时，先改合同或补 ADR，不要让两套说法并存。
- 新注释只写不变量、非显然取舍和外部世界的坑。

## 已知限制

- **本地优先**：AI 生成、历史、调试器依赖本地 dev server；没有生产后端、账号或权限。
- **移动端是切片**：默认 WebView 渲染器负责画面，Skia 是可切换的 A/B 渲染器；AI 动态音频目前只在 Web 播放器接通。
- **CLI 音频是懒生成**：`pnpm generate` 写出的 run 第一次在 AI 历史打开时才生成语音；网页 AI 生成才会在 final 后主动补。
- **语音失败不阻塞课程**：失败时保持静音，重新选中该 run 会再试；没有单独的「重试语音」按钮。
- **视觉质量仍在整治**：截图基线、视觉审计和评审不是自动发布门禁。
- **LLM 输出非确定**：同一问题可能得到不同课程；确定性保证的是「同一产物编译/播放一致」，不是「同一问题每次内容一致」。
- **许可证**：MIT，见 [`LICENSE`](LICENSE)。
