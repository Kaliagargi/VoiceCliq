export interface RetryOptions {
  attempts: number;
  baseDelayMs: number;
  maxDelayMs?: number;
  shouldRetry?: (error: unknown) => boolean;
}

export async function withRetry<T>(fn: () => Promise<T>, options: RetryOptions): Promise<T> {
  const { attempts, baseDelayMs, maxDelayMs = 8000, shouldRetry = () => true } = options;
  let lastError: unknown;

  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (attempt >= attempts || !shouldRetry(error)) {
        throw error;
      }
      const exp = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1));
      const jitter = Math.random() * 0.25 * exp;
      await new Promise((resolve) => setTimeout(resolve, exp + jitter));
    }
  }

  throw lastError;
}

export function chunkTextForPolly(text: string, maxChunkLength = 2800): string[] {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) return [];
  if (normalized.length <= maxChunkLength) return [normalized];

  const sentences = normalized.match(/[^.!?]+[.!?]*\s*/g) ?? [normalized];
  const chunks: string[] = [];
  let current = "";

  for (const sentence of sentences) {
    if (sentence.length > maxChunkLength) {
      if (current.trim()) {
        chunks.push(current.trim());
        current = "";
      }
      let offset = 0;
      while (offset < sentence.length) {
        chunks.push(sentence.slice(offset, offset + maxChunkLength).trim());
        offset += maxChunkLength;
      }
      continue;
    }

    if ((current + sentence).length > maxChunkLength) {
      if (current.trim()) chunks.push(current.trim());
      current = sentence;
    } else {
      current += sentence;
    }
  }

  if (current.trim()) chunks.push(current.trim());
  return chunks;
}
