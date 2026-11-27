import type { ComponentRecipe, VisualCatalog } from "@aniany/contracts";
import type { VisualCase } from "./visual-case";

/**
 * 组件基线覆盖率：所有领域 profile 的组件 ↔ `tests/visual/cases/` 里声明的覆盖。
 *
 * 身份用能力（capability）而不是组件 type：同一个 type 在不同领域是不同的 recipe
 * （电路 diagram 与关系图 diagram 都叫 diagram）。
 *
 * 需求侧来自 profile 的组件本身（`implements`），不看目录里的 `source`——
 * 那个字段说的是「内容由哪一层产出」，与「渲染是否需要组件」不是一回事
 * （坐标图 source=engine、流程图 source=plan，但两者都有组件）。
 */

/** 无法单独成图的能力：有明确理由，不是遗漏。 */
export const NON_STANDALONE: Readonly<Record<string, string>> = {
  "visual.annotation": "依附在宿主文字框上，单独渲染没有可画的线",
  "visual.entry": "界面层节点，不属于 scene 内容",
};

export interface CoverageSource {
  /** profile 名，用于报告定位。 */
  name: string;
  components: readonly ComponentRecipe[];
  /** 能力目录，只用来取说明文案。 */
  catalog?: VisualCatalog;
}

export interface CoverageReport {
  covered: string[];
  missing: Array<{ capability: string; from: string; summary: string }>;
  excluded: Array<{ capability: string; reason: string }>;
}

/** 一条基线覆盖的能力：显式声明的 + 它带的 recipe 声明的。 */
function capabilitiesOf(item: VisualCase): string[] {
  const declared = item.capability ? [item.capability] : [];
  const implemented = item.components.components.flatMap((recipe) => recipe.implements);
  return [...new Set([...declared, ...implemented])];
}

export function coverageReport(sources: readonly CoverageSource[], cases: readonly VisualCase[]): CoverageReport {
  const required = new Map<string, { from: string; summary: string }>();
  for (const source of sources) {
    const summaries = new Map((source.catalog?.entries ?? []).map((entry) => [entry.capability, entry.summary ?? entry.capability]));
    for (const recipe of source.components) {
      for (const capability of recipe.implements) {
        if (!required.has(capability)) required.set(capability, { from: source.name, summary: summaries.get(capability) ?? capability });
      }
    }
  }

  const covered = new Set(cases.flatMap(capabilitiesOf));
  const report: CoverageReport = { covered: [], missing: [], excluded: [] };

  for (const [capability, { from, summary }] of required) {
    const reason = NON_STANDALONE[capability];
    if (reason) {
      report.excluded.push({ capability, reason });
      continue;
    }
    if (covered.has(capability)) {
      report.covered.push(capability);
      continue;
    }
    report.missing.push({ capability, from, summary });
  }
  return report;
}
