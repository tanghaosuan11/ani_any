import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  ChoiceInteractionSchema,
  EffectSchema,
  SliderInteractionSchema,
  SliderInteractionPayloadSchema,
  INTERACTION_REGISTRY,
  PlayableDocumentV3Schema,
  RuntimeStateSchema,
  createInteractionRegistry,
  emptyRuntimeState,
  missingFeatures,
  playableFeatures,
  validateInteractionEnvelope,
} from "../src/index";

const descriptor = {
  kind: "pick",
  schemaVersion: "pick/1",
  feature: "interaction.pick",
  schema: z.object({ options: z.array(z.string().min(1)).min(1) }),
};
const registry = createInteractionRegistry([descriptor]);
const envelope = { id: "i1", kind: "pick", schemaVersion: "pick/1", feature: "interaction.pick", payload: { options: ["a"] } };

describe("交互信封", () => {
  it("注册的 kind 通过校验", () => {
    expect(registry.validate(envelope)).toEqual({ ok: true, interaction: envelope });
  });

  it("未注册的 kind 被拒绝", () => {
    expect(registry.validate({ ...envelope, kind: "nope" })).toMatchObject({ ok: false });
  });

  it("schemaVersion 不匹配被拒绝", () => {
    expect(registry.validate({ ...envelope, schemaVersion: "pick/2" })).toMatchObject({ ok: false });
  });

  it("feature 不匹配被拒绝", () => {
    expect(registry.validate({ ...envelope, feature: "interaction.other" })).toMatchObject({ ok: false });
  });

  it("payload 不合法被拒绝", () => {
    expect(registry.validate({ ...envelope, payload: { options: [] } })).toMatchObject({ ok: false });
  });

  it("默认注册表已注册 choice", () => {
    expect(INTERACTION_REGISTRY.find("choice")?.schemaVersion).toBe("choice/1");
  });
});

describe("choice 合同", () => {
  const payload = {
    options: [
      { id: "a", correct: false, hitArea: { x: 0, y: 0, width: 10, height: 10, space: "world" } },
      { id: "b", correct: true, hitArea: { x: 0, y: 20, width: 10, height: 10, space: "world" } },
    ],
    correct: ["b"],
    multiple: false,
    pauseAt: 1200,
  };
  const envelope = { id: "c1", kind: "choice", schemaVersion: "choice/1", feature: "interaction.choice", payload };

  it("场景选择校验选项数量", () => {
    expect(
      ChoiceInteractionSchema.safeParse({
        id: "c1",
        kind: "choice",
        options: [
          { id: "a", nodeId: "n", part: "a" },
          { id: "b", nodeId: "n", part: "b" },
        ],
        correct: ["b"],
      }).success
    ).toBe(true);
    expect(
      ChoiceInteractionSchema.safeParse({
        id: "c1",
        kind: "choice",
        options: [{ id: "a", nodeId: "n", part: "a" }],
        correct: ["a"],
      }).success
    ).toBe(false);
  });

  it("默认注册表接受 choice 信封", () => {
    expect(validateInteractionEnvelope(envelope).ok).toBe(true);
  });

  it("缺少 pauseAt 被拒绝", () => {
    const { pauseAt, ...rest } = payload;
    expect(validateInteractionEnvelope({ ...envelope, payload: rest }).ok).toBe(false);
  });
});

describe("交互效果", () => {
  it("显隐效果只带节点", () => {
    expect(EffectSchema.parse({ kind: "show", nodeIds: ["a"] })).toEqual({ kind: "show", nodeIds: ["a"] });
  });

  it("set 可以写参数", () => {
    expect(EffectSchema.parse({ kind: "set", target: "c", property: "parameter", value: 2 })).toEqual({
      kind: "set",
      target: "c",
      property: "parameter",
      value: 2,
    });
  });

  it("tween 可以省略时长", () => {
    expect(EffectSchema.safeParse({ kind: "tween", target: "c", property: "parameter", to: 3 }).success).toBe(true);
  });

  it("显隐效果必须有节点", () => {
    expect(EffectSchema.safeParse({ kind: "show", nodeIds: [] }).success).toBe(false);
  });

  it("tween 不能改 path", () => {
    expect(EffectSchema.safeParse({ kind: "tween", target: "c", property: "path", to: 3 }).success).toBe(false);
  });
});

describe("运行时状态", () => {
  it("空状态可序列化", () => {
    expect(RuntimeStateSchema.parse(emptyRuntimeState())).toEqual({
      version: 1,
      revealed: [],
      answers: {},
      submitted: [],
      parameters: {},
    });
  });

  it("参数必须是数字", () => {
    const state = { ...emptyRuntimeState(), parameters: { k: "1" } };
    expect(RuntimeStateSchema.safeParse(state).success).toBe(false);
  });
});

describe("slider 合同", () => {
  const payload = {
    parameter: "a",
    min: 0.5,
    max: 2.5,
    step: 0.5,
    value: 1.5,
    targetNodeId: "n-1",
    track: { x: 100, y: 400, width: 300, height: 44, space: "world" },
  };

  it("payload 合法", () => {
    expect(SliderInteractionPayloadSchema.safeParse(payload).success).toBe(true);
  });

  it("场景滑块至少两档", () => {
    const base = {
      id: "s1",
      kind: "slider",
      parameter: "a",
      min: 0.5,
      max: 2.5,
      nodeId: "n-1",
      frames: [{ value: 0.5, props: {} }],
    };
    expect(SliderInteractionSchema.safeParse(base).success).toBe(false);
    expect(
      SliderInteractionSchema.safeParse({ ...base, frames: [{ value: 0.5, props: {} }, { value: 1.5, props: {} }] }).success
    ).toBe(true);
  });
});

describe("playable/3", () => {
  const doc = {
    schemaVersion: "playable/3",
    documentId: "d",
    theme: { id: "classroom" },
    scene: { root: { kind: "group", children: [] } },
    timeline: [],
    duration: 0,
    interactions: [envelope],
  };

  it("接受交互信封", () => {
    expect(PlayableDocumentV3Schema.parse(doc).interactions?.[0]?.kind).toBe("pick");
  });

  it("特性取自信封 feature", () => {
    expect(playableFeatures(PlayableDocumentV3Schema.parse(doc))).toContain("interaction.pick");
  });

  it("参数化几何登记特性", () => {
    const parametric = PlayableDocumentV3Schema.parse({
      ...doc,
      parametric: {
        "s:n#curve-0-0": {
          kind: "baked",
          parameter: "a",
          samples: [
            { parameter: 0.5, path: "M0 0 L1 1" },
            { parameter: 1.5, path: "M0 0 L2 2" },
          ],
        },
      },
    });
    expect(playableFeatures(parametric)).toContain("geometry.parametric");
  });

  it("缺特性时按 requires 报告", () => {
    const withRequires = PlayableDocumentV3Schema.parse({ ...doc, requires: ["interaction.pick"] });
    expect(missingFeatures(withRequires, [])).toEqual(["interaction.pick"]);
  });
});
