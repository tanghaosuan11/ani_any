import { describe, expect, it } from "vitest";
import type { FigureMaterialPlan } from "@aniany/contracts";
import { figureArchetypeOf } from "../src/figure-archetype";

const empty: FigureMaterialPlan = { entities: [{ id: "e1" }], relations: [] };
const linked: FigureMaterialPlan = {
  entities: [{ id: "e1" }, { id: "e2" }],
  relations: [{ id: "r1", from: { entity: "e1" }, to: { entity: "e2" }, kind: "link" }],
};

describe("Figure archetype", () => {
  it("电路与力学用 schematic", () => {
    expect(figureArchetypeOf("circuit", linked)).toBe("schematic");
    expect(figureArchetypeOf("mechanics", empty)).toBe("schematic");
  });

  it("时间轴与数据领域保留语义", () => {
    expect(figureArchetypeOf("timeline", empty)).toBe("timeline");
    expect(figureArchetypeOf("plot", empty)).toBe("data");
  });

  it("通用领域按关系选择", () => {
    expect(figureArchetypeOf("generic", linked)).toBe("schematic");
    expect(figureArchetypeOf("generic", empty)).toBe("composition");
  });
});
