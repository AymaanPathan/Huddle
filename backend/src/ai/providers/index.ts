// Picks the AI from environment variables:
//   AI_PROVIDER=nemotron-lightning,groq   (first choice, then who steps in if it fails)
// To add another AI: create its file here, then add one entry to PROVIDERS.

import { CLAUDE_DEFAULT_MODEL, createClaudeProvider } from './claude.js';
import { withFallback } from './fallback.js';
import { createGlmFlashProvider, GLM_FLASH_DEFAULT_MODEL } from './glmFlash.js';
import { createGroqProvider, GROQ_DEFAULT_MODEL } from './groq.js';
import { createNemotronBoltProvider, NEMOTRON_BOLT_DEFAULT_MODEL } from './nemotronBolt.js';
import { createNemotronLightningProvider, NEMOTRON_LIGHTNING_DEFAULT_MODEL } from './nemotronLightning.js';
import { createNemotronSuperProvider, NEMOTRON_SUPER_DEFAULT_MODEL } from './nemotronSuper.js';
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
  // Hosted by NVIDIA, each with its own key.
  'nemotron-lightning': {
    create: createNemotronLightningProvider,
    keyVariable: 'NEMOTRON_LIGHTNING_API_KEY',
    modelVariable: 'HUDDLE_NEMOTRON_LIGHTNING_MODEL',
    defaultModel: NEMOTRON_LIGHTNING_DEFAULT_MODEL,
  },
  // The same NVIDIA key works for this one.
  'nemotron-super': {
    create: createNemotronSuperProvider,
    keyVariable: 'NEMOTRON_LIGHTNING_API_KEY',
    modelVariable: 'HUDDLE_NEMOTRON_SUPER_MODEL',
    defaultModel: NEMOTRON_SUPER_DEFAULT_MODEL,
  },
  'nemotron-bolt': {
    create: createNemotronBoltProvider,
    keyVariable: 'NEMOTRON_BOLT_API_KEY',
    modelVariable: 'HUDDLE_NEMOTRON_BOLT_MODEL',
    defaultModel: NEMOTRON_BOLT_DEFAULT_MODEL,
  },
  'glm-flash': {
    create: createGlmFlashProvider,
    keyVariable: 'GLM_FLASH_API_KEY',
    modelVariable: 'HUDDLE_GLM_FLASH_MODEL',
    defaultModel: GLM_FLASH_DEFAULT_MODEL,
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

/** How long the next AI in line waits. On a call, silence is worse than a switch. */
const PATIENCE_MS: Record<Effort, number> = { low: 6000, medium: 15_000, high: 30_000 };

/**
 * Creates the configured AI. Several names separated by commas are tried in
 * that order. Pass names or effort to override the environment.
 */
export function createProvider(
  names = process.env.AI_PROVIDER ?? 'groq',
  effortLevel = process.env.HUDDLE_AI_EFFORT ?? 'low',
): AiProvider {
  // Voice needs fast replies, so reasoning stays low unless asked otherwise.
  const effort = EFFORT_LEVELS.find((level) => level === effortLevel);
  if (!effort) throw new Error(`HUDDLE_AI_EFFORT must be one of: ${EFFORT_LEVELS.join(', ')}`);

  const list = names.split(',').map((name) => name.trim()).filter(Boolean);
  const [only, ...others] = list.map((name) => createOne(name, effort));
  if (!only) throw new Error('AI_PROVIDER is empty');
  return others.length === 0 ? only : withFallback([only, ...others], PATIENCE_MS[effort]);
}

function createOne(name: string, effort: Effort): AiProvider {
  if (!isProviderName(name)) {
    throw new Error(`AI_PROVIDER can be: ${Object.keys(PROVIDERS).join(', ')} (got "${name}")`);
  }
  const entry: ProviderEntry = PROVIDERS[name];
  const apiKey = process.env[entry.keyVariable];
  if (!apiKey) throw new Error(`AI provider "${name}" needs ${entry.keyVariable} in your .env file.`);

  // An empty value in .env means "use the default".
  const customModel = process.env[entry.modelVariable]?.trim() ?? '';
  return entry.create({ apiKey, effort, model: customModel === '' ? entry.defaultModel : customModel });
}
