import { describe, expect, it } from "vitest";
import type { ContentModel } from "@aniany/contracts";
import { LINE_HEIGHT_RATIO, TEXT_TOKEN_SIZE } from "@aniany/core";
import { buildRelationDiagram, relationDiagramRecipe, relationSymbols } from "../src/index";

function contentModel(): ContentModel {
  return {
    schemaVersion: "content-model/1",
    id: "cm",
    kind: "narrative",
    frame: { intent: "explain", contentKind: "narrative", audience: { language: "zh" }, depth: "standard", requiredCapabilities: [] },
    sourceRefs: [],
    entities: [
      { id: "e1", kind: "concept", label: "蒸发" },
      { id: "e2", kind: "concept", label: "凝结" },
      { id: "e3", kind: "concept", label: "降水" },
    ],
    claims: [],
    relations: [
      { id: "r1", kind: "sequence", fromRef: "e1", toRef: "e2" },
      { id: "r2", kind: "sequence", fromRef: "e2", toRef: "e3" },
    ],
    assumptions: [],
    uncertainties: [],
  };
}

describe("通用关系图（确定性）", () => {
  it("entities+relations 生成三种部件", () => {
    const spec = buildRelationDiagram(contentModel())!;
    expect(spec).toBeDefined();
    expect(spec.symbols.length).toBe(3);
    expect(spec.connectors?.length).toBe(2);
    expect(spec.connectors?.[0]).toMatchObject({ arrow: "end" });
    expect((spec.labels ?? []).map((l) => l.text).sort()).toEqual(["凝结", "蒸发", "降水"].sort());
  });

  it("概念名居中，框宽按最长名取档", () => {
    const cm = contentModel();
    cm.entities[0] = { id: "e1", kind: "concept", label: "院长发现错误提交审判委员会" };
    const spec = buildRelationDiagram(cm)!;
    const symbols = new Map(spec.symbols.map((s) => [s.id, s]));
    expect(new Set(spec.symbols.map((s) => s.ref)).size).toBe(1);
    const labelHeight = TEXT_TOKEN_SIZE["text.subtitle"]! * LINE_HEIGHT_RATIO;
    for (const label of spec.labels ?? []) {
      expect(label.inside).toBeDefined();
      expect(Math.abs(label.at.y + labelHeight / 2 - symbols.get(label.inside!)!.at.y)).toBeLessThanOrEqual(1);
    }
    const issues = relationDiagramRecipe().validate!(spec);
    expect(issues.filter((i) => i.code.startsWith("DIAGRAM_LABEL"))).toEqual([]);
  });

  it("小图可用竖向分层铺宽", () => {
    const facts = {
      entities: [
        { id: "h", kind: "concept", label: "中心" },
        { id: "a", kind: "concept", label: "甲" },
        { id: "b", kind: "concept", label: "乙" },
        { id: "c", kind: "concept", label: "丙" },
      ],
      relations: [
        { id: "r1", kind: "depends", fromRef: "a", toRef: "h" },
        { id: "r2", kind: "depends", fromRef: "b", toRef: "h" },
        { id: "r3", kind: "depends", fromRef: "c", toRef: "h" },
      ],
    } as unknown as ContentModel;
    const bbox = (spec: NonNullable<ReturnType<typeof buildRelationDiagram>>) => {
      const xs = spec.symbols.map((symbol) => symbol.at.x);
      const ys = spec.symbols.map((symbol) => symbol.at.y);
      return { width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
    };
    const horizontal = bbox(buildRelationDiagram(facts)!);
    const vertical = bbox(buildRelationDiagram(facts, { direction: "vertical" })!);
    expect(vertical.width).toBeGreaterThan(horizontal.width);
    expect(vertical.height).toBeLessThan(horizontal.height);
  });

  it("没有关系端点时返回 undefined", () => {
    const cm = { ...contentModel(), relations: [{ id: "r" }] } as ContentModel;
    expect(buildRelationDiagram(cm)).toBeUndefined();
  });

  it("recipe 声明 diagram 能力", () => {
    expect(relationDiagramRecipe().implements).toContain("visual.diagram.relation");
  });
});

describe("关系图部件（按事实命名，可单独出现 / 强调）", () => {
  const cm = {
    entities: [
      { id: "a", kind: "concept", label: "甲" },
      { id: "b", kind: "concept", label: "乙" },
      { id: "c", kind: "concept", label: "丙" },
    ],
    relations: [
      { id: "r1", kind: "causes", fromRef: "a", toRef: "b" },
      { id: "r2", kind: "causes", fromRef: "b", toRef: "c" },
    ],
  } as unknown as ContentModel;
  const recipe = relationDiagramRecipe();
  const spec = buildRelationDiagram(cm)!;

  it("声明 e-<id>/r-<id>，关系依赖两端", () => {
    expect(recipe.parts!(spec).map((p) => [p.name, p.dependsOn, p.enter])).toEqual([
      ["e-a", undefined, "pop"],
      ["e-b", undefined, "pop"],
      ["e-c", undefined, "pop"],
      ["r-r1", ["e-a", "e-b"], "draw"],
      ["r-r2", ["e-b", "e-c"], "draw"],
    ]);
    // 弹出的中心是概念框的中心。
    const a = spec.symbols.find((s) => s.id === "a")!;
    expect(recipe.parts!(spec)[0]!.origin).toEqual({ x: a.at.x, y: a.at.y });
  });

  it("概念组含框，关系组含连线", () => {
    const ctx = { entityId: "s:d", ref: (local: string) => (local === "root" ? "s:d" : `s:d#${local}`) };
    const root = recipe.expand(spec, ctx);
    if (root.kind !== "group") throw new Error("应为 group");
    const groups = new Map(root.children.filter((c) => c.kind === "group").map((g) => [(g as { id: string }).id, g]));
    expect([...groups.keys()]).toEqual(["s:d#e-a", "s:d#e-b", "s:d#e-c", "s:d#r-r1", "s:d#r-r2"]);
    const concept = groups.get("s:d#e-a") as { children: unknown[] };
    expect(JSON.stringify(concept)).toContain("甲");
    const edge = groups.get("s:d#r-r1") as { children: Array<{ kind: string; shape?: { kind: string } }> };
    // 连线 + 箭头（箭头没有 id，但随连线进组）。
    expect(edge.children.length).toBeGreaterThanOrEqual(2);
    expect(edge.children.every((c) => c.kind === "leaf" && c.shape?.kind === "path")).toBe(true);
  });
});

describe("关系语义（按类型出样式、中心概念、端口）", () => {
  const cm = (relations: ContentModel["relations"], ids = ["a", "b", "c", "d"]) =>
    ({ entities: ids.map((id) => ({ id, kind: "concept", label: id })), relations }) as unknown as ContentModel;

  it("关系类型决定样式，other 用默认", () => {
    const spec = buildRelationDiagram(
      cm([
        { id: "r1", kind: "contains", fromRef: "a", toRef: "b" },
        { id: "r2", kind: "contrasts", fromRef: "b", toRef: "c" },
        { id: "r3", kind: "other", fromRef: "c", toRef: "d" },
      ])
    )!;
    const byId = new Map((spec.connectors ?? []).map((c) => [c.id, c]));
    expect(byId.get("r1")!.style).toMatchObject({ stroke: "line.primary", dash: [8, 5] });
    expect(byId.get("r2")).toMatchObject({ arrow: "both", style: { stroke: "accent.highlight" } });
    expect(byId.get("r3")!.style).toBeUndefined();
    expect(byId.get("r3")!.arrow).toBe("end");
  });

  it("连着至少三条关系的概念用中心概念框，其余用普通框", () => {
    const spec = buildRelationDiagram(
      cm([
        { id: "r1", kind: "causes", fromRef: "a", toRef: "b" },
        { id: "r2", kind: "causes", fromRef: "a", toRef: "c" },
        { id: "r3", kind: "causes", fromRef: "a", toRef: "d" },
      ])
    )!;
    const refs = new Map(spec.symbols.map((s) => [s.id, s.ref]));
    expect(refs.get("a")).toMatch(/^concept-hub-/);
    expect(["b", "c", "d"].every((id) => /^concept-\d+$/.test(refs.get(id)!))).toBe(true);
  });

  it("端口按两端相对位置选", () => {
    const spec = buildRelationDiagram(
      cm([
        { id: "r1", kind: "causes", fromRef: "a", toRef: "b" },
        { id: "r2", kind: "causes", fromRef: "a", toRef: "c" },
      ], ["a", "b", "c"])
    )!;
    const at = new Map(spec.symbols.map((s) => [s.id, s.at]));
    for (const connector of spec.connectors ?? []) {
      const a = at.get(connector.from.ref)!;
      const b = at.get(connector.to.ref)!;
      const horizontal = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
      const expected = horizontal ? (b.x >= a.x ? ["e", "w"] : ["w", "e"]) : b.y >= a.y ? ["s", "n"] : ["n", "s"];
      expect([connector.from.pin, connector.to.pin]).toEqual(expected);
    }
  });
});

describe("边上词与图例（词来自导演的词表）", () => {
  const cm = {
    entities: ["a", "b", "c"].map((id) => ({ id, kind: "concept", label: id })),
    relations: [
      { id: "r1", kind: "causes", fromRef: "a", toRef: "b" },
      { id: "r2", kind: "other", fromRef: "b", toRef: "c" },
    ],
  } as unknown as ContentModel;
  const relationLabels = { causes: "Wc", contains: "Wn" };

  it("不给词表时与不传选项完全一致（不写字、不画图例）", () => {
    expect(buildRelationDiagram(cm, {})).toEqual(buildRelationDiagram(cm));
    expect((buildRelationDiagram(cm)!.labels ?? []).every((l) => l.inside)).toBe(true);
  });

  it("有词的关系写词，图例只列用到的", () => {
    const plain = buildRelationDiagram(cm)!;
    const spec = buildRelationDiagram(cm, { relationLabels })!;
    const words = (spec.labels ?? []).filter((l) => !l.inside).map((l) => [l.id, l.text]);
    expect(words).toEqual([["word-r1", "Wc"], ["legend-word-causes", "Wc"]]);
    expect(spec.parts!.find((p) => p.name === "r-r1")!.members).toEqual(["r1", "word-r1"]);
    expect(spec.parts!.find((p) => p.name === "r-r2")!.members).toEqual(["r2"]);
    // 图例样例线与真实连线同一样式，画在原图下方（画布变高）。
    const byId = new Map((spec.connectors ?? []).map((c) => [c.id, c]));
    expect(byId.get("legend-causes")!.style).toEqual(byId.get("r1")!.style);
    expect(spec.canvas.height).toBeGreaterThan(plain.canvas.height);
    expect(relationDiagramRecipe().validate!(spec).filter((i) => i.severity === "error" || i.code.startsWith("DIAGRAM_LABEL"))).toEqual([]);
  });

  it("同一类关系只在第一条线上写字，其余留给图例", () => {
    const repeated = {
      entities: ["a", "b", "c"].map((id) => ({ id, kind: "concept", label: id })),
      relations: [
        { id: "r1", kind: "causes", fromRef: "a", toRef: "b" },
        { id: "r2", kind: "causes", fromRef: "b", toRef: "c" },
      ],
    } as unknown as ContentModel;
    const spec = buildRelationDiagram(repeated, { relationLabels: { causes: "Wc" } })!;
    expect((spec.labels ?? []).filter((label) => !label.inside).map((label) => [label.id, label.text])).toEqual([
      ["word-r1", "Wc"],
      ["legend-word-causes", "Wc"],
    ]);
  });

  it("放不下的词只出现在图例", () => {
    const spec = buildRelationDiagram(cm, { relationLabels: { causes: "W".repeat(60) } })!;
    expect((spec.labels ?? []).filter((l) => !l.inside).map((l) => l.id)).toEqual(["legend-word-causes"]);
    expect(spec.parts!.find((p) => p.name === "r-r1")!.members).toEqual(["r1"]);
  });

  it("组件源码里不写自然语言", async () => {
    const { readFileSync } = await import("node:fs");
    const { fileURLToPath } = await import("node:url");
    for (const file of ["relation.ts", "knowledge-card.ts"]) {
      const source = readFileSync(fileURLToPath(new URL(`../src/${file}`, import.meta.url)), "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/\/\/[^\n]*/g, "");
      expect(source, file).not.toMatch(/[\u4e00-\u9fff]/);
    }
  });
});

describe("关系图连线不穿框（跨层长边走通道、画成曲线）", () => {
  it("跨层关系走曲线，不穿中间框", () => {
    const cm = {
      entities: ["a", "b", "c"].map((id) => ({ id, kind: "concept", label: id })),
      relations: [
        { id: "r1", kind: "causes", fromRef: "a", toRef: "b" },
        { id: "r2", kind: "causes", fromRef: "b", toRef: "c" },
        { id: "r3", kind: "contains", fromRef: "a", toRef: "c" },
      ],
    } as unknown as ContentModel;
    const spec = buildRelationDiagram(cm)!;
    const long = spec.connectors!.find((c) => c.id === "r3")!;
    expect(long.via?.length).toBe(2);
    const b = spec.symbols.find((s) => s.id === "b")!;
    const box = relationSymbols[b.ref]!.bounds;
    for (const p of long.via!) {
      const insideX = p.x > b.at.x + box.x && p.x < b.at.x + box.x + box.width;
      const insideY = p.y > b.at.y + box.y && p.y < b.at.y + box.y + box.height;
      expect(insideX && insideY).toBe(false);
    }
    const root = relationDiagramRecipe().expand(spec, { ref: (id: string) => id } as never);
    expect(JSON.stringify(root)).toMatch(/"d":"M[^"]* C/);
  });
});

describe("关系线统一画法与出线口", () => {
  const cm = {
    entities: ["a", "b", "c"].map((id) => ({ id, kind: "concept", label: id })),
    relations: [
      { id: "r1", kind: "causes", fromRef: "a", toRef: "b" },
      { id: "r2", kind: "causes", fromRef: "a", toRef: "c" },
    ],
  } as unknown as ContentModel;

  it("关系线用 curve，同引脚错开", () => {
    const spec = buildRelationDiagram(cm)!;
    const conns = spec.connectors!.filter((c) => !c.id.startsWith("legend"));
    expect(conns.every((c) => c.route === "curve")).toBe(true);
    const at = new Map(spec.symbols.map((s) => [s.id, s.at]));
    const [upper, lower] = [...conns].sort((x, y) => at.get(x.to.ref)!.y - at.get(y.to.ref)!.y);
    expect(upper!.from.pin).toBe(lower!.from.pin);
    expect(upper!.from.shift!.y).toBeLessThan(lower!.from.shift!.y);
    expect(upper!.from.shift!.y + lower!.from.shift!.y).toBe(0);
  });
});
