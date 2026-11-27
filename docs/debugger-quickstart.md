# Debugger 上手（5 分钟）

调试器用来回答三个问题：**这条运行为什么坏 / 我改的东西影响了什么 / 这次改动有没有回归**。

## 启动

```bash
pnpm debugger          # http://127.0.0.1:3456
pnpm generate "题目"    # 另开一个终端跑一条真实运行
```

- 只读 `ai-runs/`；打开运行时会按当前代码现算，失败回退磁盘，并在页面顶部标明。
- 侧栏左上角 `runs` / `fixture` 切换来源；fixture 是冻结的回归样本，**只读**。
- 页面状态全在 URL 里：`#run=…&stage=…&node=…&panel=…&t=…`，可以直接贴给别人。

## 界面地图

| 区域 | 内容 |
|---|---|
| 左栏 | 运行列表（按问题分组）、阶段列表、备注、运行信息、刷新/重算/冻结 |
| 中间 | 阶段可视化；compile 是播放器 + 节点表 + 时间轴；其他阶段是结构化产物视图 |
| 右栏 | 阶段检查器：节点/诊断/交互/输入/模型 |
| 伪阶段 | 诊断、编辑、模型调用、产物对比、对比、产物图 |

## 三个常用剧本

### 1. 查一条失败的运行

1. 左侧点「失败」过滤 → 打开运行；
2. 打开伪阶段 **诊断**：失败阶段与原因、跳过原因、重试/修复、compile 诊断、最慢阶段都在一页；
3. 点「打开阶段」看失败产物；右栏「输入」可追到上游产物；
4. 模型阶段可以用阶段头的「重调模型」；确定性阶段用「从该阶段重跑」（新开一条运行，带来源 link）。

### 2. 改一处产物，看影响

1. 打开模型阶段（source / knowledge / derivation / figure-plan / scenario / flow-plan）；
2. 「编辑产物」：字段编辑器或整段 JSON，编辑态实时显示改动预览；
3. 「保存」= dry-run 通过才落盘；横幅会报**下游哪些阶段变了**，以及 compile 是否失败；
4. 想去掉这次编辑：「撤销上次编辑」或「编辑历史」里回滚到某条之前；
5. 想对比前后：历史里点「差异」；想和改之前整体比：阶段头「钉住」，再点顶部 pin 做产物 diff；
6. 伪阶段 **编辑** 汇总这个 run 的所有编辑与它们影响的阶段（旧记录可能没有快照）。

### 3. 跑回归，判断有没有改坏

1. 侧栏点「回归」→「运行全部」（分条执行，可看进度、可取消）；
2. 只看自己关心的样本：展开「选择 fixture」勾选，点「运行选中」；
3. 结果默认按**阶段**聚合（谁影响了多少个 fixture），可切「按 fixture」；
4. 和上次验证比：有「修复 / 新增变化 / 仍有变化」；只有全量验证才会覆盖上次记录；
5. 点「复制摘要」拿到可贴 PR 的 markdown。

## 给 agent / 脚本

所有查询和写操作都有 HTTP 接口，UI 与 agent 共用同一套语义：

```bash
# 列表 / 详情 / 阶段
curl -s localhost:3456/api/runs
curl -s localhost:3456/api/runs/<runId>
curl -s localhost:3456/api/runs/<runId>/stages/compile

# 诊断 / 编辑审计
curl -s localhost:3456/api/runs/<runId>/diagnosis
curl -s localhost:3456/api/runs/<runId>/edits

# 搜运行 / 看产物图 / 比对两次运行
curl -s "localhost:3456/api/runs/<runId>/search?q=关键词"
curl -s "localhost:3456/api/graph?run=<runId>"
curl -s "localhost:3456/api/diff?a=<runA>&b=<runB>"

# 命令表（16 条）与执行
curl -s localhost:3456/api/commands
curl -s -X POST localhost:3456/api/commands/stage.edit \
  -H 'Content-Type: application/json' \
  -d '{"args":{"runId":"<runId>","stageId":"knowledge","payload":{}}}'
```

编辑走 dry-run；坏编辑不会落盘。写操作有进程内队列 + `ai-runs/<id>/.lock` 跨进程锁，另一个进程正在写时会明确报错。

## 快捷键

| 键 | 作用 |
|---|---|
| `⌘K` / `Ctrl+K` | 搜索 + 命令面板 |
| `空格` | 播放 / 暂停 |
| `,` `.` | 上一帧 / 下一帧 |
| `[` `]` | 上一拍 / 下一拍 |
| `⌘/Ctrl + 滚轮` | 画布缩放（`Alt`+拖动或中键拖动平移） |
| 时间轴 `1x / 2x / 4x` | 横向缩放时间轴（放大后可左右滚动） |

## 自测

```bash
pnpm test:debugger      # 纯逻辑（图/溯源/编辑/回归/锁/路由）
pnpm test:debugger-ui   # 起 3459 端口的 UI 冒烟（深链/诊断/图/只读/交互）
pnpm typecheck && pnpm lint
```

## 注意

- fixture 来源只读，编辑与重跑按钮会隐藏；要试写操作请切回 `runs`。
- 回归验证会按当前代码现算，**结果与代码修订相关**；改完代码要重新验证。
- 诊断看的是现算 manifest：历史上标 failed、但当前代码已修好的运行会显示正常。
- 旧编辑记录（本次功能上线前）没有 hash 快照，编辑审计里只显示 hash 前后。
