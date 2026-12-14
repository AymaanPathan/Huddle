import { createNvidiaProvider } from './nvidia.js';
import type { AiProvider, ProviderOptions } from './types.js';

// https://build.nvidia.com/nvidia/nemotron-3.5-bolt-e4b
export const NEMOTRON_BOLT_DEFAULT_MODEL = 'nvidia/nemotron-3.5-bolt-e4b';

export function createNemotronBoltProvider(options: ProviderOptions): AiProvider {
  return createNvidiaProvider('nemotron-bolt', options, {
    chat_template_kwargs: { enable_thinking: options.effort !== 'low' },
    // NVIDIA needs this off to recognise the model's tool calls.
    skip_special_tokens: false,
    // NVIDIA's recommended sampling for this model.
    temperature: 1,
    top_p: 0.95,
  });
}
