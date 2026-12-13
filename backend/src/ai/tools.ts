import { z } from 'zod';
import type { ToolDefinition } from './providers/types.js';

const CATEGORIES = ['emergency_fall', 'emergency_medical', 'wants_to_talk', 'unwell_non_urgent', 'casual_chat'] as const;
const URGENCY_LEVELS = ['critical', 'high', 'medium', 'low'] as const;
const LANGUAGES = ['hi', 'en'] as const;

/** Models sometimes trail off ("awake and ... ???"). The family shouldn't hear that. */
const isGarbled = (text: string): boolean => text.trim() === '' || /\?\?|\.\.|…/.test(text);

const GENERIC_SUMMARY: Record<(typeof CATEGORIES)[number], string> = {
  emergency_fall: 'He has fallen or needs help.',
  emergency_medical: 'He says he feels very unwell.',
  wants_to_talk: 'He wants to talk to the family.',
  unwell_non_urgent: 'He is not feeling well.',
  casual_chat: 'He called to chat.',
};

export const SituationSchema = z
  .object({
    category: z.enum(CATEGORIES),
    urgency: z.enum(URGENCY_LEVELS),
    summary: z.string(),
    parent_state: z.string(),
    person_requested: z.string().nullable(),
    language: z.enum(LANGUAGES),
  })
  .transform((s) => ({
    ...s,
    summary: isGarbled(s.summary) ? GENERIC_SUMMARY[s.category] : s.summary.trim().slice(0, 300),
    parent_state: isGarbled(s.parent_state) ? 'unknown' : s.parent_state.trim().slice(0, 200),
  }));

export type Situation = z.infer<typeof SituationSchema>;
export type SpokenLanguage = (typeof LANGUAGES)[number];

export const SwitchLanguageSchema = z.object({ language: z.enum(LANGUAGES) });

export const REPORT_SITUATION_TOOL = 'report_situation';
export const SWITCH_LANGUAGE_TOOL = 'switch_language';

export const tools: ToolDefinition[] = [
  {
    name: REPORT_SITUATION_TOOL,
    description:
      'Record why the parent is calling so the care plan can act on it: it rings the family in an emergency, or calls the person he asks for. Call it as soon as you understand the situation, and again only if it clearly changes.',
    strict: true,
    schema: {
      type: 'object',
      additionalProperties: false,
      required: ['category', 'urgency', 'summary', 'parent_state', 'person_requested', 'language'],
      properties: {
        category: { type: 'string', enum: [...CATEGORIES], description: 'What kind of situation this is.' },
        urgency: {
          type: 'string',
          enum: [...URGENCY_LEVELS],
          description: 'critical = possible life threat; high = needs a family member now; medium = today; low = no action needed.',
        },
        summary: {
          type: 'string',
          description:
            'In ENGLISH: translate what he said, never Hindi script. One or two short sentences a family member or neighbour will hear before being connected. Use his name, not "your father". Only facts he told you. Example: "Ramesh-ji fell in the bathroom. He is awake and talking but cannot get up."',
        },
        parent_state: {
          type: 'string',
          description:
            'In ENGLISH, never Hindi script. A few words on his condition and where he is, only what he has said. Write exactly "unknown" if he has not said. Never guess.',
        },
        person_requested: {
          type: ['string', 'null'],
          description: 'Name of the family member he asked for, if any; otherwise null.',
        },
        language: {
          type: 'string',
          enum: [...LANGUAGES],
          description: 'Language he is speaking: hi for Hindi or Hinglish, en for English.',
        },
      },
    },
  },
  {
    name: SWITCH_LANGUAGE_TOOL,
    description:
      'Switch speech recognition and voice between Hindi and English. Call it when he asks to change language, or is clearly speaking full sentences in the other one. Hindi mode also understands English words, so do not switch for a few words.',
    strict: true,
    schema: {
      type: 'object',
      additionalProperties: false,
      required: ['language'],
      properties: { language: { type: 'string', enum: [...LANGUAGES] } },
    },
  },
];
