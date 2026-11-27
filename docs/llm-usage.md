# 真实 LLM 使用（Agent）

> 先跑 `pnpm llm:check`。不要只看 `.env`：没有 `.env` 通常也能调用真实模型。

## 1. 两条通道

`scripts/lib/llm.ts` 的 `createRuntimeModels()` 按以下顺序选择：

| 条件 | provider | 凭据 | 默认端点 |
|---|---|---|---|
| `ANIANY_PROVIDER=openrouter` | OpenRouter | `OPENROUTER_API_KEY`，否则本地 `auth.json` 的 `openrouter` | `https://openrouter.ai/api/v1` |
| 设置了 `ANIANY_API_KEY` | OpenAI 兼容 | `ANIANY_API_KEY` | `https://api.openai.com/v1` |
| 未设置上述两项 | OpenCode Go | `OPENCODE_GO_API_KEY`，否则本地 `auth.json` 的 `opencode-go` | `https://opencode.ai/zen/go/v1` |

OpenRouter 默认文本模型是 `deepseek/deepseek-v4.1-flash`，可用 `OPENROUTER_MODEL` 覆盖。

本地 auth 读取顺序：

```text
$XDG_DATA_HOME/opencode/auth.json
~/.local/share/opencode/auth.json
~/.config/opencode/auth.json
```

结构（key 只是占位）：

```json
{
  "opencode-go": {
    "type": "api",
    "key": "<your-key>"
  }
}
```

只有 `packages/models/src/opencode-go.ts` 读这份文件；阶段和客户端不直接读。

## 2. 先用 5 秒确认

```bash
pnpm llm:check
```

输出示例：

```text
provider: opencode-go
baseURL: https://opencode.ai/zen/go/v1
model: deepseek-v4.1-flash
auth: ~/.local/share/opencode/auth.json
```

不会打印 key。确认能真正请求：

```bash
pnpm llm:check --ping
```

成功时最后一行类似：

```text
ping: pong · opencode-go/deepseek-v4.1-flash
```

`--ping` 会真实消耗一次很小的模型调用。

切 OpenRouter：

```bash
ANIANY_PROVIDER=openrouter pnpm llm:check --ping
```

它会优先读 `auth.json` 的 `openrouter` 条目，也可以用 `OPENROUTER_API_KEY`。

## 3. 常用入口

| 命令 | 走什么 | 说明 |
|---|---|---|
| `pnpm answer "什么是 Rust 所有权？"` | `source → knowledge → answer` | 只出文本回答，不编译动画 |
| `pnpm answer --document=article.md` | 同上，mode=summarize | 单文档总结，带引用 |
| `pnpm generate "解方程 2x + 3 = 7"` | lesson workflow | 生成单集动画；默认 `lesson-script + staging` |
| `pnpm generate --staging=legacy "…"` | lesson workflow | 回滚旧 `direction + composition` |
| `pnpm generate --no-explanation-units "…"` | lesson workflow | 关闭默认的 explanationUnits；计算/求解题与选择题本就自动跳过；播放器取消勾选同效 |
| `pnpm director:flow:legacy` | A1-S → A2 → Compile → render | 实验流程；输出到 `ai-runs/`，不是生产入口 |
| `pnpm generate --document=article.md --mode=lesson` | lesson workflow | 单文档生成单集 |
| `pnpm generate --document=article.md --presentation=visual` | lesson workflow | 默认 summarize 但强制视觉 |
| `pnpm eval:answers` | answer workflow | 跑 `scripts/eval/answer-questions.json`，带自动检查 |
| `pnpm eval` | lesson workflow | 跑 `scripts/eval/questions.json`，生成评测报告 |
| `pnpm inspect <runId>` | 复用模型产物现算 | 查看阶段产物 / 溯源 |
| `pnpm audit-visuals <runId>` | 复用模型产物现算 | 检查画面必要性信号 |
| `pnpm review:visual <runId...>` | 现算 + 渲染 + 可选 VisionModel | 视觉评审；默认只出帧，`--score` 才调模型 |

参数两种写法都支持：

```bash
--mode lesson
--mode=lesson
--document article.md
--document=article.md
```

## 3.1 视觉评审

```bash
pnpm review:visual <runId...> --fixtures --out /tmp/visual-review
pnpm review:visual <runId...> --fixtures --audit   # 文本模型审布局结构
pnpm review:visual <runId...> --fixtures --score   # 识图模型看帧
```

- 默认只渲染帧和生成 `report.md/json`，不调用模型；
- `--audit` 用已配置的 ChatModel 审结构描述：节点类型 / 区域 / 所属 beat / 内部 parts / 文本 / 旁白 / 本拍显隐 / 累计可见 / spotlight；
- `--score` 才把每帧交给 `VisionModel`，按锚点 / 焦点 / 参考层 / 复读 / 遮挡 rubric 评分；
- `--score` 优先用 `ANIANY_API_KEY` + `ANIANY_VISION_MODEL`（OpenAI 兼容）；没有时自动读本地 OpenCode auth 的 `openrouter` provider；
- OpenRouter 识图默认用免费模型 `nvidia/nemotron-3.5-super-vl:free`（free 模型有每日请求上限），可用 `OPENROUTER_VISION_MODEL` 或 `ANIANY_VISION_MODEL` 覆盖；
- 识图请求默认 `max_tokens=4000`，避免 OpenRouter 按最大上下文预留额度；
- 只读运行，不进入阶段 DAG，不写 run；
- 两条路都没有识图能力时跳过评分。

