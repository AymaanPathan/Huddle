import { createOpenAiCompatibleProvider } from './openaiCompatible.js';
import type { AiProvider, ProviderOptions } from './types.js';

// Models: https://console.groq.com/docs/models
export const GROQ_DEFAULT_MODEL = 'openai/gpt-oss-120b';

/** Groq: very fast replies, which suits phone calls. */
export function createGroqProvider({ apiKey, model, effort }: ProviderOptions): AiProvider {
  return createOpenAiCompatibleProvider({
    name: 'groq',
    baseURL: 'https://api.groq.com/openai/v1',
    apiKey,
    model,
    maxTokensField: 'max_completion_tokens',
    // Keep the model's private reasoning out of the reply, or it would be spoken aloud.
    extraBody: { reasoning_effort: effort, include_reasoning: false },
  });
}
