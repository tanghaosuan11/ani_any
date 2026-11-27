import { describe, expect, it } from "vitest";
import type { ComponentSnapshot, DirectionPlan, LayoutPolicy } from "@aniany/contracts";
import { textRecipe } from "@aniany/contracts/testing";
import { plotRecipe } from "@aniany/components";
import { goldenCases } from "../../../tests/fixtures/golden";
import { defineCompositionStage } from "../src/composition";

const components: ComponentSnapshot = {
  schemaVersion: "component-snapshot/1",
  id: "cs",
  targetProfile: "web",
  components: [
    textRecipe("text", { implements: ["visual.text"] }),
    textRecipe("equation", { implements: ["visual.equation.transform"] }),
  ],
  contentHash: "cs",
};

function plan(): DirectionPlan {
  return {
    schemaVersion: "direction-plan/1",
    id: "dp",
    contentModelRef: "cm",
    scenes: [
      {
        id: "s1",
        role: "develop",
        beats: [
          {
            id: "b1",
            contentStepRef: "s1",
            semanticRefs: [],
            visual: { requiredCapabilities: ["visual.text"], preferredCapabilities: [], emphasisRefs: [] },
            narration: { text: "甲", sentences: ["甲"], claimRefs: [], semanticRefs: [] },
            interactionIntents: [],
          },
        ],
      },
    ],
    diagnostics: [],
  };
}

const contentModel = goldenCases[0]!.contentModel; // kind = computed（公式题）

