/** 同一时刻只执行一次任务；并发调用共享同一个在途 Promise。 */
export function singleFlight<T>(task: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | null = null;
  return () => {
    if (pending) {
      return pending;
    }
    pending = task().finally(() => {
      pending = null;
    });
    return pending;
  };
}
