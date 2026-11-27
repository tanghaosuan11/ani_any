import { describe, expect, it } from "vitest";
import { extendVisualKit, generalKit, textKit } from "@aniany/components/kit";
import { circuitCatalog, circuitComponents } from "@aniany/domains/profiles";
import { makeGeneralCatalog, makeGeneralComponents } from "@aniany/domains/profiles";
import { mechanicsCatalog, mechanicsComponents } from "@aniany/domains/profiles";
import { physicsCatalog, physicsComponents } from "@aniany/domains/profiles";

const typesOf = (snapshot: ReturnType<typeof makeGeneralComponents>) => snapshot.components.map((component) => component.type);
const capabilitiesOf = (catalog: ReturnType<typeof makeGeneralCatalog>) => catalog.entries.map((entry) => entry.capability);

describe("视觉 kit", () => {
  it("general 组件顺序不变", () => {
    expect(typesOf(makeGeneralComponents())).toEqual([
      "text",
      "equation",
      "steps",
      "procedure-step",
      "timeline",
      "compare",
      "diagram",
      "plot",
      "board",
      "annotation",
      "knowledge-card",
      "entry",
      "scenario",
      "flowchart",
      "geometry",
      "objects",
    ]);
  });

  it("general 目录顺序不变", () => {
    expect(capabilitiesOf(makeGeneralCatalog())).toEqual([
      "visual.text",
      "visual.equation.transform",
      "visual.steps",
      "visual.procedure-step",
      "visual.timeline",
      "visual.compare",
      "visual.diagram.relation",
      "visual.plot",
      "visual.board",
      "visual.annotation",
      "visual.reference",
      "visual.entry",
      "visual.scenario",
      "visual.flow",
      "visual.geometry",
      "visual.objects",
    ]);
  });

  it("circuit 复用文本与电路图", () => {
    expect(typesOf(circuitComponents())).toEqual(["text", "diagram"]);
    expect(capabilitiesOf(circuitCatalog())).toEqual(["visual.text", "visual.diagram.circuit"]);
  });

  it("mechanics 复用文本与受力图", () => {
    expect(typesOf(mechanicsComponents())).toEqual(["text", "diagram"]);
    expect(capabilitiesOf(mechanicsCatalog())).toEqual(["visual.text", "visual.diagram.mechanics"]);
  });

  it("physics 在 general 上追加两种图", () => {
    expect(typesOf(physicsComponents())).toEqual([...typesOf(makeGeneralComponents()), "circuit-diagram", "mechanics-diagram"]);
    expect(capabilitiesOf(physicsCatalog())).toEqual([...capabilitiesOf(makeGeneralCatalog()), "visual.diagram.circuit", "visual.diagram.mechanics"]);
  });

  it("extend 不修改基础 kit", () => {
    const before = textKit.components.length;
    const extended = extendVisualKit(textKit, { components: [generalKit.components[1]!] });
    expect(textKit.components).toHaveLength(before);
    expect(extended.components).toHaveLength(before + 1);
  });
});
