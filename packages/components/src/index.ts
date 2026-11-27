export * from "./routing";
export * from "./symbols";
export * from "./circuit";
export * from "./mechanics";
export * from "./bicycle";
export * from "./graph";
export * from "./diagram";
export * from "./steps";
export * from "./paragraph";
export * from "./procedure-step";
export * from "./timeline";
export * from "./comparison";
export * from "./board";
export * from "./annotation";
export * from "./knowledge-card";
export * from "./relation";
export * from "./scenario";
export * from "./geometry";
export * from "./objects";

import { diagramRecipe } from "./diagram";
import { circuitSymbols } from "./symbols";
import { circuitEditor, validateCircuit } from "./circuit";

/** 电路示意图组件（内置电路符号库 + 短路校验）。 */
export function circuitDiagramRecipe(options: { type?: string; implements?: string[] } = {}) {
  return diagramRecipe({
    type: options.type ?? "diagram",
    implements: options.implements ?? ["visual.diagram.circuit"],
    library: circuitSymbols,
    validate: validateCircuit,
    editor: circuitEditor,
  });
}

export * from "./figure-spec";
export * from "./equation";
export * from "./plot";
export * from "./flowchart";
export * from "./flow-icons";
export * from "./text-style";
export * from "./define-component";
