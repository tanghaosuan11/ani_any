import type { ArtifactKindAdapter } from "@aniany/debug-contracts";

const registry = new Map<string, ArtifactKindAdapter>();

export function registerAdapter(adapter: ArtifactKindAdapter): void {
  registry.set(adapter.kind, adapter);
}

export function adapterFor(kind: string | undefined): ArtifactKindAdapter | undefined {
  return kind ? registry.get(kind) : undefined;
}

export function artifactKinds(): readonly string[] {
  return [...registry.keys()];
}
