import {
  ContentModelSchema,
  DerivationBundleSchema,
  DirectionPlanSchema,
  KnowledgePackSchema,
  SceneRepresentationSchema,
  SourceBundleSchema,
  type ContentModel,
  type DirectionPlan,
  type KnowledgePack,
  type SceneRepresentation,
  type SourceBundle,
} from "@aniany/contracts";
import type { ArtifactKindAdapter, SummaryRow, TraceContribution, ViewBlock } from "@aniany/debug-contracts";
import { asString, at, claimRows, joined, lengthOf, list, record, row, text } from "./helpers";

function table(title: string, headers: string[], rows: string[][]): ViewBlock {
  return { kind: "table", title, headers, rows };
}

function cards(title: string, items: Array<{ title: string; rows: SummaryRow[]; body?: string }>): ViewBlock {
  return { kind: "cards", title, cards: items };
}

function listBlock(title: string, items: string[]): ViewBlock {
  return { kind: "list", title, items };
}

function knowledgeBlocks(knowledge: KnowledgePack): ViewBlock[] {
  const blocks: ViewBlock[] = [
    table(
      "概念",
      ["id", "term", "定义"],
      knowledge.concepts.map((concept) => [concept.id, concept.term, concept.definition ?? ""])
    ),
    table(
      "主张",
      ["id", "verification", "confidence", "modality", "主张", "证据"],
      knowledge.claims.map((claim) => [
        claim.id,
        claim.verification,
        claim.confidence,
        claim.modality,
        claim.text,
        claim.evidenceRefs.join("，"),
      ])
    ),
    table(
      "关系",
      ["id", "kind", "from", "to"],
      knowledge.relations.map((relation) => [relation.id, relation.kind, relation.fromRef, relation.toRef])
    ),
    table(
      "不确定性",
      ["id", "severity", "说明"],
      knowledge.uncertainties.map((item) => [item.id, item.severity, item.note])
    ),
  ];
  if (knowledge.assessments && knowledge.assessments.length > 0) {
    blocks.push(
      table(
        "逐项评判",
        ["spanId", "verdict", "quote", "reason"],
        knowledge.assessments.map((assessment) => [assessment.spanId, assessment.verdict, assessment.quote ?? "", assessment.reason])
      )
    );
  }
  if (knowledge.conclusion) {
    blocks.push(
      cards("结论", [
        {
          title: knowledge.conclusion.answer,
          rows: [
            { label: "置信", value: knowledge.conclusion.confidence ?? "-" },
            { label: "说明条数", value: String(knowledge.conclusion.explanation?.length ?? 0) },
          ],
          ...(knowledge.conclusion.explanation?.length ? { body: knowledge.conclusion.explanation.join("\n") } : {}),
        },
      ])
    );
  }
  return blocks;
}

function contentModelBlocks(content: ContentModel): ViewBlock[] {
  const blocks: ViewBlock[] = [];
  if (content.steps && content.steps.length > 0) {
    blocks.push(
      table(
        "步骤",
        ["id", "kind", "verdict", "subject", "formula", "section", "claimRefs", "说明"],
        content.steps.map((step) => [
          step.id,
          step.kind ?? "",
          step.verdict ?? "",
          step.subject ?? "",
          step.formula ?? "",
          step.section ?? "",
          joined(step.claimRefs),
          step.description ?? step.title ?? "",
        ])
      )
    );
  }
  blocks.push(
    table(
      "实体",
      ["id", "kind", "label", "description"],
      content.entities.map((entity) => [entity.id, entity.kind ?? "", entity.label ?? "", entity.description ?? ""])
    )
  );
  blocks.push(
    table(
      "关系",
      ["id", "kind", "from", "to"],
      content.relations.map((relation) => [relation.id, relation.kind ?? "", relation.fromRef ?? "", relation.toRef ?? ""])
    )
  );
  if (content.material && content.material.length > 0) {
    blocks.push(table("讲解材料", ["id", "kind", "label", "text"], content.material.map((block) => [block.id, block.kind, block.label ?? "", block.text])));
  }
  if (content.sections && content.sections.length > 0) {
    blocks.push(table("小问", ["id", "title"], content.sections.map((section) => [section.id, section.title])));
  }
  if (content.answer) {
    blocks.push(
      cards("答案", [
        {
          title: content.answer.answer,
          rows: [{ label: "说明条数", value: String(content.answer.explanation?.length ?? 0) }],
          ...(content.answer.explanation?.length ? { body: content.answer.explanation.join("\n") } : {}),
        },
      ])
    );
  }
  return blocks;
}

