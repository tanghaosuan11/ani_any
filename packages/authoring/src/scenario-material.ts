import {
  ContentModelSchema,
  LessonScriptSchema,
  ScenarioBundleSchema,
  ScenarioMaterialSchema,
  type ContentModel,
  type LessonScript,
  type PipelineStage,
  type ScenarioBundle,
  type ScenarioMaterial,
  type ScenarioMaterialStatus,
  type ScenarioTone,
  type ScenarioVisual,
} from "@aniany/contracts";
import { z } from "zod";

function statusFromTone(tone: ScenarioTone | undefined): ScenarioMaterialStatus | undefined {
  switch (tone) {
    case "success":
      return "positive";
    case "warn":
      return "warning";
    case "error":
      return "negative";
    case "neutral":
    case "primary":
      return "neutral";
    default:
      return undefined;
  }
}

function addedRefs(reveal: readonly (readonly string[])[]): string[] {
  return [...new Set(reveal.flat())];
}

function visualOf(visual: ScenarioVisual): ScenarioMaterial["panels"][number]["visual"] {
  return {
    groups: visual.columns.map((column) => ({
      id: column.id,
      ...(column.title ? { title: column.title } : {}),
      entityRefs: [...column.entities],
    })),
    entities: visual.entities.map((entity) => {
      const status = statusFromTone(entity.tone);
      return { id: entity.id, kind: entity.kind, label: entity.label, ...(status ? { status } : {}) };
    }),
    ...(visual.tags
      ? {
          tags: visual.tags.map((tag) => {
            const status = statusFromTone(tag.tone);
            return { id: tag.id, entity: tag.entity, text: tag.text, ...(status ? { status } : {}) };
          }),
        }
      : {}),
    ...(visual.relations
      ? {
          relations: visual.relations.map((relation) => {
            const status = statusFromTone(relation.tone);
            return {
              id: relation.id,
              from: relation.from,
              to: relation.to,
              ...(relation.label ? { label: relation.label } : {}),
              ...(status ? { status } : {}),
              ...(relation.blocked !== undefined ? { blocked: relation.blocked } : {}),
            };
          }),
        }
      : {}),
    ...(visual.marks ? { marks: visual.marks.map((mark) => ({ ...mark })) } : {}),
  };
}

/** 旧 ScenarioBundle/1 → ScenarioMaterial/2：列变语义分组，tone 变 status，reveal 变 addedRefs。 */
export function scenarioMaterialFromBundle(bundle: ScenarioBundle): ScenarioMaterial {
  return {
    schemaVersion: "scenario-bundle/2",
    id: bundle.id,
    panels: bundle.panels.map((panel) => ({
      stepRef: panel.stepRef,
      visual: visualOf(panel.visual),
      addedRefs: addedRefs(panel.reveal),
    })),
    ...(bundle.canvases
      ? {
          canvases: bundle.canvases.map((canvas) => ({
            id: canvas.id,
            visual: visualOf(canvas.visual),
            steps: canvas.steps.map((step) => ({
              stepRef: step.stepRef,
              addedRefs: addedRefs(step.reveal),
            })),
          })),
        }
      : {}),
    ...(bundle.diagnostics ? { diagnostics: bundle.diagnostics } : {}),
  };
}

function beatsByStep(lessonScript: LessonScript): Map<string, string[]> {
  const result = new Map<string, string[]>();
  for (const beat of lessonScript.beats) {
    const beats = result.get(beat.stepRef) ?? [];
    beats.push(beat.id);
    result.set(beat.stepRef, beats);
  }
  return result;
}

/** 只在 Step 恰好一个 Beat 时补 beatRef；多 Beat 由 Staging 决定落点。 */
export function attachScenarioBeatRefs(material: ScenarioMaterial, lessonScript: LessonScript): ScenarioMaterial {
  const beats = beatsByStep(lessonScript);
  const beatOf = (stepRef: string) => {
    const ids = beats.get(stepRef) ?? [];
    return ids.length === 1 ? ids[0] : undefined;
  };
  return {
    ...material,
    panels: material.panels.map((panel) => {
      const beatRef = panel.beatRef ?? beatOf(panel.stepRef);
      return { ...panel, ...(beatRef ? { beatRef } : {}) };
    }),
    ...(material.canvases
      ? {
          canvases: material.canvases.map((canvas) => ({
            ...canvas,
            steps: canvas.steps.map((step) => {
              const beatRef = step.beatRef ?? (step.stepRef ? beatOf(step.stepRef) : undefined);
              return { ...step, ...(beatRef ? { beatRef } : {}) };
            }),
          })),
        }
      : {}),
  };
}

export interface ScenarioMaterialInput {
  scenario: ScenarioBundle;
  lessonScript: LessonScript;
  contentModel: ContentModel;
}

/** 纯适配 Stage：旧 scenario-bundle + Lesson Script → ScenarioMaterial/2。 */
export function defineScenarioMaterialStage(): PipelineStage<ScenarioMaterialInput, ScenarioMaterial, Record<string, never>> {
  return {
    id: "scenario-material",
    kind: "pure",
    contractVersion: "1",
    implementationVersion: "1",
    dependencies: [
      { stageId: "scenario", artifactKind: "scenario-bundle", schemaVersion: "scenario-bundle/1" },
      { stageId: "lesson-script", artifactKind: "lesson-script", schemaVersion: "lesson-script/1" },
      { stageId: "content-model", artifactKind: "content-model", schemaVersion: "content-model/1" },
    ],
    input: z.object({ scenario: ScenarioBundleSchema, lessonScript: LessonScriptSchema, contentModel: ContentModelSchema }),
    output: ScenarioMaterialSchema,
    capabilities: {},
    cache: { mode: "content", keyParts: [] },
    failure: { retryableCodes: [], maxAttempts: 1 },
    artifactKind: "scenario-material",
    artifactSchemaVersion: "scenario-bundle/2",
    bind: (ports) => ({
      scenario: ports.deps["scenario"] as ScenarioBundle,
      lessonScript: ports.deps["lesson-script"] as LessonScript,
      contentModel: ports.deps["content-model"] as ContentModel,
    }),

    async execute(_ctx, input) {
      return {
        status: "succeeded",
        output: attachScenarioBeatRefs(scenarioMaterialFromBundle(input.scenario), input.lessonScript),
        diagnostics: [],
      };
    },
  };
}
