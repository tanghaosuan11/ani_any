import type { FigureArchetype, FigureMaterialPlan } from "@aniany/contracts";

const SCHEMATIC_DOMAINS = new Set(["circuit", "mechanics"]);
const DATA_DOMAINS = new Set(["plot", "data"]);

/** FigureMaterial 不带 archetype；由 Staging 按领域与图结构选择。 */
export function figureArchetypeOf(domain: string, plan: FigureMaterialPlan): FigureArchetype {
  if (SCHEMATIC_DOMAINS.has(domain)) return "schematic";
  if (domain === "timeline") return "timeline";
  if (DATA_DOMAINS.has(domain)) return "data";
  return plan.relations.length > 0 ? "schematic" : "composition";
}
