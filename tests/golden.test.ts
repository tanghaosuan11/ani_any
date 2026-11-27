import { describe, expect, it } from "vitest";
import { ContentModelSchema, KnowledgePackSchema } from "@aniany/contracts";
import { goldenCases } from "./fixtures/golden";

describe("golden corpus 自检", () => {
  it("案例的产物通过合同校验", () => {
    for (const c of goldenCases) {
      expect(KnowledgePackSchema.safeParse(c.knowledge).success, c.id + " knowledge").toBe(true);
      expect(ContentModelSchema.safeParse(c.contentModel).success, c.id + " contentModel").toBe(true);
    }
  });

  it("每个案例都有步骤与目标", () => {
    for (const c of goldenCases) {
      expect((c.contentModel.steps ?? []).length).toBeGreaterThan(2);
      expect(c.contentModel.target).toBeDefined();
    }
  });
});
