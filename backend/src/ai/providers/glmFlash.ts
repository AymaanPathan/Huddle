import { createNvidiaProvider } from './nvidia.js';
import type { AiProvider, Effort, ProviderOptions } from './types.js';

// https://build.nvidia.com/z-ai/glm-5.3-flash
export const GLM_FLASH_DEFAULT_MODEL = 'z-ai/glm-5.3-flash';

/** This model always thinks first, and knows only these levels. Without one it uses "max". */
const REASONING: Record<Effort, 'low' | 'high' | 'max'> = { low: 'low', medium: 'high', high: 'max' };

export function createGlmFlashProvider(options: ProviderOptions): AiProvider {
  return createNvidiaProvider('glm-flash', options, { reasoning_effort: REASONING[options.effort] });
}
