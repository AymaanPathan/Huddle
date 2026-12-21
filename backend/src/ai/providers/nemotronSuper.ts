import { createNvidiaProvider } from './nvidia.js';
import type { AiProvider, ProviderOptions } from './types.js';

// https://build.nvidia.com/nvidia/nemotron-3.5-super-vl-120b-a12b
export const NEMOTRON_SUPER_DEFAULT_MODEL = 'nvidia/nemotron-3.5-super-vl-120b-a12b';

/** Careful enough to plan, and fast as long as it doesn't think first: that takes over 10 seconds. */
export function createNemotronSuperProvider(options: ProviderOptions): AiProvider {
  return createNvidiaProvider('nemotron-super', options, {
    chat_template_kwargs: { enable_thinking: options.effort === 'high' },
  });
}
