import type { DiagramSpec } from "@aniany/contracts";

/**
 * 示意图 golden corpus：手写的电路 / 力学 / 单车装配体。
 *
 * 只存数据（DiagramSpec），不依赖具体 recipe/符号库实现；测试用对应 recipe 编译它。
 */

export interface DiagramGoldenCase {
  id: string;
  kind: "circuit" | "mechanics" | "bicycle";
  spec: DiagramSpec;
}

export const circuitGolden: DiagramGoldenCase = {
  id: "golden-circuit",
  kind: "circuit",
  spec: {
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
  },
};

export const mechanicsGolden: DiagramGoldenCase = {
  id: "golden-mechanics",
  kind: "mechanics",
  spec: {
    canvas: { width: 400, height: 240 },
    symbols: [
      { id: "ground", ref: "ground", at: { x: 200, y: 192 } },
      { id: "wheel", ref: "wheel", at: { x: 120, y: 174 } },
      { id: "f1", ref: "forceArrow", at: { x: 120, y: 174 }, rotate: -90, scale: 1.5 },
    ],
  },
};

export const bicycleGolden: DiagramGoldenCase = {
  id: "golden-bicycle",
  kind: "bicycle",
  spec: {
    canvas: { width: 440, height: 280 },
    symbols: [
      { id: "ground", ref: "ground", at: { x: 220, y: 230 } },
      { id: "rear", ref: "bikeWheel", at: { x: 105, y: 202 } },
      { id: "front", ref: "bikeWheel", at: { x: 335, y: 202 } },
      { id: "bb", ref: "bikeJoint", at: { x: 202, y: 196 } },
      { id: "seatJoint", ref: "bikeJoint", at: { x: 169, y: 92 } },
      { id: "headJoint", ref: "bikeJoint", at: { x: 300, y: 88 } },
      { id: "saddle", ref: "saddle", at: { x: 169, y: 84 } },
      { id: "handlebar", ref: "handlebar", at: { x: 300, y: 78 } },
      { id: "crank", ref: "crank", at: { x: 202, y: 196 } },
    ],
    connectors: [
      { id: "seatstay", from: { ref: "rear", pin: "hub" }, to: { ref: "seatJoint", pin: "n" }, route: "straight" },
      { id: "chainstay", from: { ref: "rear", pin: "hub" }, to: { ref: "bb", pin: "n" }, route: "straight" },
      { id: "seattube", from: { ref: "bb", pin: "n" }, to: { ref: "seatJoint", pin: "n" }, route: "straight" },
      { id: "toptube", from: { ref: "seatJoint", pin: "n" }, to: { ref: "headJoint", pin: "n" }, route: "straight" },
      { id: "downtube", from: { ref: "bb", pin: "n" }, to: { ref: "headJoint", pin: "n" }, route: "straight" },
      { id: "fork", from: { ref: "headJoint", pin: "n" }, to: { ref: "front", pin: "hub" }, route: "straight" },
      {
        id: "chain",
        from: { ref: "bb", pin: "n" },
        to: { ref: "rear", pin: "hub" },
        route: "straight",
        style: { stroke: "line.primary", width: 1, dash: [5, 3] },
      },
    ],
    labels: [
      { id: "lb-rear", at: { x: 97, y: 248 }, text: "后轮" },
      { id: "lb-front", at: { x: 327, y: 248 }, text: "前轮" },
    ],
  },
};

export const diagramGoldenCases: readonly DiagramGoldenCase[] = [circuitGolden, mechanicsGolden, bicycleGolden];
