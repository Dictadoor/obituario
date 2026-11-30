/**
 * Obituario – bounded concurrency.
 */

/**
 * Runs `worker` over `items` with at most `limit` calls in flight and keeps the
 * results in input order. After the first failure no new work starts, and that
 * failure is rethrown once in-flight calls settle.
 */
export async function mapBounded<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  let failed = false;
  let failure: unknown;
  const run = async (): Promise<void> => {
    while (!failed && next < items.length) {
      const index = next;
      next += 1;
      try {
        results[index] = await worker(items[index] as T);
      } catch (error) {
        if (!failed) {
          failed = true;
          failure = error;
        }
      }
    }
  };
  const workers = Math.max(1, Math.min(Math.floor(limit), items.length));
  await Promise.all(Array.from({ length: workers }, run));
  if (failed) throw failure;
  return results;
}
