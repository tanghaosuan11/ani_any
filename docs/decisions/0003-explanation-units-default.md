# 0003 explanationUnits 默认开启（provisional）

## 状态

Provisional Go。默认开启，但尚未冻结 `Step`、Knowledge 合同版本或人工盲评结论。

## 背景

A1/A2 实验表明：在不改 Direction/Composition 的前提下，把 Knowledge 的有序解释单元投影成现有 Step，可以补强依据引用。默认关闭时，部分 narrative 样本的 claim 引用会丢失。

## 决定

- Knowledge 可选字段 `explanationUnits`，`knowledge-pack/1` additive。
- narrative/procedural 默认生成；固定求解器、计算/推导、选择题不生成。
- ContentModel 消费 units，按 claim 重叠复用原 reason Step id，不新增 Step 字段。
- Direction / Composition 代码零改动。
- 失败回退：units 引用不合格、丢失 draft 依据、编译/校验/覆盖失败时回退到原 explanation 或无 units 重跑。

## 版本

- Knowledge 15：生成 units、过滤未知 explanation refs。
- ContentModel 17：消费 units。
- Compile 2：board fit shrink，避免超高知识卡越界。

## 证据

- 8 条 K15 默认 run：`director:default-eval` 全部 PASS（content/invariant/compile/render/覆盖）。
- 同 Knowledge 的 6 条 units run：`director:units-review --score` A0 胜 1 / A1 胜 2 / tie 3，evidence +0.33、overall +0.17。
- 合同兼容、Step 字段冻结、ScriptedChatModel 全链路回归通过。

## 回滚

- CLI：`--no-explanation-units`。
- 播放器：取消「解释单元」勾选。
- 代码：Knowledge 能力 flag 关闭即可回到旧 explanation 路径；旧产物无该字段仍可读。

## 未完成

- 2 人人工盲评。
- 旧产物 fixtures / 完整兼容回归。
- `director:flow:legacy` 保留为实验路径；生产默认只走 generate/player + Knowledge units。