function directionBlocks(direction: DirectionPlan): ViewBlock[] {
  const beats = direction.scenes.flatMap((scene) =>
    scene.beats.map((beat) => [
      scene.id,
      beat.id,
      beat.contentStepRef,
      beat.heading ?? "",
      beat.narration.text,
      joined(beat.visual.requiredCapabilities),
      joined(beat.visual.emphasisRefs),
      joined((beat.visual.annotations ?? []).map((annotation) => annotation.meaning)),
      joined(beat.interactionIntents.map((intent) => `${intent.purpose}/${intent.learnerAction}`)),
    ])
  );
  const blocks: ViewBlock[] = [
    table(
      "幕",
      ["id", "role", "beats"],
      direction.scenes.map((scene) => [scene.id, scene.role, String(scene.beats.length)])
    ),
    table("拍", ["scene", "beat", "contentStepRef", "heading", "旁白", "capabilities", "emphasis", "annotations", "interactions"], beats),
  ];
  if (direction.omittedSteps && direction.omittedSteps.length > 0) {
    blocks.push(table("故意不讲", ["stepRef", "reason"], direction.omittedSteps.map((item) => [item.stepRef, item.reason])));
  }
  return blocks;
}

function compositionBlocks(representation: SceneRepresentation): ViewBlock[] {
  const document = representation.document;
  const blocks: ViewBlock[] = [
    table(
      "幕",
      ["id", "template", "nodes", "beats"],
      document.scenes.map((scene) => [scene.id, scene.layout.template ?? "", String(scene.nodes.length), String(scene.beats.length)])
    ),
    {
      kind: "components",
      title: "组件节点",
      items: document.scenes.flatMap((scene) =>
        scene.nodes.map((node) => ({
          id: node.id,
          sceneId: scene.id,
          componentType: node.componentType,
          props: node.props,
          ...(node.layoutIntent?.region ? { region: node.layoutIntent.region } : {}),
        }))
      ),
    },
    table("绑定", ["nodeId", "semanticRef", "beatId"], representation.nodeBindings.map((binding) => [binding.nodeId, binding.semanticRef, binding.beatId ?? ""])),
  ];
  if (document.ui?.nodes && document.ui.nodes.length > 0) {
    blocks.push({
      kind: "components",
      title: "界面组件",
      items: document.ui.nodes.map((node) => ({
        id: node.id,
        componentType: node.componentType,
        props: node.props,
        region: node.layoutIntent?.region ?? "ui",
      })),
    });
  }
  return blocks;
}

export const sourceBundleAdapter: ArtifactKindAdapter<SourceBundle> = {
  kind: "source-bundle",
  schema: SourceBundleSchema,
  summary(payload) {
    const rows: SummaryRow[] = [];
    row(rows, "问题", asString(at(payload, "request", "question")));
    row(rows, "阅读材料", lengthOf(at(payload, "readings")));
    row(rows, "原文片段", lengthOf(at(payload, "spans")));
    return rows;
  },
  blocks: () => [],
  edit: { whole: true, patchable: [{ path: "request.question", label: "问题", kind: "string" }] },
  capabilities: { model: true },
  trace(payload, ctx) {
    const contributions: TraceContribution[] = [];
    const question = asString(at(payload, "request", "question"));
    if (question) contributions.push({ text: `question：${question}` });
    const evidenceRefs = new Set(ctx.evidenceRefs ?? []);
    for (const [index, span] of list(at(payload, "spans")).entries()) {
      const item = record(span);
      const id = text(item?.id);
      if (!evidenceRefs.has(id)) continue;
      contributions.push({ text: `span ${id}（${text(item?.kind)}）：${text(item?.text)}`, path: `spans[${index}]` });
    }
    return contributions;
  },
};

