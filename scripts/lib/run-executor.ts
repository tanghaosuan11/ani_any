import { SerialExecutor } from "@aniany/pipeline";

const executor = new SerialExecutor();

/** 所有写运行目录的入口共用同一个进程级串行队列。 */
export function runExclusive<T>(task: () => Promise<T>): Promise<T> {
  return executor.run(task);
}
