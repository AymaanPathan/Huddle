import { createNvidiaProvider } from './nvidia.js';
import type { AiProvider, ProviderOptions } from './types.js';

// https://build.nvidia.com/nvidia/nemotron-3.5-lightning-30b-a3b
export const NEMOTRON_LIGHTNING_DEFAULT_MODEL = 'nvidia/nemotron-3.5-lightning-30b-a3b';

export function createNemotronLightningProvider(options: ProviderOptions): AiProvider {
  return createNvidiaProvider('nemotron-lightning', options, {
    // It thinks before answering unless told not to, which is too slow for a call.
    chat_template_kwargs: { enable_thinking: options.effort !== 'low' },
  });
}
