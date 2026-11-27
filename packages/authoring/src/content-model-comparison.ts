import type { ComparisonTable, ContentModel, KnowledgePack, Step } from "@aniany/contracts";

const CLAUSE_SPLIT = /[，,；;。、]/;
const VALUE_LEAD = /^[的得是在于为：:，,、\s]+/;
const VALUE_MODIFIER = /^(?:通常|相对|比较|一般|目前|较为|非常|具有|存在|需要|可以|可|能|会|较|更|很|也|还|仍|在)+/;
const VALUE_CUT = /[和与、]/;
const CONDITIONAL = /(?:若|如果|如能|假设|未披露|尚未|待披露)/;

function cleanValue(text: string): string {
  return text
    .trim()
    .replace(VALUE_LEAD, "")
    .replace(/^方面/, "")
    .replace(/[。；;，,\s]+$/, "")
    .replace(VALUE_MODIFIER, "")
    .trim();
}

/** 值里重复维度名时去掉前缀，保持单元格只写判断（「成本最低」→「最低」）。 */
function stripDimensionPrefix(text: string, dimension: string): string {
  const core = dimension.replace(/[（(].*?[）)]/g, "");
  const suffixes = Array.from({ length: Math.max(0, core.length - 1) }, (_, index) => core.slice(index + 1)).filter(
    (suffix) => suffix.length >= 2 && CJK_ONLY.test(suffix)
  );
  const base = [...baseAliases(dimension), ...suffixes]
    .filter((alias) => alias.length < text.length && text.startsWith(alias))
    .sort((a, b) => b.length - a.length)[0];
  return base ? cleanValue(text.slice(base.length)) : text;
}

const STOPWORDS = new Set([
  "电池", "能力", "条件", "程度", "环境", "系统", "影响", "实现", "包括", "以及", "进行", "可以", "需要",
  "一种", "过程", "相关", "主要", "直接", "常见", "体系", "材料", "制造", "工艺", "设备", "应用", "生态",
  "技术", "容量", "重量", "体积", "单位", "质量", "规定", "阈值", "次数", "经济", "综合", "保持", "避免",
  "原料", "工艺", "电解液", "有机电解液",
]);
const CJK_ONLY = /^[\u4e00-\u9fff]+$/;
const SEPARATOR = /[\s，,。；;：:、（）()]/;
const PARTICLES = /[的了在是和与或及等为是对从到将把被由而并且也都较更最可能会议应该]/;
/** 停用词的片段也不能当别名，否则「电解液」被丢掉后会退化成「电解」。 */
const fragmentOfStopword = (text: string): boolean => [...STOPWORDS].some((word) => word.length > text.length && word.includes(text));

function descriptionAliases(description: string | undefined, claimText: string, objects: readonly string[]): string[] {
  if (!description) return [];
  const chars = Array.from(description);
  const found = new Set<string>();
  for (let length = 2; length <= 6; length++) {
    for (let index = 0; index + length <= chars.length; index++) {
      const gram = chars.slice(index, index + length).join("");
      if (
        !CJK_ONLY.test(gram) ||
        SEPARATOR.test(gram) ||
        PARTICLES.test(gram) ||
        STOPWORDS.has(gram) ||
        fragmentOfStopword(gram) ||
        !claimText.includes(gram)
      ) {
        continue;
      }
      if (objects.some((object) => object.includes(gram) || gram.includes(object))) continue;
      found.add(gram);
    }
  }
  return [...found];
}

function baseAliases(dimension: string): string[] {
  const aliases = new Set([dimension]);
  if (dimension.endsWith("性能") && dimension.length > 2) aliases.add(dimension.slice(0, -2));
  if (dimension.startsWith("产业链") && dimension.length > 3) aliases.add(dimension.slice(3));
  for (const part of dimension.split(/[与和、及]/)) {
    if (part.length >= 2 && part !== dimension) aliases.add(part);
  }
  return [...aliases];
}