describe("composition 布局策略（C）", () => {
  it("default=flow 写入 template", async () => {
    const policy: LayoutPolicy = { id: "p", version: "1", default: { template: "flow", widthBudget: "wide" } };
    const stage = defineCompositionStage({ components, layoutPolicy: policy });
    const out = await stage.execute(undefined as never, { directionPlan: plan(), contentModel, components, patterns: [] });
    expect(out.status).toBe("succeeded");
    if (out.status !== "succeeded") return;
    expect(out.output.document.scenes[0]!.layout).toMatchObject({ template: "flow", widthBudget: "wide" });
  });

  it("无策略时默认 center", async () => {
    const stage = defineCompositionStage({ components });
    const out = await stage.execute(undefined as never, { directionPlan: plan(), contentModel, components, patterns: [] });
    expect(out.status).toBe("succeeded");
    if (out.status !== "succeeded") return;
    expect(out.output.document.scenes[0]!.layout.template).toBe("center");
  });

  it("带标题带的模板自动生成 title 节点", async () => {
    const stage = defineCompositionStage({ components });
    const p = plan();
    // 公式 beat → hasFormula → derivation。
    p.scenes[0]!.beats[0] = { ...p.scenes[0]!.beats[0]!, formula: "2x = 4", contentStepRef: "s2", heading: "移项" };
    const out = await stage.execute(undefined as never, { directionPlan: p, contentModel, components, patterns: [] });
    expect(out.status).toBe("succeeded");
    if (out.status !== "succeeded") return;
    const scene = out.output.document.scenes[0]!;
    expect(scene.layout.template).toBe("derivation");
    const title = scene.nodes.find((n) => n.layoutIntent?.region === "title");
    expect(title?.id).toBe("title-s1");
    // composition 只给语义角色，不写字号 / 颜色。
    expect(title?.props).toEqual({ text: "01 · 移项", textRole: "scene-heading" });
  });

  it("两个意图原样写入 scene.layout", async () => {
    const policy: LayoutPolicy = { id: "p", version: "1", default: { template: "center", contentFit: "fill", overflow: "pan" } };
    const stage = defineCompositionStage({ components, layoutPolicy: policy });
    const out = await stage.execute(undefined as never, { directionPlan: plan(), contentModel, components, patterns: [] });
    expect(out.status).toBe("succeeded");
    if (out.status !== "succeeded") return;
    expect(out.output.document.scenes[0]!.layout).toMatchObject({ template: "center", contentFit: "fill", overflow: "pan" });
  });

  it("titleBand 声明标题带，不进布局意图", async () => {
    const policy: LayoutPolicy = { id: "p", version: "1", default: { template: "center" }, rules: [{ when: {}, layout: { template: "center" }, titleBand: true }] };
    const stage = defineCompositionStage({ components, layoutPolicy: policy });
    const p = plan();
    p.scenes[0]!.beats[0] = { ...p.scenes[0]!.beats[0]!, contentStepRef: "s2", heading: "移项" };
    const out = await stage.execute(undefined as never, { directionPlan: p, contentModel, components, patterns: [] });
    expect(out.status).toBe("succeeded");
    if (out.status !== "succeeded") return;
    expect(out.output.document.scenes[0]!.nodes.some((n) => n.layoutIntent?.region === "title")).toBe(true);
    expect(out.output.document.scenes[0]!.layout).toEqual({ template: "center" });
  });

  it("材料拍的结构化事实作为题板侧栏", async () => {
    const comps: ComponentSnapshot = {
      ...components,
      components: [...components.components, textRecipe("board", { implements: ["visual.board"] }), plotRecipe("plot")],
    };
    const p = plan();
    p.scenes[0]!.beats[0] = {
      ...p.scenes[0]!.beats[0]!,
      visual: { requiredCapabilities: ["visual.plot"], preferredCapabilities: [], emphasisRefs: [], focus: "material" },
    };
    const cm = {
      ...contentModel,
      material: [{ id: "stem", kind: "stem" as const, text: "题" }],
      plots: [{ kind: "numberline" as const, id: "plot-1", stepRef: "s1", label: "5 s 与 6 s", points: [{ value: 5 }, { value: 6 }] }],
    };
    const stage = defineCompositionStage({
      components: comps,
      composeProps: (_beat, componentType, _plan, context) =>
        componentType === "plot" ? context?.contentModel.plots?.[0] : undefined,
    });
    const out = await stage.execute(undefined as never, { directionPlan: p, contentModel: cm, components: comps, patterns: [] });
    if (out.status !== "succeeded") throw new Error("失败");
    expect(out.output.document.scenes[0]!.nodes.map((node) => [node.componentType, node.layoutIntent?.region])).toEqual([
      ["board", "board"],
      ["plot", "aside"],
    ]);
  });

  it("材料拍的关键答案仍生成卡片", async () => {
    const comps: ComponentSnapshot = {
      ...components,
      components: [...components.components, textRecipe("board", { implements: ["visual.board"] })],
    };
    const p = plan();
    p.scenes[0]!.beats[0] = {
      ...p.scenes[0]!.beats[0]!,
      visual: { requiredCapabilities: ["visual.text"], preferredCapabilities: [], emphasisRefs: [], focus: "material", salience: "key" },
    };
    const cm = { ...contentModel, material: [{ id: "stem", kind: "stem" as const, text: "题" }], steps: [{ id: "s1", kind: "conclusion" as const, description: "答案" }] };
    const stage = defineCompositionStage({ components: comps });
    const out = await stage.execute(undefined as never, { directionPlan: p, contentModel: cm, components: comps, patterns: [] });
    if (out.status !== "succeeded") throw new Error("失败");
    expect(out.output.document.scenes[0]!.nodes.find((node) => node.componentType === "text")?.props).toMatchObject({ textRole: "body.key" });
    expect(out.output.document.scenes[0]!.beats[0]!.subtitle).toBe(false);
  });

  it("题板已标答案时不再生成答案卡", async () => {
    const comps: ComponentSnapshot = {
      ...components,
      components: [...components.components, textRecipe("board", { implements: ["visual.board"] })],
    };
    const p = plan();
    p.scenes[0]!.beats[0] = {
      ...p.scenes[0]!.beats[0]!,
      visual: {
        requiredCapabilities: ["visual.text"],
        preferredCapabilities: [],
        emphasisRefs: [],
        focus: "material",
        salience: "key",
        annotations: [{ anchor: { spanId: "stem", start: 0, end: 1, exact: true }, meaning: "answer" }],
      },
    };
    const cm = { ...contentModel, material: [{ id: "stem", kind: "stem" as const, text: "题" }], steps: [{ id: "s1", kind: "conclusion" as const, description: "答案" }] };
    const stage = defineCompositionStage({ components: comps });
    const out = await stage.execute(undefined as never, { directionPlan: p, contentModel: cm, components: comps, patterns: [] });
    if (out.status !== "succeeded") throw new Error("失败");
    expect(out.output.document.scenes[0]!.nodes.some((node) => node.componentType === "text")).toBe(false);
  });

  it("salience=key 用 key 角色", async () => {
    const stage = defineCompositionStage({ components });
    const p = plan();
    const base = p.scenes[0]!.beats[0]!;
    p.scenes[0]!.beats = [
      { ...base, id: "b1", formula: "x = 2", visual: { requiredCapabilities: ["visual.equation.transform"], preferredCapabilities: [], emphasisRefs: [], salience: "key" } },
      { ...base, id: "b2", narration: { ...base.narration, text: "所以答案是 2" }, visual: { ...base.visual, salience: "key" } },
      { ...base, id: "b3", narration: { ...base.narration, text: "普通一句" } },
    ];
    const out = await stage.execute(undefined as never, { directionPlan: p, contentModel, components, patterns: [] });
    if (out.status !== "succeeded") throw new Error("失败");
    const roles = out.output.document.scenes[0]!.nodes.filter((n) => n.layoutIntent?.region !== "title").map((n) => [n.id, n.props.textRole]);
    expect(roles).toEqual([
      ["n-b1", "formula.key"],
      ["n-b2", "body.key"],
      ["n-b3", undefined],
    ]);
  });

  it("相邻 beat 内容相同只留一个节点", async () => {
    const stage = defineCompositionStage({ components });
    const p = plan();
    // 导演给公式 beat 的能力是方程变换（composition 按能力挑组件）。
    const base = { ...p.scenes[0]!.beats[0]!, visual: { requiredCapabilities: ["visual.equation.transform"], preferredCapabilities: [], emphasisRefs: [] } };
    p.scenes[0]!.beats = [
      { ...base, id: "b1", formula: "x = 2", contentStepRef: "s4" },
      { ...base, id: "b2", formula: "x = 2", contentStepRef: "s5" },
      { ...base, id: "b3", formula: "x = 3", contentStepRef: "s5" },
    ];
    const out = await stage.execute(undefined as never, { directionPlan: p, contentModel, components, patterns: [] });
    expect(out.status).toBe("succeeded");
    if (out.status !== "succeeded") return;
    const scene = out.output.document.scenes[0]!;
    const content = scene.nodes.filter((n) => n.layoutIntent?.region !== "title").map((n) => n.id);
    expect(content).toEqual(["n-b1", "n-b3"]);
    expect(scene.beats.map((b) => b.id)).toEqual(["b1", "b2", "b3"]);
  });

  it("composeProps 产出 spec", async () => {
    const withDiagram: ComponentSnapshot = {
      ...components,
      components: [...components.components, textRecipe("diagram", { category: "diagram", implements: ["visual.diagram.circuit"] })],
    };
    const p = plan();
    p.scenes[0]!.beats[0]!.visual.requiredCapabilities = ["visual.diagram.circuit"];
    const stage = defineCompositionStage({
      components: withDiagram,
      composeProps: (_beat, componentType) =>
        componentType === "diagram"
          ? { canvas: { width: 400, height: 200 }, symbols: [], connectors: [] }
          : undefined,
    });
    const out = await stage.execute(undefined as never, { directionPlan: p, contentModel, components: withDiagram, patterns: [] });
    expect(out.status).toBe("succeeded");
    if (out.status !== "succeeded") return;
    const node = out.output.document.scenes[0]!.nodes[0]!;
    expect(node.componentType).toBe("diagram");
    expect(node.props).toMatchObject({ canvas: { width: 400, height: 200 } });
  });
});

