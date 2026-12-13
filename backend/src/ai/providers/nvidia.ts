import { createOpenAiCompatibleProvider } from './openaiCompatible.js';
import type { AiProvider, ProviderOptions } from './types.js';

// Models: https://build.nvidia.com/models
export const NVIDIA_DEFAULT_MODEL = 'nvidia/nemotron-3.5-lightning-30b-a3b';

/** NVIDIA hosted models (NIM). */
export function createNvidiaProvider({ apiKey, model, effort }: ProviderOptions): AiProvider {
  return createOpenAiCompatibleProvider({
    name: 'nvidia',
    baseURL: 'https://integrate.api.nvidia.com/v1',
    apiKey,
    model,
    maxTokensField: 'max_tokens',
    // Nemotron thinks before answering by default, which is too slow for a call.
    extraBody: { chat_template_kwargs: { enable_thinking: effort !== 'low' } },
  });
}
