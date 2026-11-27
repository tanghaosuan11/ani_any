import { describe, expect, it } from "vitest";
import { catalogIssues, policyCapabilitiesOutsideCatalog } from "@aniany/authoring";
import { capabilitySnapshotFromCatalog } from "@aniany/contracts/visual-snapshot";
import { generalDomainPack } from "@aniany/domains";
import { circuitDirectionPolicy } from "@aniany/domains";
import { circuitCatalog, circuitCapabilities, circuitComponents } from "@aniany/domains/profiles";
import { makeGeneralCapabilities, makeGeneralCatalog, makeGeneralComponents } from "@aniany/domains/profiles";
import { mechanicsCapabilities, mechanicsCatalog, mechanicsComponents } from "@aniany/domains/profiles";
import { physicsCatalog, physicsCapabilities, physicsComponents } from "@aniany/domains/profiles";
import { mechanicsDirectionPolicy } from "@aniany/domains";

describe("画面能力目录：组件 / 能力 / 槽位一致", () => {
  it("通用目录与组件能力互为覆盖", () => {
    expect(catalogIssues(makeGeneralCatalog(), makeGeneralComponents())).toEqual([]);
  });

  it("电路目录与组件能力互为覆盖", () => {
    expect(catalogIssues(circuitCatalog(), circuitComponents())).toEqual([]);
  });

  it("力学目录与组件能力互为覆盖", () => {
    expect(catalogIssues(mechanicsCatalog(), mechanicsComponents())).toEqual([]);
  });

  it("物理综合目录：电路 + 受力两套图与组件一致", () => {
    expect(catalogIssues(physicsCatalog(), physicsComponents())).toEqual([]);
    expect(physicsCapabilities().visual.map((descriptor) => descriptor.id)).toEqual(
      expect.arrayContaining(["visual.diagram.circuit", "visual.diagram.mechanics"])
    );
  });

  it("快照只投影 beat 主画面能力", () => {
    const ids = makeGeneralCapabilities().visual.map((descriptor) => descriptor.id);
    expect(ids).toEqual(["visual.text", "visual.equation.transform", "visual.steps", "visual.procedure-step", "visual.diagram.relation", "visual.plot", "visual.geometry", "visual.objects"]);
    expect(ids).not.toContain("visual.flow");
    expect(ids).not.toContain("visual.scenario");
    expect(ids).not.toContain("visual.board");
  });

  it("快照内容哈希从内容计算", () => {
    const snapshot = makeGeneralCapabilities();
    expect(snapshot.interaction.map((descriptor) => descriptor.id)).toEqual(["interaction.reveal", "interaction.choice", "interaction.slider", "interaction.fill", "interaction.match", "interaction.drag", "interaction.text"]);
    expect(snapshot.contentHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("主画面能力都在 beat.primary", () => {
    expect(policyCapabilitiesOutsideCatalog(makeGeneralCatalog(), generalDomainPack.direction)).toEqual([]);
    expect(policyCapabilitiesOutsideCatalog(circuitCatalog(), circuitDirectionPolicy)).toEqual([]);
    expect(policyCapabilitiesOutsideCatalog(mechanicsCatalog(), mechanicsDirectionPolicy)).toEqual([]);
  });

  it("电路快照只含文本与电路示意图", () => {
    expect(circuitCapabilities().visual.map((descriptor) => descriptor.id)).toEqual([
      "visual.text",
      "visual.diagram.circuit",
    ]);
  });

  it("能力快照可直接从目录投影", () => {
    const snapshot = capabilitySnapshotFromCatalog(makeGeneralCatalog(), { id: "cap-test" });
    expect(snapshot.id).toBe("cap-test");
    expect(snapshot.contentHash).toMatch(/^[0-9a-f]{64}$/);
  });
});
