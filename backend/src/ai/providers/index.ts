// Picks the AI from environment variables:
//   AI_PROVIDER=groq | nvidia | claude
// To add another AI: create its file here, then add one entry to PROVIDERS.

import { CLAUDE_DEFAULT_MODEL, createClaudeProvider } from './claude.js';
import { createGroqProvider, GROQ_DEFAULT_MODEL } from './groq.js';
import { createNvidiaProvider, NVIDIA_DEFAULT_MODEL } from './nvidia.js';
import type { AiProvider, Effort, ProviderOptions } from './types.js';

interface ProviderEntry {
  create: (options: ProviderOptions) => AiProvider;
  keyVariable: string;
  modelVariable: string;
  defaultModel: string;
}

const PROVIDERS = {
  groq: {
    create: createGroqProvider,
    keyVariable: 'GROQ_API_KEY',
    modelVariable: 'HUDDLE_GROQ_MODEL',
    defaultModel: GROQ_DEFAULT_MODEL,
  },
  nvidia: {
    create: createNvidiaProvider,
    keyVariable: 'NVIDIA_API_KEY',
    modelVariable: 'HUDDLE_NVIDIA_MODEL',
    defaultModel: NVIDIA_DEFAULT_MODEL,
  },
  claude: {
    create: createClaudeProvider,
    keyVariable: 'ANTHROPIC_API_KEY',
    modelVariable: 'HUDDLE_CLAUDE_MODEL',
    defaultModel: CLAUDE_DEFAULT_MODEL,
  },
} satisfies Record<string, ProviderEntry>;

const EFFORT_LEVELS: readonly Effort[] = ['low', 'medium', 'high'];

function isProviderName(name: string): name is keyof typeof PROVIDERS {
  return Object.hasOwn(PROVIDERS, name);
}

/** Creates the configured AI. Pass a name or effort to override the environment. */
export function createProvider(
  name = process.env.AI_PROVIDER ?? 'groq',
  effortLevel = process.env.HUDDLE_AI_EFFORT ?? 'low',
): AiProvider {
  if (!isProviderName(name)) {
    throw new Error(`AI_PROVIDER must be one of: ${Object.keys(PROVIDERS).join(', ')} (got "${name}")`);
  }
  const entry: ProviderEntry = PROVIDERS[name];

  const apiKey = process.env[entry.keyVariable];
  if (!apiKey) throw new Error(`AI provider "${name}" needs ${entry.keyVariable} in your .env file.`);

  // Voice needs fast replies, so reasoning stays low unless asked otherwise.
  const effort = EFFORT_LEVELS.find((level) => level === effortLevel);
  if (!effort) throw new Error(`HUDDLE_AI_EFFORT must be one of: ${EFFORT_LEVELS.join(', ')}`);

  // An empty value in .env means "use the default".
  const customModel = process.env[entry.modelVariable]?.trim() ?? '';
  return entry.create({ apiKey, effort, model: customModel === '' ? entry.defaultModel : customModel });
}
