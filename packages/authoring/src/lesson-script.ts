import {
  ContentModelSchema,
  LessonScriptSchema,
  type ContentModel,
  type Diagnostic,
  type InteractionIntent,
  type LessonBeat,
  type LessonScript,
  type LessonScriptPolicy,
  type SceneRole,
  type Step,
} from "@aniany/contracts";
import { contentHash } from "@aniany/contracts/hash";
import type { PipelineStage } from "@aniany/contracts";
import { z } from "zod";
import { messagesFor, type DirectionMessages } from "./direction-messages";
import { planInteractions, revealIntent, choiceIntent, fillIntent, sliderIntent, textIntent, assignmentIntent, REVISIT_MEANINGS, type CapabilityGate } from "./direction-expression";
import { presentedSteps } from "./direction-narrative";
import { resolvePolicy, type ResolvedDirectionPolicy } from "./direction-policy";
import { hedgeUnverified } from "./direction-wording";
import { teachingDraftOf } from "./teaching-draft";
import { splitSentences } from "./text";

/**
 * Lesson Script：教学脚本。只组织内容、旁白和教学意图；Scene、视觉能力和布局归 Staging。
 */

export interface LessonScriptInput {
  contentModel: ContentModel;
  policy?: LessonScriptPolicy;
}

export interface LessonScriptCapabilities {
  policy?: LessonScriptPolicy;
}

/** 教学策略 → 现有解析器；视觉字段和交互能力在选择前剥离。 */
function resolveLessonPolicy(policy?: LessonScriptPolicy): ResolvedDirectionPolicy {
  return resolvePolicy({
    id: policy?.id ?? "direction.default",
    version: policy?.version ?? "1",
    // 教学脚本默认不生成作答表单（选择题也不可点）；只有显式策略或 --practice 才开启。
    practice: { choice: "off", fill: "off", assignment: "off", text: "off", ...(policy?.practice ?? {}) },
    ...(policy?.roleRules ? { roleRules: policy.roleRules } : {}),
    ...(policy?.beatSplitRules ? { beatSplitRules: policy.beatSplitRules } : {}),
    ...(policy?.interactionRules
      ? { interactionRules: policy.interactionRules.map((rule) => ({ ...rule, requiredCapabilities: [] })) }
      : {}),
    ...(policy?.introduceKnowledge !== undefined ? { introduceKnowledge: policy.introduceKnowledge } : {}),
    ...(policy?.hedgeUnverified !== undefined ? { hedgeUnverified: policy.hedgeUnverified } : {}),
    ...(policy?.limits?.maxKnowledgeConcepts !== undefined
      ? { limits: { maxKnowledgeConcepts: policy.limits.maxKnowledgeConcepts } }
      : {}),
  });
}

interface DraftBeat {
  step: Step;
  stepIndex: number;
  role: SceneRole;
  recap: boolean;
  reference: boolean;
  onMaterial: boolean;
  beat: LessonBeat;
}

const OPEN_GATE: CapabilityGate = { has: () => true, diagnostics: () => [] };

function teachingIntent(intent: InteractionIntent): LessonBeat["interactionIntents"][number] {
  const { id, purpose, learnerAction, targetRefs } = intent;
  return { id, purpose, learnerAction, targetRefs };
}

function lexiconOf(contentModel: ContentModel, messages: DirectionMessages): LessonScript["lexicon"] {
  const relationKinds: NonNullable<NonNullable<LessonScript["lexicon"]>["relationKinds"]> = {};
  for (const relation of contentModel.relations) {
    const word = relation.kind && relation.fromRef && relation.toRef ? messages.relationKinds[relation.kind] : undefined;
    if (word) relationKinds[relation.kind!] = word;
  }
  return Object.keys(relationKinds).length > 0 ? { relationKinds } : undefined;
}