describe("composition 示意图没有可用计划", () => {
  it("示意图 beat 没有可用计划时退回文字，不丢画面", async () => {
    const withDiagram: ComponentSnapshot = {
      ...components,
      components: [...components.components, textRecipe("diagram", { category: "diagram", implements: ["visual.diagram.circuit"] })],
    };
    const p = plan();
    p.scenes[0]!.beats[0]!.visual.requiredCapabilities = ["visual.diagram.circuit"];
    const stage = defineCompositionStage({ components: withDiagram });
    const out = await stage.execute(undefined as never, { directionPlan: p, contentModel, components: withDiagram, patterns: [] });
    expect(out.status).toBe("succeeded");
    if (out.status !== "succeeded") return;
    const node = out.output.document.scenes[0]!.nodes[0]!;
    expect(node.componentType).toBe("text");
    expect(node.props).toMatchObject({ text: "甲" });
  });
});

describe("composition 题板：讲解材料 → 题板节点", () => {
  const withBoard: ComponentSnapshot = {
    ...components,
    components: [
      ...components.components,
      { ...textRecipe("board"), implements: ["visual.board"] },
      { ...textRecipe("annotation"), implements: ["visual.annotation"] },
    ],
  };
  const anchor = { spanId: "opt-A", start: 1, end: 3, exact: true };
  /** 首个 beat 以讲解材料为画面主体（由 direction 给出）。 */
  const onMaterial = (): DirectionPlan => {
    const p = plan();
    p.scenes[0]!.beats[0]!.visual.focus = "material";
    return p;
  };
  /** 首个 beat 带一个标注意图（由 direction 给出：含义 + 锚点）。 */
  const annotated = (): DirectionPlan => {
    const p = onMaterial();
    p.scenes[0]!.beats[0]!.visual.annotations = [{ anchor, meaning: "correct" }];
    return p;
  };
  const material = {
    ...contentModel,
    kind: "narrative" as const,
    material: [
      { id: "stem", kind: "stem" as const, text: "关于再审，下列说法正确的是？" },
      { id: "opt-A", kind: "option" as const, label: "A", text: "应另行组成合议庭" },
    ],
    steps: [{ id: "s1", title: "选项 A", description: "理由", verdict: "correct" as const, subject: "A", refs: [{ spanId: "opt-A", start: 1, end: 3, exact: true }] }],
  };

  it("引用材料的幕用 board，题板常驻", async () => {
    const stage = defineCompositionStage({ components: withBoard });
    const out = await stage.execute(undefined as never, { directionPlan: annotated(), contentModel: material, components: withBoard, patterns: [] });
    if (out.status !== "succeeded") throw new Error("失败");
    const scene = out.output.document.scenes[0]!;
    expect(scene.layout.template).toBe("board");
    const board = scene.nodes.find((n) => n.layoutIntent?.region === "board")!;
    expect(board).toMatchObject({ id: "board-s1", beatId: "b1", componentType: "board" });
    const props = board.props as { blocks: Array<{ id: string; text: string }>; marks: Array<{ id: string; block: string; start: number; end: number }> };
    expect(props.blocks).toEqual([
      { id: "stem", text: "关于再审，下列说法正确的是？" },
      { id: "opt-A", text: "A. 应另行组成合议庭" },
    ]);
    const mark = props.marks[0]!;
    expect(mark).toMatchObject({ id: "opt-A@1-3", block: "opt-A" });
    expect(props.blocks[1]!.text.slice(mark.start, mark.end)).toBe("另行");
    // 标注节点：依附在题板子部件上、随所属 beat 出现，判分用浅底块；排在题板之后（画在上层）。
    expect(scene.nodes.find((n) => n.id === "mark-b1-0")).toMatchObject({
      beatId: "b1",
      componentType: "annotation",
      props: { shape: "marker", colorToken: "accent.successSoft", meaning: "correct" },
      layoutIntent: { attach: { node: "board-s1", part: "opt-A@1-3" } },
    });
    // 选项判为正确：标签旁打勾，与标注同一拍出现。
    expect(scene.nodes.find((n) => n.id === "mark-b1-0-glyph")).toMatchObject({
      beatId: "b1",
      props: { shape: "tick", colorToken: "accent.success" },
      layoutIntent: { attach: { node: "board-s1", part: "opt-A@label" } },
    });
    const labelPart = props.marks.find((m) => m.id === "opt-A@label")!;
    expect(props.blocks[1]!.text.slice(labelPart.start, labelPart.end)).toBe("A");
    // 以讲解材料为主体的幕：分镜只用标注 + 旁白，不另生成讲解卡（避免与字幕重复）。
    expect(scene.nodes.map((n) => n.id)).toEqual(["board-s1", "mark-b1-0", "mark-b1-0-glyph"]);
    // 题板与标注都不进 nodeBindings（覆盖按 step → beat 追踪）。
    expect(out.output.nodeBindings).toEqual([]);
  });

  it("题板子部件只来自标注意图", async () => {
    const stage = defineCompositionStage({ components: withBoard });
    const out = await stage.execute(undefined as never, { directionPlan: onMaterial(), contentModel: material, components: withBoard, patterns: [] });
    if (out.status !== "succeeded") throw new Error("失败");
    const scene = out.output.document.scenes[0]!;
    expect(scene.nodes.find((n) => n.id === "board-s1")!.props).not.toHaveProperty("marks");
    expect(scene.nodes.some((n) => n.layoutIntent?.attach)).toBe(false);
  });

  it("缺 board 组件时不生成题板", async () => {
    const stage = defineCompositionStage({ components });
    const out = await stage.execute(undefined as never, { directionPlan: onMaterial(), contentModel: material, components, patterns: [] });
    if (out.status !== "succeeded") throw new Error("失败");
    expect(out.output.document.scenes[0]!.nodes.some((n) => n.layoutIntent?.region === "board")).toBe(false);
  });

  it("材料焦点幕生成题板；其余照常讲解", async () => {
    const p = annotated();
    const first = p.scenes[0]!.beats[0]!;
    p.scenes[0]!.beats.push({ ...first, id: "b2", contentStepRef: "s-r", visual: { requiredCapabilities: ["visual.text"], preferredCapabilities: [], emphasisRefs: [] } });
    const stage = defineCompositionStage({ components: withBoard });
    const out = await stage.execute(undefined as never, { directionPlan: p, contentModel: material, components: withBoard, patterns: [] });
    if (out.status !== "succeeded") throw new Error("失败");
    const scene = out.output.document.scenes[0]!;
    expect(scene.layout.template).toBe("board");
    expect(scene.nodes.map((n) => n.id)).toEqual(["board-s1", "n-b2", "mark-b1-0", "mark-b1-0-glyph"]);

    const noFocus = await stage.execute(undefined as never, { directionPlan: plan(), contentModel: material, components: withBoard, patterns: [] });
    if (noFocus.status !== "succeeded") throw new Error("失败");
    expect(noFocus.output.document.scenes[0]!.nodes.some((n) => n.layoutIntent?.region === "board")).toBe(false);
  });

  it("复盘：答案圈选项，回顾锚点强调", async () => {
    const p = annotated();
    const first = p.scenes[0]!.beats[0]!;
    p.scenes[0]!.beats.push({
      ...first,
      id: "b2",
      contentStepRef: "s-c",
      visual: {
        ...first.visual,
        annotations: [{ anchor: { spanId: "opt-A", start: 0, end: 8, exact: true }, meaning: "answer" }],
        revisit: [anchor],
      },
    });
    const stage = defineCompositionStage({ components: withBoard });
    const out = await stage.execute(undefined as never, { directionPlan: p, contentModel: material, components: withBoard, patterns: [] });
    if (out.status !== "succeeded") throw new Error("失败");
    const scene = out.output.document.scenes[0]!;
    const props = scene.nodes.find((n) => n.id === "board-s1")!.props as { blocks: Array<{ text: string }>; marks: Array<{ id: string; start: number; end: number }> };
    const label = props.marks.find((m) => m.id === "opt-A@label")!;
    expect(props.blocks[1]!.text.slice(label.start, label.end)).toBe("A");
    expect(scene.nodes.find((n) => n.id === "mark-b2-0")).toMatchObject({
      props: { shape: "circle", colorToken: "accent.success", meaning: "answer" },
      layoutIntent: { attach: { node: "board-s1", part: "opt-A@label" } },
    });
    expect(scene.beats.map((b) => b.emphasis)).toEqual([undefined, ["mark-b1-0"]]);
  });

  it("勾叉只给选项，同一选项只打一个", async () => {
    const p = annotated();
    p.scenes[0]!.beats[0]!.visual.annotations = [
      { anchor, meaning: "error" },
      { anchor: { spanId: "opt-A", start: 3, end: 5, exact: true }, meaning: "error" },
      { anchor: { spanId: "stem", start: 0, end: 2, exact: true }, meaning: "key" },
      { anchor: { spanId: "opt-A", start: 0, end: 1, exact: true }, meaning: "trap" },
    ];
    const stage = defineCompositionStage({ components: withBoard });
    const out = await stage.execute(undefined as never, { directionPlan: p, contentModel: material, components: withBoard, patterns: [] });
    if (out.status !== "succeeded") throw new Error("失败");
    const glyphs = out.output.document.scenes[0]!.nodes.filter((n) => n.id.endsWith("-glyph"));
    expect(glyphs.map((n) => [n.id, (n.props as { shape: string }).shape])).toEqual([["mark-b1-0-glyph", "cross"]]);
  });

  it("情景面板是首拍浮层，分批映射旁白", async () => {
    const withScenario: ComponentSnapshot = { ...withBoard, components: [...withBoard.components, { ...textRecipe("scenario"), implements: ["visual.scenario"] }] };
    const p = annotated();
    p.scenes[0]!.beats[0]!.narration = { ...p.scenes[0]!.beats[0]!.narration, text: "第一句。第二句。", sentences: ["第一句。", "第二句。"] };
    const scenarios = {
      schemaVersion: "scenario-bundle/1" as const,
      id: "sb",
      panels: [{
        stepRef: "s1",
        visual: {
          columns: [{ id: "c1", title: "法院", entities: ["court"] }],
          entities: [{ id: "court", kind: "institution" as const, label: "中院" }],
          marks: [{ id: "x", entity: "court", kind: "cross" as const }],
        },
        reveal: [["court"], ["x"]],
      }],
    };
    const stage = defineCompositionStage({ components: withScenario });
    const out = await stage.execute(undefined as never, { directionPlan: p, contentModel: material, components: withScenario, patterns: [], scenarios });
    if (out.status !== "succeeded") throw new Error("失败");
    const scene = out.output.document.scenes[0]!;
    expect(scene.nodes.at(-1)).toMatchObject({ id: "scenario-b1", beatId: "b1", componentType: "scenario", layoutIntent: { region: "overlay" } });
    expect(scene.beats[0]!.partChanges).toEqual([
      { part: "scenario-b1#c-c1", action: "show", sentence: 0, group: 0 },
      { part: "scenario-b1#e-court", action: "show", sentence: 0, group: 0 },
      { part: "scenario-b1#m-x", action: "show", sentence: 1, group: 1 },
    ]);
    expect(out.output.nodeBindings).toContainEqual({ nodeId: "scenario-b1", semanticRef: "s1", beatId: "b1" });

    // 没有实现 visual.scenario 的组件：不生成浮层，讲解照常。
    const plain = await defineCompositionStage({ components: withBoard }).execute(undefined as never, { directionPlan: p, contentModel: material, components: withBoard, patterns: [], scenarios });
    if (plain.status !== "succeeded") throw new Error("失败");
    expect(plain.output.document.scenes[0]!.nodes.some((n) => n.layoutIntent?.region === "overlay")).toBe(false);
    expect(plain.output.document.scenes[0]!.beats[0]!.partChanges).toBeUndefined();
  });

  it("浮层拍不出文字卡，含结论", async () => {
    const withScenario: ComponentSnapshot = { ...components, components: [...components.components, { ...textRecipe("scenario"), implements: ["visual.scenario"] }] };
    const p = plan();
    const first = p.scenes[0]!.beats[0]!;
    const say = (text: string) => ({ ...first.narration, text, sentences: [text] });
    p.scenes[0]!.beats.push(
      { ...first, id: "b2", contentStepRef: "s2", narration: say("乙") },
      { ...first, id: "b3", contentStepRef: "s3", narration: say("丙"), visual: { ...first.visual, salience: "key" } },
      { ...first, id: "b4", contentStepRef: "s-end", narration: say("丁") }
    );
    const model = { ...contentModel, steps: [...(contentModel.steps ?? []), { id: "s-end", kind: "conclusion" as const }] };
    const panel = (stepRef: string) => ({ stepRef, visual: { columns: [{ id: "c1", entities: ["e"] }], entities: [{ id: "e", kind: "group" as const, label: "甲" }] }, reveal: [["e"]] });
    const scenarios = { schemaVersion: "scenario-bundle/1" as const, id: "sb", panels: [panel("s1"), panel("s3"), panel("s-end")] };
    const stage = defineCompositionStage({ components: withScenario });
    const out = await stage.execute(undefined as never, { directionPlan: p, contentModel: model, components: withScenario, patterns: [], scenarios });
    if (out.status !== "succeeded") throw new Error("失败");
    expect(out.output.document.scenes[0]!.nodes.map((n) => n.id)).toEqual(["n-b2", "scenario-b1", "scenario-b3", "scenario-b4"]);
    expect(
      out.output.document.scenes[0]!.nodes
        .filter((node) => node.layoutIntent?.region === "overlay")
        .map((node) => (node.props as { progress?: string }).progress)
    ).toEqual(["1 / 3", "2 / 3", "3 / 3"]);
  });

  it("flow 模板的流程图占主画面，不再叠文字卡与浮层", async () => {
    const withFlow: ComponentSnapshot = {
      ...components,
      components: [
        ...components.components,
        textRecipe("flowchart", { category: "diagram", implements: ["visual.flow"] }),
        textRecipe("scenario", { implements: ["visual.scenario"] }),
      ],
    };
    const p = plan();
    p.scenes[0]!.beats[0]!.visual.requiredCapabilities = ["visual.text"];
    const flowPlan = {
      schemaVersion: "flow-plan/1" as const,
      id: "fp",
      chart: {
        nodes: [
          { id: "g", kind: "given" as const, text: "甲", stepRef: "s1" },
          { id: "r", kind: "result" as const, text: "乙", stepRef: "s2" },
        ],
        edges: [{ id: "e1", from: "g", to: "r" }],
      },
    };
    const scenarios = {
      schemaVersion: "scenario-bundle/1" as const,
      id: "sb",
      panels: [{ stepRef: "s1", visual: { columns: [{ id: "c1", entities: ["e"] }], entities: [{ id: "e", kind: "group" as const, label: "甲" }] }, reveal: [["e"]] }],
    };
    const policy: LayoutPolicy = { id: "p", version: "1", default: { template: "flow", widthBudget: "viewport", arrange: "column" } };
    const stage = defineCompositionStage({ components: withFlow, layoutPolicy: policy });
    const out = await stage.execute(undefined as never, {
      directionPlan: p,
      contentModel,
      components: withFlow,
      patterns: [],
      flowPlan,
      scenarios,
    });
    if (out.status !== "succeeded") throw new Error("失败");
    const scene = out.output.document.scenes[0]!;
    expect(scene.layout.template).toBe("center");
    expect(scene.nodes.map((node) => node.componentType)).toEqual(["flowchart"]);
    expect(scene.nodes[0]!.props).toMatchObject({ compact: false, mode: "solve" });
  });

  it("没有讲解材料：不命中题板版式", async () => {
    const stage = defineCompositionStage({ components: withBoard });
    const out = await stage.execute(undefined as never, { directionPlan: plan(), contentModel, components: withBoard, patterns: [] });
    if (out.status !== "succeeded") throw new Error("失败");
    expect(out.output.document.scenes[0]!.layout.template).not.toBe("board");
  });
});