这条链路回答的是“画面看起来是否清楚”，不替代像素基线，也不作为自动发布门禁。

## 4. Agent 判断流程

1. 先跑 `pnpm llm:check`。
2. 如果 provider 正常，直接用上面的入口；**不要因为有 `.env.example` 但没有 `.env` 就判断不能调用**。
3. 如果报 `未找到 OpenCode 本地 auth.json`：
   - 让用户执行 `opencode /connect` 连接 OpenCode Go；或
   - 设置 `OPENCODE_GO_API_KEY`；或
   - 设置 `ANIANY_API_KEY` 走 OpenAI 兼容端点。
4. 不要伪造 key，不要把 key 写进 `.env`、代码、日志或提交。
5. 单元测试用 `ScriptedChatModel`，不要访问真实模型；真实模型只用于 smoke / eval。
6. 真实评测会花时间和额度；没有明确要求时只跑单题或 `--ping`，不要默认跑完整 eval。

## 5. 代码里怎么接

装配入口：

- `scripts/lib/llm.ts`：唯一选择 provider 的地方，返回 `RuntimeModels`。
- `packages/models/src/opencode-go.ts`：解析 OpenCode 本地 auth。
- `packages/models/src/ai-sdk.ts`：把 provider 适配成 `ChatModel`。
- `scripts/run.ts` / `scripts/answer.ts` / `scripts/lib/generate-playable.ts` / `scripts/eval*.ts`：入口装配。

阶段侧：

- 阶段只接收 `ChatModel` / `VisionModel` 能力，不读 `process.env`、不读 `auth.json`。
- 新增模型调用时，在 `RuntimeModels` 上增加字段，在 `createRuntimeModels()` 里装配，再经 workflow 注入。
- model 阶段要提供 `promptVersion`；改 prompt 行为时升 `implementationVersion`，必要时更新 `cacheExtras`。
- 透传 `ctx.signal`，模型失败走阶段声明的重试 / 降级，不在阶段里偷偷切 provider。

## 6. 环境变量

| 变量 | 作用 |
|---|---|
| `ANIANY_API_KEY` | 设置后走 OpenAI 兼容通道 |
| `ANIANY_PROVIDER=openrouter` | 显式走 OpenRouter 文本通道（优先于 `ANIANY_API_KEY`） |
| `ANIANY_BASE_URL` | OpenAI 兼容端点，默认 `https://api.openai.com/v1` |
| `ANIANY_MODEL` | OpenAI 兼容文本模型，默认 `gpt-4o` |
| `OPENROUTER_API_KEY` | OpenRouter key；不填则读本地 auth 的 `openrouter` |
| `OPENROUTER_BASE_URL` | OpenRouter 端点，默认 `https://openrouter.ai/api/v1` |
| `OPENROUTER_MODEL` | OpenRouter 文本模型，默认 `deepseek/deepseek-v4.1-flash` |
| `ANIANY_VISION_MODEL` | 识图模型；不填则跳过识图 |
| `ANIANY_FIGURE_MODEL` | 图规划模型；不填则复用文本模型 |
| `ANIANY_SCENARIO_THINKING=disabled` | 关闭情景面板思考（实验用） |
| `OPENCODE_GO_API_KEY` | OpenCode Go key；设置后不读 auth.json |
| `OPENCODE_GO_BASE_URL` | OpenCode Go 端点 |
| `OPENCODE_GO_MODEL` | OpenCode Go 模型，默认 `deepseek-v4.1-flash` |
| `OPENCODE_SESSION_ID` | 请求头里的会话 id；缺省自动生成 |
| `ANIANY_MAX_TOKENS` | 单次运行 token 预算 |
| `ANIANY_KEEP_VERSIONS` | 保留的发布版本数，默认 3 |

## 7. 常见错误

| 现象 | 处理 |
|---|---|
| `未找到 OpenCode 本地 auth.json` | `opencode /connect`，或设置 `OPENCODE_GO_API_KEY` |
| 设置了 `ANIANY_API_KEY` 但 401 / 403 | 检查 key 与 baseURL；或 unset 后走 OpenCode Go |
| `AI SDK 请求超时` | provider 或网络慢；重试或换模型 |
| `--offline` 也提示模型错误 | `--offline` 用脚本化模型，不走真实 LLM |
| 单元测试卡住或产生网络请求 | 测试里应使用 `ScriptedChatModel`，检查是否误用了 `createRuntimeModels` |

## 8. 不要做

- 不要在阶段、组件、renderer 里直接读 env 或创建 provider。
- 不要在日志、错误信息、提交里出现 key。
- 不要把 `.env` 当成唯一配置来源；OpenCode Go 默认走本地 auth。
- 不要在真实模型失败时静默退回离线结果并当成成功。