export function planLessonScript(input: LessonScriptInput): LessonScript {
  const { contentModel } = input;
  const policy = resolveLessonPolicy(input.policy);
  const messages = messagesFor(contentModel.frame.audience.language);
  const steps = presentedSteps(contentModel.steps ?? [], policy);

  let reasons = 0;
  const drafts: DraftBeat[] = [];
  for (const [stepIndex, step] of steps.entries()) {
    const draft = teachingDraftOf(step, contentModel, policy, messages, step.kind === "reason" ? ++reasons : 0);
    const { heading, role, involved, recap, lessons, texts, emphases, annotations, reference, onMaterial } = draft;

    texts.forEach((raw, i) => {
      const beatId = texts.length > 1 ? `beat-${step.id}-${i + 1}` : `beat-${step.id}`;
      const narrationText = policy.hedgeUnverified ? hedgeUnverified(raw, step.claimRefs ?? [], contentModel) : raw;
      drafts.push({
        step,
        stepIndex,
        role,
        recap: recap.length > 0,
        reference,
        onMaterial,
        beat: {
          id: beatId,
          stepRef: step.id,
          ...(step.section ? { sectionRef: step.section } : {}),
          ...(heading ? { heading } : {}),
          narration: {
            text: narrationText,
            sentences: splitSentences(narrationText),
            claimRefs: step.claimRefs ?? [],
            semanticRefs: involved,
          },
          teaching: {
            ...(step.kind === "conclusion" ? { salience: "key" as const } : {}),
            emphasisRefs: emphases?.[i] ?? (involved.length > 0 ? [involved[0]!] : []),
            ...(i === 0 && annotations.length > 0 ? { annotations } : {}),
            ...(reference ? { reference: true } : {}),
          },
          interactionIntents: [],
        },
      });
    });
  }

  // 复盘：结论步骤回顾同一教学段落内此前的 correct / key 标注。
  const groupKey = (draft: DraftBeat) => (draft.reference ? "#knowledge" : draft.step.section ?? "");
  drafts.forEach((draft, index) => {
    if (draft.step.kind !== "conclusion" || draft.recap) return;
    if (index > 0 && drafts[index - 1]!.stepIndex === draft.stepIndex) return;
    const revisit = drafts
      .slice(0, index)
      .filter((_, priorIndex) => groupKey(drafts[priorIndex]!) === groupKey(draft))
      .flatMap((prior) => prior.beat.teaching.annotations ?? [])
      .filter((annotation) => REVISIT_MEANINGS.has(annotation.meaning))
      .map((annotation) => annotation.anchor);
    if (revisit.length > 0) draft.beat.teaching.revisit = revisit;
  });

  // 交互：只表达教学意图；能力门控和实现由 Staging 决定。
  // 插入位置按教学段落分组计算，与旧 Direction 的“每幕一个 fill/text/match”口径一致。
  const interactionGroups: DraftBeat[][] = [];
  let interactionGroupKey = "";
  for (const draft of drafts) {
    const key = draft.reference ? "#knowledge" : draft.step.section ?? "";
    if (interactionGroups.length === 0 || key !== interactionGroupKey) {
      interactionGroups.push([draft]);
      interactionGroupKey = key;
    } else {
      interactionGroups.at(-1)!.push(draft);
    }
  }

  for (const group of interactionGroups) {
    const conclusionIndex = group.findIndex((draft) => draft.step.kind === "conclusion");
    const fillIndex = conclusionIndex > 0 ? conclusionIndex - 1 : conclusionIndex === -1 && group.length >= 2 ? group.length - 2 : -1;
    const textIndex = group.length >= 2 ? (conclusionIndex >= 0 ? conclusionIndex : group.length - 1) : -1;
    const onStem = (group[0]?.step.refs ?? []).some((ref) =>
      (contentModel.material ?? []).some((block) => block.id === ref.spanId && block.kind === "stem")
    );

    group.forEach((draft, index) => {
      const firstBeatOfStep = index === 0 || group[index - 1]!.stepIndex !== draft.stepIndex;
      const beatId = draft.beat.id;
      const intents: InteractionIntent[] = [
        ...planInteractions(draft.role, contentModel.frame.intent, beatId, contentModel, policy),
        ...(index === 0 && onStem && policy.practice.choice !== "off"
          ? [choiceIntent(beatId, contentModel, OPEN_GATE)].filter((intent): intent is InteractionIntent => intent !== undefined)
          : []),
        ...(firstBeatOfStep ? [sliderIntent(beatId, draft.step.id, contentModel, OPEN_GATE)].filter((intent): intent is InteractionIntent => intent !== undefined) : []),
        ...(firstBeatOfStep && index === fillIndex && policy.practice.fill !== "off"
          ? [fillIntent(beatId, contentModel, OPEN_GATE)].filter((intent): intent is InteractionIntent => intent !== undefined)
          : []),
        ...(firstBeatOfStep && index === textIndex && policy.practice.text !== "off"
          ? [textIntent(beatId, contentModel, OPEN_GATE)].filter((intent): intent is InteractionIntent => intent !== undefined)
          : []),
        ...(firstBeatOfStep && index === textIndex && policy.practice.assignment !== "off"
          ? [assignmentIntent(beatId, contentModel, OPEN_GATE, policy.practice.assignment)].filter((intent): intent is InteractionIntent => intent !== undefined)
          : []),
        ...((draft.reference || draft.onMaterial) && firstBeatOfStep ? [revealIntent(beatId, draft.step.id)] : []),
      ];
      draft.beat.interactionIntents = intents.map(teachingIntent);
    });
  }

  const presented = new Set(steps.map((step) => step.id));
  const omittedSteps = (contentModel.steps ?? [])
    .filter((step) => !presented.has(step.id))
    .map((step) => ({ stepRef: step.id, reason: step.kind === "knowledge" ? "policy.introduceKnowledge" : "policy" }));

  const covered = new Set(drafts.map((draft) => draft.step.id));
  const diagnostics: Diagnostic[] = steps
    .filter((step) => !covered.has(step.id))
    .map((step) => ({ code: "LESSON_SCRIPT_COVERAGE", severity: "warning", message: `内容步骤 ${step.id} 没有 Beat 覆盖`, targetRef: step.id }));
  const lexicon = lexiconOf(contentModel, messages);

  return {
    schemaVersion: "lesson-script/1",
    id: `ls-${contentHash(contentModel).slice(0, 10)}`,
    contentModelRef: contentModel.id,
    beats: drafts.map((draft) => draft.beat),
    ...(lexicon ? { lexicon } : {}),
    ...(omittedSteps.length > 0 ? { omittedSteps } : {}),
    diagnostics,
  };
}

export function defineLessonScriptStage(capabilities: LessonScriptCapabilities = {}): PipelineStage<LessonScriptInput, LessonScript, LessonScriptCapabilities> {
  const policy = capabilities.policy;

  return {
    id: "lesson-script",
    kind: "pure",
    contractVersion: "1",
    implementationVersion: "2",
    dependencies: [{ stageId: "content-model", artifactKind: "content-model", schemaVersion: "content-model/1" }],
    input: z.object({ contentModel: ContentModelSchema, policy: z.custom<LessonScriptPolicy>().optional() }),
    output: LessonScriptSchema,
    capabilities,
    cache: { mode: "content", keyParts: [] },
    cacheExtras: () => ({ policy: policy ?? null }),
    failure: { retryableCodes: [], maxAttempts: 1 },
    artifactKind: "lesson-script",
    artifactSchemaVersion: "lesson-script/1",
    bind: (ports) => ({ contentModel: ports.deps["content-model"] as ContentModel, ...(policy ? { policy } : {}) }),

    async execute(_ctx, input) {
      const output = planLessonScript(input);
      return { status: "succeeded", output, diagnostics: output.diagnostics };
    },
  };
}
