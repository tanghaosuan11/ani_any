export interface EditHistory<T> {
  present: T;
  past: readonly T[];
  future: readonly T[];
}

export const HISTORY_LIMIT = 100;

export function createHistory<T>(present: T): EditHistory<T> {
  return { present, past: [], future: [] };
}

export function commit<T>(history: EditHistory<T>, next: T, limit = HISTORY_LIMIT): EditHistory<T> {
  return { present: next, past: [...history.past, history.present].slice(-limit), future: [] };
}

export function undo<T>(history: EditHistory<T>): EditHistory<T> {
  if (history.past.length === 0) return history;
  return {
    present: history.past[history.past.length - 1]!,
    past: history.past.slice(0, -1),
    future: [history.present, ...history.future],
  };
}

export function redo<T>(history: EditHistory<T>): EditHistory<T> {
  if (history.future.length === 0) return history;
  return {
    present: history.future[0]!,
    past: [...history.past, history.present],
    future: history.future.slice(1),
  };
}

/** 换组件 / 重置：丢弃历史，不产生可撤销条目。 */
export function replace<T>(present: T): EditHistory<T> {
  return createHistory(present);
}

/** 与进入时的快照比较；只看内容，不看引用。 */
export function dirty(present: unknown, baseline: string): boolean {
  return JSON.stringify(present) !== baseline;
}
