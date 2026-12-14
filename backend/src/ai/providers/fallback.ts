import type { AiProvider, Completion, CompletionRequest } from './types.js';

/** An AI that just failed is left alone this long, so the next replies don't wait for it. */
const REST_MS = 2 * 60_000;

/**
 * Several AIs as one. Uses the first that works: when one fails, or has
 * produced nothing within `patienceMs`, the next one answers instead.
 */
export function withFallback(providers: readonly AiProvider[], patienceMs: number): AiProvider {
  const [first] = providers;
  if (!first) throw new Error('At least one AI is needed');
  const restingUntil = new Map<AiProvider, number>();
  let current = first;

  return {
    get name() {
      return current.name;
    },
    get model() {
      return current.model;
    },
    async complete(request: CompletionRequest): Promise<Completion> {
      const isResting = (p: AiProvider): boolean => (restingUntil.get(p) ?? 0) > Date.now();
      // Resting ones are still better than silence, so they come last.
      const order = [...providers.filter((p) => !isResting(p)), ...providers.filter(isResting)];
      let lastError: unknown;

      for (const [i, provider] of order.entries()) {
        current = provider;
        const heard = { any: false };
        const slow = new AbortController();
        const isLast = i === order.length - 1;
        const timer = isLast
          ? undefined
          : setTimeout(() => {
              slow.abort(new Error(`no answer within ${String(patienceMs / 1000)} seconds`));
            }, patienceMs);
        try {
          const done = await provider.complete({
            ...request,
            signal: AbortSignal.any([request.signal, slow.signal]),
            onText: (delta) => {
              heard.any = true;
              clearTimeout(timer);
              request.onText(delta);
            },
          });
          if (done.refused && !heard.any && !isLast) throw new Error('declined to reply');
          restingUntil.delete(provider);
          return done;
        } catch (err) {
          // Once he has heard part of a reply, another AI would start over from the beginning.
          if (request.signal.aborted || heard.any) throw err;
          lastError = slow.signal.aborted ? slow.signal.reason : err;
          restingUntil.set(provider, Date.now() + REST_MS);
          const reason = lastError instanceof Error ? lastError.message.slice(0, 160) : String(lastError);
          console.warn(`AI ${provider.name} failed (${reason}).${isLast ? '' : ` Trying ${order[i + 1]?.name ?? ''}.`}`);
        } finally {
          clearTimeout(timer);
        }
      }
      throw lastError;
    },
  };
}
