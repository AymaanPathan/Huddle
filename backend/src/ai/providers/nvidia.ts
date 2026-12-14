import { createOpenAiCompatibleProvider } from './openaiCompatible.js';
import type { AiProvider, ProviderOptions } from './types.js';

/** What every NVIDIA hosted model shares. Each model has its own file with its own settings. */
export function createNvidiaProvider(
  name: string,
  { apiKey, model }: ProviderOptions,
  extraBody: Record<string, unknown>,
): AiProvider {
  return createOpenAiCompatibleProvider({
    name,
    baseURL: 'https://integrate.api.nvidia.com/v1',
    apiKey,
    model,
    maxTokensField: 'max_tokens',
    extraBody,
  });
}
