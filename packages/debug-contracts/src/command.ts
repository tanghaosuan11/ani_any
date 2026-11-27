import type { ArtifactGraph } from "./graph";
import type { ArtifactSource, WritableSource } from "./source";

export interface ArgSpec {
  name: string;
  kind: "string" | "number" | "boolean" | "json";
  required?: boolean;
  description?: string;
}

export interface CommandContext {
  source: ArtifactSource | WritableSource;
  graph?: ArtifactGraph;
  runId?: string;
  stageId?: string;
}

export type CommandResult =
  | { ok: true; value?: unknown }
  | { ok: false; error: string };

export interface Command<Args = Record<string, unknown>> {
  id: string;
  title: string;
  description?: string;
  args: ArgSpec[];
  enabled(ctx: CommandContext): boolean;
  run(ctx: CommandContext, args: Args): Promise<CommandResult>;
}

export interface CommandDescriptor {
  id: string;
  title: string;
  description?: string;
  args: ArgSpec[];
}
