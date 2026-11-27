# 领域包

`@aniany/domains` 放领域语义与领域装配；`scripts` 只做注册表、路由和 workflow 装配。

## 目录

```text
packages/domains/src/
  module.ts          DomainProfile 契约
  packs/             领域语义：DomainPack（求解器 / direction / composition）
  profiles/          领域装配：组件快照、能力、编译设置、校验、开关
  profiles/index.ts  DOMAIN_PROFILES 注册表
```

## 加一个领域

1. **pack（可选）**：有确定性求解器或特殊视觉策略时，加 `packs/<id>.ts`，导出 `DomainPack`，并在 `src/index.ts` 导出。
2. **profile**：加 `profiles/<id>.ts`，导出 `DomainProfile`，并在 `profiles/index.ts` 导出。
3. **注册**：把 profile 加进 `DOMAIN_PROFILES`。顺序即路由优先级，`general` 必须最后。
4. **验证**：`pnpm test`。`domains-profiles` 会检查 id 唯一、组件与编译设置、能力目录、能力快照和示意图任务。
5. **边界**：`domains` 只依赖 contracts / core / components / figures；不要 import authoring / models / workflow / engine / renderer / runtime。综合学科可以 import 同包的 packs / profiles；出现第二个综合学科时，把示例常量抽到 `profiles/examples.ts`。

## 环境边界

`@aniany/domains` 主入口（packs）可以打包到浏览器；`@aniany/domains/profiles` 是服务端装配入口，会用到 `contentHash`（`node:crypto`），不要放进浏览器 bundle。
