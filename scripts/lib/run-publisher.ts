import type { ArtifactRef, CompiledArtifact } from "@aniany/contracts";
import { publishPlayable } from "@aniany/pipeline";
import { createPlayableRecord } from "@aniany/workflow/build";
import type { GenerationTiming } from "./generation-timing";
import { prunePublications } from "./publication-gc";
import type { BuildInputSnapshot } from "@aniany/pipeline";
import { finishRun, type OpenedRun, type RunIdentity } from "./run-artifacts";
import { readRunMeta, recordRun, type PublishCommit, type RunMeta } from "./run-history";

export interface CompiledPlayable {
  playable: string;
  compiled: CompiledArtifact;
  compileRef: ArtifactRef;
}

export interface BuildInfo {
  buildId?: string;
  playableId?: string;
  error?: string;
}

export interface PublishRunInput {
  runId: string;
  opened: OpenedRun;
  result: Parameters<typeof finishRun>[0]["result"];
  identity: RunIdentity & { timing: GenerationTiming };
  accepted: CompiledPlayable;
  snapshot?: BuildInputSnapshot;
  enhancement?: RunMeta["enhancement"];
  record?: boolean;
  existingBuild?: BuildInfo;
  keepVersions?: number;
}

export type { PublishCommit } from "./run-history";

export interface PublishedRun {
  commit: PublishCommit;
  durationMs?: number;
  buildId?: string;
  playableId?: string;
  buildError?: string;
  meta: RunMeta;
}

/**
 * 发布一次运行：BuildSnapshot / PlayableRecord → meta → Publication 指针。
 * 指针失败只写 buildError，不推翻已生成的 playable。
 */
export async function publishRun(input: PublishRunInput): Promise<PublishedRun> {
  let build = input.existingBuild;
  let commit: PublishCommit = "meta-only";
  if (input.record !== false && input.snapshot) {
    try {
      build = await recordBuild(input);
    } catch (err) {
      build = { error: err instanceof Error ? err.message : String(err) };
    }
  }

  const previous = input.record === false ? readRunMeta(input.runId, input.opened.baseDir) : undefined;
  const finished = await finishRun({
    runId: input.runId,
    opened: input.opened,
    result: input.result,
    writePlayable: false,
    identity: {
      ...input.identity,
      ...(input.enhancement ? { enhancement: input.enhancement } : {}),
      ...(previous?.publish ? { publish: previous.publish } : {}),
      ...(build?.error ? { publish: { commit: "meta-only" as const, error: build.error } } : {}),
    },
  });
  const { durationMs } = finished;
  let meta = finished.meta;

  if (input.record !== false && build?.playableId) {
    try {
      await publishPlayable(input.opened.playables, input.opened.publications, build.playableId);
      commit = "published";
      meta = { ...meta, publish: { commit: "published" } };
      recordRun(meta, input.opened.baseDir);
    } catch (err) {
      commit = "pointer-failed";
      build = { ...build, error: err instanceof Error ? err.message : String(err) };
      meta = { ...meta, publish: { commit: "pointer-failed", error: build.error } };
      recordRun(meta, input.opened.baseDir);
    }
  }

  if (input.record !== false) {
    try {
      await prunePublications(input.runId, input.opened.baseDir, input.keepVersions ?? 3, {
        artifacts: input.opened.artifacts,
        buildSnapshots: input.opened.buildSnapshots,
        playables: input.opened.playables,
        publications: input.opened.publications,
      });
    } catch {
      // 版本清理失败不影响本次发布。
    }
  }

  return {
    commit,
    ...(durationMs !== undefined ? { durationMs } : {}),
    ...(build?.buildId ? { buildId: build.buildId } : {}),
    ...(build?.playableId ? { playableId: build.playableId } : {}),
    ...(build?.error ? { buildError: build.error } : {}),
    meta,
  };
}

async function recordBuild(input: PublishRunInput): Promise<BuildInfo> {
  const snapshot = input.snapshot!;
  await input.opened.buildSnapshots.save(snapshot);
  const record = createPlayableRecord({
    buildId: snapshot.buildId,
    runId: input.runId,
    artifact: input.accepted.compiled,
    artifactRef: input.accepted.compileRef,
  });
  await input.opened.playables.save(record);
  return { buildId: snapshot.buildId, playableId: record.playableId };
}
