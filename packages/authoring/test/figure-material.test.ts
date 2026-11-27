import { describe, expect, it } from "vitest";
import type { FigurePlanBundle } from "@aniany/contracts";
import { FigureMaterialBundleSchema } from "@aniany/contracts";
import { defineFigureMaterialStage, figureMaterialFromBundle } from "../src/figure-material";

const bundle: FigurePlanBundle = {
  schemaVersion: "figure-plan-bundle/1",
  id: "fb-1",
  domain: "circuit",
  plans: [
    {
      beatId: "beat-s1",
      domain: "circuit",
      plan: {
        schemaVersion: "figure-plan/1",
        domain: "circuit",
        archetype: "schematic",
        entities: [
          { id: "b1", role: "battery", symbol: "battery", label: "电池", style: { stroke: "line.strong" } },
          { id: "r1", role: "resistor", symbol: "resistor", label: "电阻" },
        ],
        relations: [{ id: "e1", from: { entity: "b1" }, to: { entity: "r1" }, kind: "wire", style: { width: "2" } }],
        annotations: [{ id: "a1", target: { entity: "b1" }, text: "电源", placement: "above" }],
        interactions: [{ id: "i1", target: "b1", trigger: "click", effect: "reveal" }],
        layout: { mode: "rail", direction: "horizontal" },
      },
    },
  ],
};

describe("FigureMaterial 转换", () => {
  it("只保留领域结构与标注文本", () => {
    const material = figureMaterialFromBundle(bundle);
    expect(FigureMaterialBundleSchema.safeParse(material).success).toBe(true);
    const plan = material.plans[0]!.plan;
    expect(plan.entities.map((entity) => entity.id)).toEqual(["b1", "r1"]);
    expect(plan.entities[0]).not.toHaveProperty("style");
    expect(plan.relations[0]).not.toHaveProperty("style");
    expect(plan.annotations?.[0]).not.toHaveProperty("placement");
    expect(plan).not.toHaveProperty("archetype");
    expect(plan).not.toHaveProperty("layout");
    expect(plan).not.toHaveProperty("interactions");
    expect(material.plans[0]!.domain).toBe("circuit");
    expect(material.plans[0]!.beatRef).toBe("beat-s1");
  });

  it("适配 Stage 输出合法 FigureMaterial", async () => {
    const stage = defineFigureMaterialStage();
    const outcome = await stage.execute(undefined as never, { figurePlan: bundle });
    expect(outcome.status).toBe("succeeded");
    if (outcome.status !== "succeeded") return;
    expect(FigureMaterialBundleSchema.safeParse(outcome.output).success).toBe(true);
    expect(stage.artifactKind).toBe("figure-material");
    expect(stage.artifactSchemaVersion).toBe("figure-plan-bundle/2");
  });
});