export const knowledgePackAdapter: ArtifactKindAdapter<KnowledgePack> = {
  kind: "knowledge-pack",
  schema: KnowledgePackSchema,
  summary(payload) {
    const rows: SummaryRow[] = [];
    row(rows, "问题意图", asString(at(payload, "frame", "intent")));
    row(rows, "概念", lengthOf(at(payload, "concepts")));
    row(rows, "主张", lengthOf(at(payload, "claims")));
    row(rows, "主张核验", claimRows(at(payload, "claims")));
    row(rows, "关系", lengthOf(at(payload, "relations")));
    row(rows, "不确定性", lengthOf(at(payload, "uncertainties")));
    row(rows, "结论", asString(at(payload, "conclusion", "answer")));
    return rows;
  },
  blocks: (payload) => knowledgeBlocks(payload),
  edit: {
    whole: true,
    patchable: [
      { path: "frame.intent", label: "问题意图", kind: "enum", options: ["solve", "explain", "why", "how-to", "compare", "summarize", "critique"] },
      { path: "frame.contentKind", label: "内容类型", kind: "enum", options: ["computed", "narrative", "procedural", "comparative"] },
      { path: "conclusion.answer", label: "结论", kind: "string" },
      { path: "claims[].verification", label: "主张核验", kind: "enum", options: ["verified", "unverified", "conflicting", "assumption"] },
      { path: "claims[].confidence", label: "主张置信", kind: "enum", options: ["high", "medium", "low"] },
    ],
  },
  capabilities: { model: true },
  trace(payload, ctx) {
    const contributions: TraceContribution[] = [];
    const claimIds = new Set(ctx.claimIds ?? []);
    const evidenceRefs = new Set<string>();
    (payload.claims ?? []).forEach((claim, index) => {
      if (!claimIds.has(claim.id)) return;
      contributions.push({ text: `claim ${claim.id}（${claim.verification}/${claim.confidence}）：${claim.text}`, path: `claims[${index}]` });
      for (const ref of claim.evidenceRefs) evidenceRefs.add(ref);
    });
    if (evidenceRefs.size > 0) contributions.push({ text: "证据引用", silent: true, next: { evidenceRefs: [...evidenceRefs] } });
    return contributions;
  },
};

export const derivationBundleAdapter: ArtifactKindAdapter<unknown> = {
  kind: "derivation-bundle",
  schema: DerivationBundleSchema,
  summary(payload) {
    const rows: SummaryRow[] = [];
    row(rows, "小问", lengthOf(at(payload, "sections")));
    const sections = list(at(payload, "sections"));
    row(rows, "推导步骤", sections.reduce<number>((sum, section) => sum + (lengthOf(at(section, "steps")) ?? 0), 0));
    return rows;
  },
  blocks: () => [],
  edit: { whole: true },
  capabilities: { model: true },
};

export const contentModelAdapter: ArtifactKindAdapter<ContentModel> = {
  kind: "content-model",
  schema: ContentModelSchema,
  summary(payload) {
    const rows: SummaryRow[] = [];
    row(rows, "类型", asString(at(payload, "kind")));
    row(rows, "步骤", lengthOf(at(payload, "steps")));
    row(rows, "实体", lengthOf(at(payload, "entities")));
    row(rows, "关系", lengthOf(at(payload, "relations")));
    row(rows, "讲解材料", lengthOf(at(payload, "material")));
    row(rows, "小问", lengthOf(at(payload, "sections")));
    row(rows, "答案", asString(at(payload, "answer", "answer")));
    return rows;
  },
  blocks: (payload) => contentModelBlocks(payload),
  trace(payload, ctx) {
    const contributions: TraceContribution[] = [];
    const claimIds = new Set(ctx.claimIds ?? []);
    const stepIndex = payload.steps?.findIndex((step) => step.id === ctx.contentStepRef) ?? -1;
    const step = stepIndex >= 0 ? payload.steps?.[stepIndex] : undefined;
    if (step) {
      contributions.push({
        text: `step ${step.id}${step.kind ? `（${step.kind}）` : ""}：${step.description ?? step.title ?? ""}`,
        path: `steps[${stepIndex}]`,
      });
      for (const ref of step.claimRefs ?? []) claimIds.add(ref);
    }
    if (ctx.semanticRef) {
      claimIds.add(ctx.semanticRef);
      const entityIndex = payload.entities.findIndex((entity) => entity.id === ctx.semanticRef);
      if (entityIndex >= 0) {
        const entity = payload.entities[entityIndex]!;
        contributions.push({ text: `entity ${entity.id}（${entity.kind ?? "?"}）：${entity.label ?? ""}`, path: `entities[${entityIndex}]` });
      }
      const relationIndex = payload.relations.findIndex((relation) => relation.id === ctx.semanticRef);
      if (relationIndex >= 0) {
        const relation = payload.relations[relationIndex]!;
        contributions.push({
          text: `relation ${relation.id}：${relation.fromRef ?? "?"} -${relation.kind ?? "?"}-> ${relation.toRef ?? "?"}`,
          path: `relations[${relationIndex}]`,
        });
      }
    }
    if (claimIds.size > 0) contributions.push({ text: "关联主张", silent: true, next: { claimIds: [...claimIds] } });
    return contributions;
  },
};