function entityLabels(entities: ContentModel["entities"]): string[] {
  return entities.flatMap((entity) => (typeof entity.label === "string" && entity.label.length > 0 ? [entity.label] : [])).sort((a, b) => b.length - a.length);
}

function objectLabelsOf(steps: readonly Step[], relations: ContentModel["relations"], entities: ContentModel["entities"], knowledge: KnowledgePack): string[] {
  const allLabels = entityLabels(entities);
  const claimCounts = new Map<string, number>();
  for (const claim of knowledge.claims) {
    const first = allLabels
      .flatMap((label) => {
        const index = claim.text.indexOf(label);
        return index >= 0 ? [{ label, index }] : [];
      })
      .sort((a, b) => a.index - b.index || b.label.length - a.label.length)[0]?.label;
    if (first) claimCounts.set(first, (claimCounts.get(first) ?? 0) + 1);
  }
  const fromClaims = [...claimCounts].filter(([, count]) => count >= 2).map(([label]) => label);
  if (fromClaims.length >= 2) return fromClaims;

  const byId = new Map(entities.map((entity) => [entity.id, entity] as const));
  const labels = new Set<string>();
  for (const step of steps) {
    if (step.kind === "knowledge" || step.kind === "conclusion") continue;
    const text = step.description?.trim();
    if (!text) continue;
    const label = allLabels.find((candidate) => text.startsWith(candidate));
    if (label) labels.add(label);
  }
  for (const relation of relations) {
    if (relation.kind !== "contrasts") continue;
    for (const ref of [relation.fromRef, relation.toRef]) {
      const label = ref ? byId.get(ref)?.label : undefined;
      if (label) labels.add(label);
    }
  }
  return [...labels];
}

function dimensionLabelsOf(steps: readonly Step[], relations: ContentModel["relations"], entities: ContentModel["entities"], objects: Set<string>): string[] {
  const candidates = entities.flatMap((entity) => (entity.label && !objects.has(entity.label) ? [entity.label] : []));
  let best: string[] = [];
  for (const step of steps) {
    if (step.kind === "knowledge" || step.kind === "conclusion") continue;
    const text = step.description?.trim();
    if (!text) continue;
    const found = candidates.filter((label) => text.includes(label));
    if (found.length > best.length) best = found;
  }
  if (best.length >= 2) return best;
  const byId = new Map(entities.map((entity) => [entity.id, entity] as const));
  const fromRelations = relations.flatMap((relation) => {
    if (relation.kind !== "depends" || !relation.toRef) return [];
    const label = byId.get(relation.toRef)?.label;
    return label && !objects.has(label) ? [label] : [];
  });
  if (fromRelations.length >= 2) return [...new Set(fromRelations)];
  return entities.flatMap((entity) => (entity.label && !objects.has(entity.label) ? [entity.label] : []));
}

