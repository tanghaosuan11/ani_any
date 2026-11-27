import type { Diagnostic, DiagramSpec, SymbolLibrary } from "@aniany/contracts";
import { diagramEditor } from "./diagram";

/**
 * 电路领域校验：电源两极不能被纯导线（connector）直接连通（短路）。
 *
 * 结构合法性（符号/引脚是否存在、id 是否重复）由 diagram 组件的通用 validate 负责；
 * 假定结构已校验，无效端点直接跳过。
 */

const circuitEditorSpec: DiagramSpec = {
  canvas: { width: 400, height: 200 },
  symbols: [
    { id: "b1", ref: "battery", at: { x: 80, y: 100 } },
    { id: "r1", ref: "resistor", at: { x: 240, y: 100 } },
  ],
  connectors: [
    { id: "w1", from: { ref: "b1", pin: "b" }, to: { ref: "r1", pin: "a" }, route: "orthogonal" },
    { id: "w2", from: { ref: "r1", pin: "b" }, to: { ref: "b1", pin: "a" }, route: "orthogonal" },
  ],
  labels: [{ id: "l1", at: { x: 235, y: 120 }, text: "R" }],
};

export const circuitEditor = diagramEditor(circuitEditorSpec, "editor.circuit.title");

function pinKey(symbolId: string, pin: string): string {
  return `${symbolId}#${pin}`;
}

export function validateCircuit(spec: DiagramSpec, library: SymbolLibrary): Diagnostic[] {
  const issues: Diagnostic[] = [];
  const byId = new Map(spec.symbols.map((s) => [s.id, s]));

  const adjacency = new Map<string, Set<string>>();
  const link = (a: string, b: string): void => {
    if (!adjacency.has(a)) adjacency.set(a, new Set());
    if (!adjacency.has(b)) adjacency.set(b, new Set());
    adjacency.get(a)!.add(b);
    adjacency.get(b)!.add(a);
  };

  for (const connector of spec.connectors ?? []) {
    const from = byId.get(connector.from.ref);
    const to = byId.get(connector.to.ref);
    const fromDef = from ? library[from.ref] : undefined;
    const toDef = to ? library[to.ref] : undefined;
    if (!fromDef || !toDef) continue;
    if (!(connector.from.pin in fromDef.pins) || !(connector.to.pin in toDef.pins)) continue;
    link(pinKey(connector.from.ref, connector.from.pin), pinKey(connector.to.ref, connector.to.pin));
  }

  const connected = (start: string, goal: string): boolean => {
    if (start === goal) return true;
    const seen = new Set<string>([start]);
    const queue = [start];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const next of adjacency.get(cur) ?? []) {
        if (next === goal) return true;
        if (!seen.has(next)) {
          seen.add(next);
          queue.push(next);
        }
      }
    }
    return false;
  };

  for (const symbol of spec.symbols) {
    const def = library[symbol.ref];
    if (!def || !("a" in def.pins) || !("b" in def.pins)) continue;
    if (connected(pinKey(symbol.id, "a"), pinKey(symbol.id, "b"))) {
      issues.push({
        code: "DIAGRAM_SHORT_CIRCUIT",
        severity: "error",
        message: `符号 ${symbol.id}（${symbol.ref}）的两极被导线直接连通（短路）`,
        targetRef: symbol.id,
      });
    }
  }

  return issues;
}
