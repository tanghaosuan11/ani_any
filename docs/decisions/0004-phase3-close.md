# 0004 Phase 3 收口（provisional）

## 状态

Provisional close。默认 units 路径收口为唯一生产路径；合同与 Step 冻结点已锁定，但人工盲评和旧产物 fixtures 尚未完成，因此不宣称 Phase 3 正式完成。

## 决定

- 生产入口只保留 `generate` / 播放器 / `generatePlayable` + Knowledge `explanationUnits`。
- `director:flow:legacy` 保留为实验路径，不再作为主流程；A1/A2 sidecar 工具不进入生产。
- `knowledge-pack/1` 保持 additive；`explanationUnits` 可选，旧产物不带该字段仍合法。
- Step 核心字段冻结（合同测试锁定 12 个字段）。
- 默认生成范围：narrative/procedural；固定求解器、计算/推导、选择题跳过。
- 失败回退保留：units 不合格/丢依据/编译失败时回退。

## 版本

- Knowledge 15
- ContentModel 17
- Compile 2
- Direction 19 / Composition 22 未改

## 证据

- `director:default-eval`：8 条 K15 默认 run 全部 PASS（content/invariant/compile/render/覆盖）。
- `director:units-review --score`：6 对 A0 1 / A1 2 / tie 3；evidence +0.33、overall +0.17。
- `director:frames`：8 条默认 run、15 张帧，无裁切；部分流程图窄列留白。
- 合同兼容、Step 冻结、ScriptedChatModel 全链路回归通过。

## 回滚

- CLI：`--no-explanation-units`。
- 播放器：取消「解释单元」勾选。
- 代码：关闭 Knowledge 能力 flag；旧 KnowledgePack 不需要迁移。

## 未完成

- 2 人人工盲评。
- 旧产物 fixtures、完整 replay 兼容回归。
- legacy 实验脚本最终删除或归档。