export const directionPlanAdapter: ArtifactKindAdapter<DirectionPlan> = {
  kind: "direction-plan",
  schema: DirectionPlanSchema,
  summary(payload) {
    const rows: SummaryRow[] = [];
    const scenes = list(at(payload, "scenes"));
    row(rows, "幕", scenes.length);
    row(rows, "拍", scenes.reduce<number>((sum, scene) => sum + (lengthOf(at(scene, "beats")) ?? 0), 0));
    row(rows, "故意不讲", lengthOf(at(payload, "omittedSteps")));
    row(rows, "关系词", lengthOf(at(payload, "lexicon", "relationKinds")));
    return rows;
  },
  blocks: (payload) => directionBlocks(payload),
  trace(payload, ctx) {
    if (!ctx.beatId) return undefined;
    for (const [sceneIndex, scene] of (payload.scenes ?? []).entries()) {
      const beatIndex = scene.beats.findIndex((beat) => beat.id === ctx.beatId);
      if (beatIndex < 0) continue;
      const beat = scene.beats[beatIndex]!;
      return [
        {
          text: `beat ${beat.id} → contentStepRef=${beat.contentStepRef}；旁白「${beat.narration.text}」`,
          path: `scenes[${sceneIndex}].beats[${beatIndex}]`,
          next: { contentStepRef: beat.contentStepRef },
        },
      ];
    }
    return undefined;
  },
};

export const sceneRepresentationAdapter: ArtifactKindAdapter<SceneRepresentation> = {
  kind: "scene-representation",
  schema: SceneRepresentationSchema,
  summary(payload) {
    const rows: SummaryRow[] = [];
    const scenes = list(at(payload, "document", "scenes"));
    row(rows, "幕", scenes.length);
    row(rows, "节点", scenes.reduce<number>((sum, scene) => sum + (lengthOf(at(scene, "nodes")) ?? 0), 0));
    row(rows, "界面节点", lengthOf(at(payload, "document", "ui", "nodes")));
    row(rows, "nodeBindings", lengthOf(at(payload, "nodeBindings")));
    row(rows, "beatBindings", lengthOf(at(payload, "beatBindings")));
    row(rows, "interactions", lengthOf(at(payload, "interactionBindings")));
    return rows;
  },
  blocks: (payload) => compositionBlocks(payload),
  trace(payload, ctx) {
    if (!ctx.nodeId) return undefined;
    const sceneLocal = ctx.nodeId.split(":").slice(1).join(":") || ctx.nodeId;
    const index = payload.nodeBindings.findIndex((binding) => binding.nodeId === sceneLocal);
    if (index < 0) return undefined;
    const binding = payload.nodeBindings[index]!;
    return [
      {
        text: `nodeBinding ${sceneLocal} → semanticRef=${binding.semanticRef}${binding.beatId ? `，beatId=${binding.beatId}` : ""}`,
        path: `nodeBindings[${index}]`,
        next: { semanticRef: binding.semanticRef, ...(binding.beatId ? { beatId: binding.beatId } : {}) },
      },
    ];
  },
};

export { cards, listBlock, table };
