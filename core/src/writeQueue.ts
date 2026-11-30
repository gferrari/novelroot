import { pathComparisonKey } from "./paths.ts";

const queues = new Map<string, Promise<void>>();

/**
 * Serializes filesystem mutations per file. Different files remain independent,
 * and a rejected write never blocks the next one.
 */
export function enqueueWrite<T>(path: string, task: () => Promise<T>): Promise<T> {
  const key = pathComparisonKey(path);
  const previous = queues.get(key) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(task);
  const settled = next.then(
    () => undefined,
    () => undefined,
  );
  queues.set(key, settled);
  void settled.finally(() => {
    if (queues.get(key) === settled) queues.delete(key);
  });
  return next;
}
