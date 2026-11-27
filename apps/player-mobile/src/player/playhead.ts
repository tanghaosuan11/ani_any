export interface Settle {
  time: number;
  ended: boolean;
}

/**
 * tick 之后决定片尾行为：不循环停在 duration 并报告结束，循环回到 0。
 * 中间时刻原样返回，不干预 engine 的时间。
 */
export function settle(time: number, duration: number, loop: boolean): Settle {
  if (duration <= 0) return { time: 0, ended: true };
  if (time < duration) return { time, ended: false };
  return loop ? { time: 0, ended: false } : { time: duration, ended: true };
}
