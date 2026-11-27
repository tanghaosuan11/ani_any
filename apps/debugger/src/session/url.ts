import type { DebugSession, SessionFocus } from "@aniany/debug-contracts";

export interface LocationSession {
  runId?: string;
  focus: Partial<SessionFocus>;
}

/** hash 保持旧格式（run/stage/node/panel/t），已有深链不失效。 */
export function readLocationSession(hash: string): LocationSession {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const time = Number(params.get("t"));
  return {
    ...(params.get("run") ? { runId: params.get("run")! } : {}),
    focus: {
      ...(params.get("stage") ? { stageId: params.get("stage")! } : {}),
      ...(params.get("node") ? { node: params.get("node")! } : {}),
      ...(params.get("panel") ? { panel: params.get("panel")! } : {}),
      ...(Number.isFinite(time) && time > 0 ? { time } : {}),
    },
  };
}

export function sessionHash(session: DebugSession, time?: number): string {
  const params = new URLSearchParams();
  params.set("run", session.runId);
  if (session.focus.stageId) params.set("stage", session.focus.stageId);
  if (session.focus.node) params.set("node", session.focus.node);
  if (session.focus.panel) params.set("panel", session.focus.panel);
  const at = time ?? session.focus.time;
  if (at) params.set("t", String(Math.round(at)));
  return `#${params.toString()}`;
}
