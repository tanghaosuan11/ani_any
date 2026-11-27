import type { DomainPack, LayoutPolicy } from "@aniany/contracts";
import { generalDomainPack } from "../packs/general";
import type { DomainProfile } from "../module";
import { generalCapabilities, generalCatalog, generalCompileSettings, generalComponents } from "./shared";

/**
 * 结构版式领域：明确要求表格 / 对比 / 时间轴时使用。
 *
 * 不改 direction / 组件 / 能力，只换 composition 的 LayoutPolicy：
 * 对比意图 → 两栏；比较类内容 → 表格；流程类内容 → 时间轴。
 */

const STRUCTURED_KEYWORDS = ["表格", "对比表", "时间轴", "时间线", "年表", "发展历程", "异同", "比较"];

const baseLayout = generalDomainPack.composition.layout!;

export const structuredLayoutPolicy: LayoutPolicy = {
  id: "structured.layout",
  version: "1",
  default: baseLayout.default,
  rules: [
    { when: { layout: "compare", hasReference: false }, layout: { template: "compare", widthBudget: "viewport" } },
    { when: { layout: "table", hasReference: false }, layout: { template: "table", columns: 2, widthBudget: "viewport" } },
    { when: { layout: "timeline", hasReference: false }, layout: { template: "timeline", gutter: 96, widthBudget: "viewport" } },
    // 模型没给 layout 时，用内容类型兜底。
    { when: { intent: "compare" }, layout: { template: "compare", widthBudget: "viewport" } },
    { when: { contentKind: "comparative" }, layout: { template: "table", columns: 2, widthBudget: "viewport" } },
    { when: { contentKind: "procedural" }, layout: { template: "timeline", gutter: 96, widthBudget: "viewport" } },
  ],
};

const structuredDomainPack: DomainPack = {
  ...generalDomainPack,
  id: "structured",
  composition: {
    ...generalDomainPack.composition,
    id: "structured.composition",
    layout: structuredLayoutPolicy,
  },
};

export const structuredProfile: DomainProfile = {
  id: "structured",
  label: "结构版式",
  description: "表格 / 对比双栏 / 时间轴：需要把内容排成结构化版式的讲解。",
  keywords: STRUCTURED_KEYWORDS,
  claims(question) {
    return STRUCTURED_KEYWORDS.some((keyword) => question.includes(keyword));
  },
  components: generalComponents,
  capabilitySnapshot: generalCapabilities,
  visualCatalog: generalCatalog,
  compileSettings: generalCompileSettings(),
  domainPack: structuredDomainPack,
  derivation: false,
  scenario: false,
  flow: false,
};
