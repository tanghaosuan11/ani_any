import { describe, expect, it } from "vitest";
import type { FigureMaterialBundle } from "@aniany/contracts";
import { compileDocument } from "@aniany/engine";
import { defineStagingStage, planLessonScript, resolveVisualEnvironment } from "@aniany/authoring";
import { circuitDomainPack, mechanicsDomainPack } from "@aniany/domains";
import {
  circuitCapabilities,
  circuitCatalog,
  circuitCompileSettings,
  circuitComponents,
  mechanicsCapabilities,
  mechanicsCatalog,
  mechanicsCompileSettings,
  mechanicsComponents,
} from "@aniany/domains/profiles";
import { goldenCases } from "./fixtures/golden";

const figureMaterial: FigureMaterialBundle = {
  schemaVersion: "figure-plan-bundle/2",
  id: "figure-test",
  domain: "circuit",
  plans: [
    {
      stepRef: "s1",
      domain: "circuit",
      plan: {
        entities: [
          { id: "b1", role: "battery", symbol: "battery" },
          { id: "r1", role: "resistor", symbol: "resistor" },
          { id: "l1", role: "lamp", symbol: "lamp" },
        ],
        relations: [
          { id: "w1", from: { entity: "b1", port: "b" }, to: { entity: "r1", port: "a" }, kind: "wire" },
          { id: "w2", from: { entity: "r1", port: "b" }, to: { entity: "l1", port: "b" }, kind: "wire" },
          { id: "w3", from: { entity: "l1", port: "a" }, to: { entity: "b1", port: "a" }, kind: "wire" },
        ],
      },
    },
  ],
};

const mechanicsMaterial: FigureMaterialBundle = {
  schemaVersion: "figure-plan-bundle/2",
  id: "figure-mechanics",
  domain: "mechanics",
  plans: [
    {
      stepRef: "s1",
      domain: "mechanics",
      plan: {
        entities: [
          { id: "body", symbol: "block", label: "木块" },
          { id: "surface", symbol: "incline", data: { rotate: 30 } },
          { id: "g", symbol: "forceArrow", role: "gravity" },
          { id: "n", symbol: "forceArrow", role: "normal" },
          { id: "f", symbol: "forceArrow", role: "friction" },
        ],
        relations: [],
      },
    },
  ],
};

describe("领域图物料：Lesson Script → Staging → Compile", () => {
  it("编译电路图节点", async () => {
    const contentModel = goldenCases[0]!.contentModel;
    const lessonScript = planLessonScript({ contentModel });
    const environment = resolveVisualEnvironment({
      catalog: circuitCatalog(),
      components: circuitComponents(),
      capability: circuitCapabilities(),
    });
    const stage = defineStagingStage({
      environment,
      components: circuitComponents(),
      ...(circuitDomainPack.composition.composeProps
        ? { composeProps: circuitDomainPack.composition.composeProps }
        : {}),
    });
    const outcome = await stage.execute(undefined as never, { lessonScript, contentModel, figureMaterial });
    expect(outcome.status).toBe("succeeded");
    if (outcome.status !== "succeeded") return;

    const scene = outcome.output.document.scenes[0]!;
    expect(scene.nodes.some((node) => node.componentType === "diagram")).toBe(true);
    const compiled = compileDocument(outcome.output.document, circuitCompileSettings());
    expect(compiled.issues.filter((issue) => issue.severity === "error")).toEqual([]);
    expect(compiled.ok).toBe(true);
  });

  it("编译受力图节点", async () => {
    const contentModel = goldenCases[0]!.contentModel;
    const lessonScript = planLessonScript({ contentModel });
    const environment = resolveVisualEnvironment({
      catalog: mechanicsCatalog(),
      components: mechanicsComponents(),
      capability: mechanicsCapabilities(),
    });
    const stage = defineStagingStage({
      environment,
      components: mechanicsComponents(),
      ...(mechanicsDomainPack.composition.composeProps
        ? { composeProps: mechanicsDomainPack.composition.composeProps }
        : {}),
    });
    const outcome = await stage.execute(undefined as never, { lessonScript, contentModel, figureMaterial: mechanicsMaterial });
    expect(outcome.status).toBe("succeeded");
    if (outcome.status !== "succeeded") return;

    const scene = outcome.output.document.scenes[0]!;
    expect(scene.nodes.some((node) => node.componentType === "diagram")).toBe(true);
    const compiled = compileDocument(outcome.output.document, mechanicsCompileSettings());
    expect(compiled.issues.filter((issue) => issue.severity === "error")).toEqual([]);
    expect(compiled.ok).toBe(true);
  });
});
