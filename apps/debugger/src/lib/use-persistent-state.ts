import { useState } from "react";

/**
 * sessionStorage 持久化的 state：热重载 / 刷新后保留调试现场（搜索词、过滤开关等）。
 * 值必须是 JSON 可序列化的；读失败回退初始值。
 */
export function usePersistentState<T>(key: string, initial: T | (() => T)): [T, (value: T | ((prev: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = sessionStorage.getItem(key);
      if (raw !== null) return JSON.parse(raw) as T;
    } catch {
      // 坏数据或隐私模式：用初始值。
    }
    return typeof initial === "function" ? (initial as () => T)() : initial;
  });

  const set = (next: T | ((prev: T) => T)): void => {
    setValue((prev) => {
      const resolved = typeof next === "function" ? (next as (prev: T) => T)(prev) : next;
      try {
        sessionStorage.setItem(key, JSON.stringify(resolved));
      } catch {
        // 配额满 / 存储不可用时只更新内存。
      }
      return resolved;
    });
  };

  return [value, set];
}
