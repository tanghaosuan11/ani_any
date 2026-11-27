import type { KernelNode, SymbolLibrary } from "@aniany/contracts";
import { circle, fillNode, strokeNode } from "./symbol-helpers";

/**
 * 电路符号库（数据）。
 *
 * 坐标约定：每个符号以本地原点为中心，引脚在本地坐标给出；draw 返回内核叶子。
 * 加元件只需加一条数据，不用写新组件。
 */

export const circuitSymbols: SymbolLibrary = {
  battery: {
    id: "battery",
    bounds: { x: -30, y: -16, width: 60, height: 32 },
    pins: { a: { x: -30, y: 0 }, b: { x: 30, y: 0 } },
    draw: () => [
      strokeNode("M-30 0 H-6"),
      strokeNode("M6 0 H30"),
      // 长板（正极）+ 短板（负极）。
      strokeNode("M-6 -14 V14", "line.strong", 3),
      strokeNode("M6 -8 V8", "line.strong", 3),
    ],
  },

  resistor: {
    id: "resistor",
    bounds: { x: -40, y: -16, width: 80, height: 32 },
    pins: { a: { x: -40, y: 0 }, b: { x: 40, y: 0 } },
    draw: () => [strokeNode("M-40 0 H-24 L-18 -12 L-6 12 L6 -12 L18 12 L24 0 H40")],
  },

  capacitor: {
    id: "capacitor",
    bounds: { x: -30, y: -16, width: 60, height: 32 },
    pins: { a: { x: -30, y: 0 }, b: { x: 30, y: 0 } },
    draw: () => [
      strokeNode("M-30 0 H-4"),
      strokeNode("M4 0 H30"),
      strokeNode("M-4 -14 V14", "line.strong", 3),
      strokeNode("M4 -14 V14", "line.strong", 3),
    ],
  },

  lamp: {
    id: "lamp",
    bounds: { x: -30, y: -16, width: 60, height: 32 },
    pins: { a: { x: -30, y: 0 }, b: { x: 30, y: 0 } },
    draw: () => [
      strokeNode("M-30 0 H-14"),
      strokeNode("M14 0 H30"),
      strokeNode(circle(14)),
      strokeNode("M-10 -10 L10 10"),
      strokeNode("M10 -10 L-10 10"),
    ],
  },

  switch: {
    id: "switch",
    bounds: { x: -30, y: -20, width: 60, height: 40 },
    pins: { a: { x: -30, y: 0 }, b: { x: 30, y: 0 } },
    draw: () => [
      strokeNode("M-30 0 H-12"),
      strokeNode("M12 0 H30"),
      // 断开的杠杆（从支点向上）。
      strokeNode("M-12 0 L10 -14"),
      fillNode(circle(3)),
    ],
  },

  ground: {
    id: "ground",
    bounds: { x: -16, y: -24, width: 32, height: 40 },
    pins: { g: { x: 0, y: -24 } },
    draw: () => [
      strokeNode("M0 -24 V0"),
      strokeNode("M-16 0 H16"),
      strokeNode("M-10 8 H10"),
      strokeNode("M-4 16 H4"),
    ],
  },

  junction: {
    id: "junction",
    bounds: { x: -5, y: -5, width: 10, height: 10 },
    pins: { n: { x: 0, y: 0 } },
    draw: () => [fillNode(circle(4))],
  },
};
