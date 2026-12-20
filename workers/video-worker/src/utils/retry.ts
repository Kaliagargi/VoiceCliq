export async function retryAsync<T>(fn: () => Promise<T>, attempts = 3, baseDelayMs = 400): Promise<T> {
  let lastError: unknown;
  for (let i = 1; i <= attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (i >= attempts) break;
      await new Promise((r) => setTimeout(r, Math.min(8000, baseDelayMs * 2 ** (i - 1))));
    }
  }
  throw lastError;
}
