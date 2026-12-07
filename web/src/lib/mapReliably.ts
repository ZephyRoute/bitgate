/**
 * Runs `fn` over `items` with at most `limit` calls in flight, retrying each one twice. The
 * shared-address check fails closed on any error, so one rate-limited read of the public RPC
 * should not block every reservation.
 */
export async function mapReliably<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      for (let attempt = 0; ; attempt++) {
        try {
          out[i] = await fn(items[i]);
          break;
        } catch (e) {
          if (attempt >= 2) throw e;
          await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
        }
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}
