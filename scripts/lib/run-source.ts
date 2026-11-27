import type { SourceBundle } from "@aniany/contracts";
import { FileArtifactStore, FileRunStore } from "@aniany/pipeline";
import { AI_RUNS_DIR, isSafeRunId, runDir } from "./run-history";

export interface RunSourceView {
  document?: { id: string; title?: string; text: string; format: "text" | "markdown" };
  spans: Array<{ id: string; label?: string; text: string; start: number; end: number }>;
}

/** 读取运行保存的 source 产物，供 Answer 引用回链原文；没有产物时返回 undefined。 */
export async function readRunSource(runId: string, baseDir: string = AI_RUNS_DIR): Promise<RunSourceView | undefined> {
  if (!isSafeRunId(runId)) return undefined;
  const dir = runDir(runId, baseDir);
  try {
    const manifest = await new FileRunStore(dir).load(runId);
    const ref = manifest?.outputs["source"];
    if (!ref) return undefined;
    const source = (await new FileArtifactStore(dir).read(ref)).payload as SourceBundle;
    const document = source.request.document;
    return {
      ...(document
        ? {
            document: {
              id: document.id,
              ...(document.title ? { title: document.title } : {}),
              text: document.text,
              format: document.format,
            },
          }
        : {}),
      spans: (source.spans ?? []).map((span) => ({
        id: span.id,
        ...(span.label ? { label: span.label } : {}),
        text: span.text,
        start: span.start,
        end: span.end,
      })),
    };
  } catch {
    return undefined;
  }
}
