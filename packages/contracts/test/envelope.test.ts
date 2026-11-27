import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  artifactEnvelopeSchema,
  type ArtifactEnvelope,
  type Schema,
} from "../src/index";

/** 一个满足 Schema<T> 结构接口的最小假 Schema，验证框架不绑定 zod。 */
function fakeSchema<T>(f: (x: unknown) => T): Schema<T> {
  return { parse: f };
}

describe("ArtifactEnvelope", () => {
  const payloadSchema = z.object({ n: z.number() });

  it("正例：包一层任意 payload 并校验通过", () => {
    const envelopeSchema = artifactEnvelopeSchema(payloadSchema);
    const result = envelopeSchema.safeParse({
      kind: "example",
      schemaVersion: "example/1",
      producer: {
        stageId: "source",
        contractVersion: "1",
        implementationVersion: "1",
        runId: "run-1",
        stageRunId: "stage-run-1",
      },
      inputRefs: [],
      payload: { n: 1 },
      diagnostics: [],
    });
    expect(result.success).toBe(true);
  });

  it("反例：payload 结构不符时失败", () => {
    const envelopeSchema = artifactEnvelopeSchema(payloadSchema);
    const result = envelopeSchema.safeParse({
      kind: "example",
      schemaVersion: "example/1",
      producer: {
        stageId: "source",
        contractVersion: "1",
        implementationVersion: "1",
        runId: "run-1",
        stageRunId: "stage-run-1",
      },
      inputRefs: [],
      payload: { n: "wrong" },
      diagnostics: [],
    });
    expect(result.success).toBe(false);
  });

  it("Schema<T> 接受 zod 与自定义", () => {
    const zodSchema: Schema<{ n: number }> = payloadSchema;
    expect(zodSchema.parse({ n: 2 })).toEqual({ n: 2 });

    const custom = fakeSchema<number>((x) => Number(x));
    expect(custom.parse("3")).toBe(3);
  });

  it("泛型 Envelope 仅编译期可用", () => {
    const env: ArtifactEnvelope<{ n: number }> = {
      kind: "example",
      schemaVersion: "example/1",
      producer: {
        stageId: "source",
        contractVersion: "1",
        implementationVersion: "1",
        runId: "run-1",
        stageRunId: "stage-run-1",
      },
      inputRefs: [],
      payload: { n: 1 },
      diagnostics: [],
    };
    expect(env.payload.n).toBe(1);
  });
});