/** 从已有主张与步骤事实里抽取对象 × 维度要点；抽不到足够事实时返回 undefined。 */
export function comparisonTable(
  knowledge: KnowledgePack,
  entities: ContentModel["entities"],
  relations: ContentModel["relations"],
  steps: readonly Step[]
): ComparisonTable | undefined {
  const objects = objectLabelsOf(steps, relations, entities, knowledge);
  if (objects.length < 2) return undefined;
  const objectSet = new Set(objects);
  const dimensions = dimensionLabelsOf(steps, relations, entities, objectSet).filter(
    (dimension, _index, list) => !list.some((other) => other !== dimension && other.includes(dimension))
  );
  if (dimensions.length < 2) return undefined;
  const objectOrder = new Map(objects.map((label, index) => [label, index] as const));
  const descriptionByLabel = new Map(entities.flatMap((entity) => (entity.label ? [[entity.label, entity.description] as const] : [])));
  const claimText = knowledge.claims.map((claim) => claim.text).join("\n");
  const descriptionAliasMap = new Map(
    dimensions.map((dimension) => [dimension, descriptionAliases(descriptionByLabel.get(dimension), claimText, objects)] as const)
  );
  const sharedAliases = new Set<string>();
  const seen = new Set<string>();
  for (const list of descriptionAliasMap.values()) {
    for (const alias of list) {
      if (seen.has(alias)) sharedAliases.add(alias);
      seen.add(alias);
    }
  }
  const aliases = new Map(
    dimensions.map((dimension) => {
      const others = dimensions.filter((other) => other !== dimension);
      const unique = (descriptionAliasMap.get(dimension) ?? []).filter(
        (alias) => !sharedAliases.has(alias) && !others.some((other) => other.includes(alias))
      );
      const maximal = unique.filter((alias) => !unique.some((other) => other !== alias && other.includes(alias)));
      return [dimension, [...new Set([...baseAliases(dimension), ...maximal])].sort((a, b) => b.length - a.length)] as const;
    })
  );
  const cells = new Map<string, Map<string, { texts: string[]; claims: Set<string> }>>();

  for (const claim of knowledge.claims) {
    const claimObject = objects
      .flatMap((label) => {
        const index = claim.text.indexOf(label);
        return index >= 0 ? [{ label, index }] : [];
      })
      .sort((a, b) => a.index - b.index || b.label.length - a.label.length)[0]?.label;
    if (!claimObject) continue;
    for (const clause of claim.text.split(CLAUSE_SPLIT)) {
      if (CONDITIONAL.test(clause)) continue;
      const object =
        objects
          .flatMap((label) => {
            const index = clause.indexOf(label);
            return index >= 0 ? [{ label, index }] : [];
          })
          .sort((a, b) => a.index - b.index || b.label.length - a.label.length)[0]?.label ?? claimObject;
      const found = dimensions.flatMap((dimension) => {
        const token = aliases.get(dimension)?.find((alias) => clause.includes(alias));
        return token
          ? [{ dimension, token, index: clause.indexOf(token), base: baseAliases(dimension).includes(token) }]
          : [];
      });
      if (found.length === 0) continue;
      found.sort((a, b) => a.index - b.index);
      const strong = found.filter((entry) => entry.base);
      const selected = strong.length > 0 ? strong : found;
      const values = selected.map((entry, index) => {
        const end = index + 1 < selected.length ? selected[index + 1]!.index : clause.length;
        const raw = clause.slice(entry.index + entry.token.length, end).split(VALUE_CUT)[0] ?? "";
        const text = stripDimensionPrefix(cleanValue(raw), entry.dimension);
        const base = baseAliases(entry.dimension).includes(entry.token);
        return { dimension: entry.dimension, text: text || (!base && selected.length === 1 ? entry.token : "") };
      });
      const fallback = [...values].reverse().find((value) => value.text.length > 0)?.text;
      for (const value of values) {
        const text = value.text || fallback;
        if (!text) continue;
        const byDimension = cells.get(object) ?? new Map<string, { texts: string[]; claims: Set<string> }>();
        const cell = byDimension.get(value.dimension) ?? { texts: [], claims: new Set<string>() };
        if (!cell.texts.includes(text)) cell.texts.push(text);
        cell.claims.add(claim.id);
        byDimension.set(value.dimension, cell);
        cells.set(object, byDimension);
      }
    }
  }

  const activeDimensions = dimensions.filter((dimension) => objects.some((object) => cells.get(object)?.has(dimension)));
  if (activeDimensions.length < 2) return undefined;
  const entityByLabel = new Map(entities.flatMap((entity) => (entity.label ? [[entity.label, entity] as const] : [])));
  const columns = objects
    .sort((a, b) => (objectOrder.get(a) ?? 0) - (objectOrder.get(b) ?? 0))
    .map((label) => ({
      ref: entityByLabel.get(label)?.id ?? label,
      label,
      values: activeDimensions.flatMap((dimension) => {
        const cell = cells.get(label)?.get(dimension);
        return cell ? [{ dimension, text: cell.texts.join("；"), claimRefs: [...cell.claims] }] : [];
      }),
    }));
  const count = columns.reduce((sum, column) => sum + column.values.length, 0);
  return count >= 3 ? { dimensions: activeDimensions, columns } : undefined;
}
