import { algebraDomainPack } from "../packs/algebra";
import { generalDomainPack } from "../packs/general";
import type { DomainProfile } from "../module";
import { generalCapabilities, generalCatalog, generalCompileSettings, generalComponents } from "./shared";

/** 注入的求解器（能力）：解方程等解得出的题用确定性步骤与公式逐项变形。 */
const SOLVERS = [algebraDomainPack];

export const generalProfile: DomainProfile = {
  id: "general",
  label: "通用",
  description: "通用：法律、历史、语言、概念解释、选择题，以及计算、推导题（解方程等由求解器给出步骤）。",
  keywords: [],
  components: generalComponents,
  capabilitySnapshot: generalCapabilities,
  visualCatalog: generalCatalog,
  compileSettings: generalCompileSettings(),
  domainPack: generalDomainPack,
  // 求解器是能力：解得出的题直接认领，不走大模型路由。
  solvers: SOLVERS,
  claims(question) {
    return SOLVERS.some((pack) => (pack.semantic?.solve(question).steps?.length ?? 0) > 0);
  },
  // 讲到某个选项 / 步骤时弹出情景浮层。
  scenario: true,
  // 有推导 / 计算的课：整题一张逐步长出的解题流程图取代推导板书。
  flow: true,
  // 两者只叠加 / 替换画面，不改变课程结构：先播不带它们的版本，生成好再换。
  deferred: ["scenario", "flow-plan"],
  // 解答题（非选择题）按小问逐行推导。
  derivation: true,
};
