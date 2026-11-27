import { describe, expect, it } from "vitest";
import type { DirectionPolicy, LayoutPolicy } from "../src/index";
import { lessonScriptPolicyFromDirection, stagingPolicyFromDirection } from "../src/index";

const policy: DirectionPolicy = {
  id: "demo",
  version: "3",
  roleRules: [{ role: "verify", match: "验证" }],
  beatSplitRules: [{ match: "移项", mode: "clauses" }],
  practice: { fill: "auto", assignment: "off", text: "auto" },
  introduceKnowledge: true,
  hedgeUnverified: true,
  limits: { maxKnowledgeConcepts: 2, maxScenes: 4 },
  visualCapabilities: ["visual.steps"],
  visualRules: [{ when: { kind: "derivation" }, capabilities: ["visual.equation.transform"] }],
  objectScenes: true,
};

const layout: LayoutPolicy = {
  id: "layout.demo",
  version: "1",
  default: { template: "center" },
};

describe("LessonScriptPolicy 拆分", () => {
  it("只继承教学字段", () => {
    const split = lessonScriptPolicyFromDirection(policy);
    expect(split.id).toBe("demo.lesson-script");
    expect(split.version).toBe("3");
    expect(split.roleRules).toEqual(policy.roleRules);
    expect(split.beatSplitRules).toEqual(policy.beatSplitRules);
    expect(split.practice).toEqual(policy.practice);
    expect(split.introduceKnowledge).toBe(true);
    expect(split.hedgeUnverified).toBe(true);
    expect(split.limits).toEqual({ maxKnowledgeConcepts: 2 });
    expect(split).not.toHaveProperty("visualCapabilities");
    expect(split).not.toHaveProperty("visualRules");
    expect(split).not.toHaveProperty("objectScenes");
  });

  it("无策略时给默认身份", () => {
    const split = lessonScriptPolicyFromDirection();
    expect(split.id).toBe("lesson-script.default");
    expect(split.version).toBe("1");
  });
});

describe("StagingPolicy 拆分", () => {
  it("只继承视觉与容量字段", () => {
    const split = stagingPolicyFromDirection(policy, layout);
    expect(split.id).toBe("demo.staging");
    expect(split.version).toBe("3");
    expect(split.visualCapabilities).toEqual(["visual.steps"]);
    expect(split.visualRules).toEqual(policy.visualRules);
    expect(split.objectScenes).toBe(true);
    expect(split.layout).toEqual(layout);
    expect(split.limits).toEqual({ maxScenes: 4 });
    expect(split).not.toHaveProperty("roleRules");
    expect(split).not.toHaveProperty("beatSplitRules");
    expect(split).not.toHaveProperty("practice");
    expect(split).not.toHaveProperty("introduceKnowledge");
    expect(split).not.toHaveProperty("hedgeUnverified");
  });

  it("无策略时给默认身份", () => {
    const split = stagingPolicyFromDirection();
    expect(split.id).toBe("staging.default");
    expect(split.version).toBe("1");
  });
});
