import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { KnowledgePackSchema } from "../src/index";

const read = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf-8"));

describe("KnowledgePack units 兼容 fixture", () => {
  it("旧产物无 units 仍通过", () => {
    const parsed = KnowledgePackSchema.parse(read("knowledge-pack-legacy.json"));
    expect(parsed.explanationUnits).toBeUndefined();
  });

  it("新产物 units 可解析", () => {
    const parsed = KnowledgePackSchema.parse(read("knowledge-pack-units.json"));
    expect(parsed.explanationUnits?.[0]).toMatchObject({ id: "u1", claimRefs: ["cl1"], role: "mechanism" });
  });
});
