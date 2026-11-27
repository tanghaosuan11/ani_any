export interface RunNote {
  star?: boolean;
  note?: string;
  updatedAt: string;
}

export type NoteMap = Record<string, RunNote>;

const KEY = "aniany.debugger.notes.v1";
const LEGACY_KEY = "aniany.studio.notes.v1";

/** 解析失败的条目直接丢弃：备注是辅助信息，坏了也不该把 Debugger 弄崩。 */
export function parseNotes(raw: string | null): NoteMap {
  if (!raw) return {};
  try {
    const value = JSON.parse(raw) as unknown;
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    const out: NoteMap = {};
    for (const [runId, entry] of Object.entries(value as Record<string, unknown>)) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
      const { star, note, updatedAt } = entry as Record<string, unknown>;
      out[runId] = {
        ...(star === true ? { star: true } : {}),
        ...(typeof note === "string" && note.trim() ? { note: note.trim() } : {}),
        updatedAt: typeof updatedAt === "string" ? updatedAt : new Date(0).toISOString(),
      };
    }
    return out;
  } catch {
    return {};
  }
}

export function serializeNotes(notes: NoteMap): string {
  return JSON.stringify(notes);
}

export function setStar(notes: NoteMap, runId: string, star: boolean): NoteMap {
  const current = notes[runId];
  return { ...notes, [runId]: { ...(current ?? {}), star, updatedAt: new Date().toISOString() } };
}

export function setNote(notes: NoteMap, runId: string, note: string): NoteMap {
  const current = notes[runId];
  const trimmed = note.trim();
  return {
    ...notes,
    [runId]: { ...(current ?? {}), ...(trimmed ? { note: trimmed } : {}), updatedAt: new Date().toISOString() },
  };
}

export function readNotes(): NoteMap {
  try {
    return parseNotes(window.localStorage.getItem(KEY) ?? window.localStorage.getItem(LEGACY_KEY));
  } catch {
    return {};
  }
}

export function writeNotes(notes: NoteMap): void {
  try {
    window.localStorage.setItem(KEY, serializeNotes(notes));
  } catch {
    // 隐私模式/配额满：备注写不进去不影响调试。
  }
}
