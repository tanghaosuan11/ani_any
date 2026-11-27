import type { CapabilitySnapshot, CompileSettings, ComponentSnapshot, VisualCatalog } from "@aniany/contracts";
import { capabilitySnapshotFromCatalog } from "@aniany/contracts/visual-snapshot";
import { componentSnapshotOf } from "@aniany/components/snapshot";
import { generalKit, visualCatalogOf } from "@aniany/components/kit";
import { FONT_METRICS_PROFILE } from "@aniany/core";

export function makeGeneralComponents(): ComponentSnapshot {
  return componentSnapshotOf("cs-general", generalKit);
}

export function makeGeneralCatalog(): VisualCatalog {
  return visualCatalogOf(generalKit);
}

export function makeGeneralCapabilities(): CapabilitySnapshot {
  return capabilitySnapshotFromCatalog(makeGeneralCatalog(), {
    id: "cap-general",
    interaction: [
      { id: "interaction.reveal", kind: "interaction", version: "1", summary: "点按展开回看", supports: [], refs: [], constraints: {}, platforms: ["web"] },
      { id: "interaction.choice", kind: "interaction", version: "1", summary: "选择题作答", supports: [], refs: [], constraints: {}, platforms: ["web"] },
      { id: "interaction.slider", kind: "interaction", version: "1", summary: "拖动参数", supports: [], refs: [], constraints: {}, platforms: ["web"] },
      { id: "interaction.fill", kind: "interaction", version: "1", summary: "填空作答", supports: [], refs: [], constraints: {}, platforms: ["web"] },
      { id: "interaction.match", kind: "interaction", version: "1", summary: "概念配对", supports: [], refs: [], constraints: {}, platforms: ["web"] },
      { id: "interaction.drag", kind: "interaction", version: "1", summary: "概念拖拽", supports: [], refs: [], constraints: {}, platforms: ["web"] },
      { id: "interaction.text", kind: "interaction", version: "1", summary: "自由文字", supports: [], refs: [], constraints: {}, platforms: ["web"] },
    ],
  });
}

export const generalComponents = makeGeneralComponents();
export const generalCatalog = makeGeneralCatalog();
export const generalCapabilities = makeGeneralCapabilities();

export function generalCompileSettings(): CompileSettings {
  return {
    themePreset: "classroom",
    measurerProfile: FONT_METRICS_PROFILE,
    layoutEngine: { id: "stack", version: "1" },
    components: generalComponents,
    limits: {},
    viewport: { width: 1920, height: 1080 },
  };
}
