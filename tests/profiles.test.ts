import { describe, expect, it } from "vitest";
import { ScriptedChatModel } from "@aniany/models";
import { domainOptions, fallbackDomain, profileFor, resolveProfile, resolveProfileWithDecision } from "../scripts/lib/profiles";
import { resolveSceneRule } from "@aniany/authoring";

describe("领域 profiles", () => {
  it("注册 5 个 profile", () => {
    expect(domainOptions().map((d) => d.id)).toEqual(["physics", "circuit", "mechanics", "structured", "general"]);
    expect(profileFor("algebra").id).toBe("general");
    expect(profileFor("general").solvers?.map((pack) => pack.id)).toEqual(["algebra"]);
  });

  it("关键词兜底不串领域", () => {
    expect(fallbackDomain("画一个电池和电阻串联的电路")).toBe("circuit");
    expect(fallbackDomain("对斜面上的物块进行受力分析")).toBe("mechanics");
    expect(fallbackDomain("用表格对比两种制度的异同")).toBe("structured");
    expect(fallbackDomain("求解：汽车刹车后 6 s 内的位移")).toBe("general");
    expect(fallbackDomain("叶某涉嫌飞车抢夺，下列哪一选项正确")).toBe("general");
  });

  it("general 用独立 DomainPack", () => {
    expect(profileFor("general").domainPack.id).toBe("general");
    expect(profileFor("general").domainPack.semantic).toBeUndefined();
    expect(profileFor("general").domainPack.composition.layout?.default.template).toBe("flow");
    expect(profileFor("general").domainPack.direction?.objectScenes).toBe(true);
  });

  it("label/validate 来自 profile", () => {
    expect(profileFor("circuit").label).toBe("电路");
    expect(profileFor("mechanics").label).toBe("力学");
    expect(profileFor("structured").label).toBe("结构版式");
    expect(profileFor("physics").label).toBe("物理综合");
    expect(profileFor("general").label).toBe("通用");
    const withDiagram = { document: { scenes: [{ nodes: [{ componentType: "diagram" }] }] } } as never;
    const withoutDiagram = { document: { scenes: [{ nodes: [{ componentType: "text" }] }] } } as never;
    expect(profileFor("circuit").validate!(withDiagram)).toBeUndefined();
    expect(profileFor("circuit").validate!(withoutDiagram)).toContain("没有产出电路图");
    expect(profileFor("mechanics").validate!(withDiagram)).toBeUndefined();
    expect(profileFor("mechanics").validate!(withoutDiagram)).toContain("没有产出受力示意图");
  });

  it("LLM 选中的领域映射到 profile", async () => {
    const chat = new ScriptedChatModel("fake", () => ({ domain: "general" }));
    const profile = await resolveProfile({ chat }, "法律题");
    expect(profile.id).toBe("general");
  });

  it("路由决策带 source，供日志/审计", async () => {
    const chat = new ScriptedChatModel("fake", () => ({ domain: "general" }));
    const resolved = await resolveProfileWithDecision({ chat }, "法律题");
    expect(resolved.profile.id).toBe("general");
    expect(resolved.decision).toEqual({ domain: "general", source: "model" });
  });

  it("求解器解得出的题直接认领", async () => {
    // handler 一旦被调用就抛错，证明确定性 claim 命中后不再走 LLM 路由。
    const chat = new ScriptedChatModel("fake", () => {
      throw new Error("LLM 不应被调用");
    });
    const resolved = await resolveProfileWithDecision({ chat }, "解方程 2x + 3 = 7");
    expect(resolved.profile.id).toBe("general");
    expect(resolved.decision).toEqual({ domain: "general", source: "solver" });
  });

  it("候选里没有代数，答 algebra 落通用", async () => {
    let offered = "";
    const chat = new ScriptedChatModel("fake", (request) => ((offered = request.user), { domain: "algebra" }));
    const resolved = await resolveProfileWithDecision({ chat }, "一辆汽车以 20 m/s 的速度行驶，紧急刹车后加速度大小为 4 m/s²，求 6 s 内的位移。");
    expect(offered).not.toContain("algebra");
    expect(resolved.profile.id).toBe("general");
    expect(resolved.decision.source).toBe("fallback");
  });

  it("按意图选结构化版式", () => {
    const policy = profileFor("structured").domainPack.composition.layout!;
    const scene = {
      id: "s1",
      role: "develop",
      beats: [
        {
          id: "b1",
          contentStepRef: "s1",
          semanticRefs: [],
          visual: { requiredCapabilities: [], preferredCapabilities: [], emphasisRefs: [] },
          narration: { text: "讲解", sentences: ["讲解"], claimRefs: [], semanticRefs: [] },
          interactionIntents: [],
        },
      ],
    };
    const content = (intent: string, kind: string, layout?: "table" | "compare" | "timeline") =>
      ({ kind, frame: { intent }, steps: [], ...(layout ? { layout } : {}) }) as never;
    expect(resolveSceneRule(scene as never, content("explain", "narrative", "timeline"), policy).layout.template).toBe("timeline");
    expect(resolveSceneRule(scene as never, content("explain", "narrative", "table"), policy).layout.template).toBe("table");
    expect(resolveSceneRule(scene as never, content("compare", "comparative"), policy).layout.template).toBe("compare");
    expect(resolveSceneRule(scene as never, content("explain", "comparative"), policy).layout.template).toBe("table");
    expect(resolveSceneRule(scene as never, content("explain", "procedural"), policy).layout.template).toBe("timeline");
  });

  it("电路+力学同现才认领物理综合", async () => {
    const chat = new ScriptedChatModel("fake", () => {
      throw new Error("LLM 不应被调用");
    });
    const combined = await resolveProfileWithDecision(
      { chat },
      "画出斜面上物块的受力示意图，并画出电池、电阻、灯泡串联的电路图"
    );
    expect(combined.profile.id).toBe("physics");
    expect(combined.decision).toEqual({ domain: "physics", source: "keyword" });
    const circuit = await resolveProfileWithDecision({ chat }, "画一个电池和电阻串联的电路");
    expect(circuit.profile.id).toBe("circuit");
  });

  it("电路关键词固定走 circuit", async () => {
    const chat = new ScriptedChatModel("fake", () => {
      throw new Error("LLM 不应被调用");
    });
    const resolved = await resolveProfileWithDecision({ chat }, "画一个电池和电阻串联的电路");
    expect(resolved.profile.id).toBe("circuit");
    expect(resolved.decision).toEqual({ domain: "circuit", source: "keyword" });
  });

  it("电池比较与万用表题不抢电路", () => {
    const circuit = profileFor("circuit");
    expect(circuit.claims?.("比较锂电池、铅酸电池和钠离子电池的主要优缺点")).toBe(false);
    expect(circuit.claims?.("如何用万用表测量一个电阻的阻值")).toBe(false);
    expect(circuit.claims?.("画一个电池和电阻串联的电路")).toBe(true);
  });

  it("模型误选电路时退回通用", async () => {
    const chat = new ScriptedChatModel("fake", () => ({ domain: "circuit" }));
    const resolved = await resolveProfileWithDecision({ chat }, "如何用万用表测量一个电阻的阻值");
    expect(resolved.profile.id).toBe("general");
    expect(resolved.decision).toEqual({ domain: "general", source: "fallback" });
  });

  it("要受力图的题固定走 mechanics", async () => {
    const chat = new ScriptedChatModel("fake", () => {
      throw new Error("LLM 不应被调用");
    });
    const resolved = await resolveProfileWithDecision({ chat }, "画出静止在水平地面上的物块的受力示意图");
    expect(resolved.profile.id).toBe("mechanics");
    expect(resolved.decision).toEqual({ domain: "mechanics", source: "keyword" });
  });
});
