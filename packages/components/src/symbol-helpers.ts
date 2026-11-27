import type { KernelNode } from "@aniany/contracts";

export function strokeNode(d: string, token = "line.strong", width = 2): KernelNode {
  return { kind: "leaf", shape: { kind: "path", d }, paint: [{ kind: "stroke", token, width }] };
}

export function fillNode(d: string, token = "line.strong"): KernelNode {
  return { kind: "leaf", shape: { kind: "path", d }, paint: [{ kind: "fill", token }] };
}

export function circle(r: number): string {
  return `M${-r} 0 A${r} ${r} 0 1 0 ${r} 0 A${r} ${r} 0 1 0 ${-r} 0 Z`;
}
