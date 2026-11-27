import { describe, expect, it } from "vitest";
import { catalogIssues } from "@aniany/authoring";
import { visualCapabilitiesOfCatalog } from "@aniany/contracts";
import * as profileModule from "@aniany/domains/profiles";
import { DOMAIN_PROFILES } from "@aniany/domains/profiles";

const profiles = DOMAIN_PROFILES;

function isProfile(value: unknown): value is { id: string } {
  return typeof value === "object" && value !== null && "id" in value && typeof (value as { id?: unknown }).id === "string";
}

describe("领域 profile conformance", () => {
  it("id 唯一", () => {
    expect(new Set(profiles.map((profile) => profile.id)).size).toBe(profiles.length);
  });

  it("导出的 profile 都已注册", () => {
    const exported = Object.entries(profileModule)
      .filter(([name, value]) => name.endsWith("Profile") && isProfile(value))
      .map(([, value]) => (value as { id: string }).id);
    expect(new Set(exported)).toEqual(new Set(profiles.map((profile) => profile.id)));
  });

  it("组件与编译设置一致", () => {
    for (const profile of profiles) {
      expect(profile.compileSettings.components.contentHash, profile.id).toBe(profile.components.contentHash);
    }
  });

  it("目录与组件能力互为覆盖", () => {
    for (const profile of profiles) {
      expect(catalogIssues(profile.visualCatalog, profile.components), profile.id).toEqual([]);
    }
  });

  it("能力快照只投影主画面", () => {
    for (const profile of profiles) {
      const projected = visualCapabilitiesOfCatalog(profile.visualCatalog).map((descriptor) => descriptor.id);
      expect(profile.capabilitySnapshot.visual.map((descriptor) => descriptor.id), profile.id).toEqual(projected);
    }
  });

  it("示意图任务都声明领域", () => {
    for (const profile of profiles) {
      for (const task of profile.figure?.tasks ?? []) {
        expect(task.domain.length, profile.id).toBeGreaterThan(0);
      }
    }
  });
});
