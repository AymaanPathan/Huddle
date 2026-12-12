import type Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';

export const SITUATION_CATEGORIES = [
  'emergency_fall',
  'emergency_medical',
  'wants_to_talk',
  'unwell_non_urgent',
  'casual_chat',
] as const;

export const URGENCY_LEVELS = ['critical', 'high', 'medium', 'low'] as const;

/** Runtime validation for the tool input (the streaming parser is tolerant, so we check). */
export const SituationSchema = z.object({
  category: z.enum(SITUATION_CATEGORIES),
  urgency: z.enum(URGENCY_LEVELS),
  summary: z.string().min(1),
  parent_state: z.string(),
  person_requested: z.string().nullable(),
});

export type Situation = z.infer<typeof SituationSchema>;

export const REPORT_SITUATION_TOOL = 'report_situation';

export const tools: Anthropic.Beta.BetaTool[] = [
  {
    name: REPORT_SITUATION_TOOL,
    description:
      "Record why the parent is calling so the care plan can act on it (alert family, call someone, log it). Call it as soon as you understand the situation, and again only if it clearly changes.",
    strict: true,
    eager_input_streaming: true,
    input_schema: {
      type: 'object',
      additionalProperties: false,
      required: ['category', 'urgency', 'summary', 'parent_state', 'person_requested'],
      properties: {
        category: {
          type: 'string',
          enum: [...SITUATION_CATEGORIES],
          description: 'What kind of situation this is.',
        },
        urgency: {
          type: 'string',
          enum: [...URGENCY_LEVELS],
          description: 'critical = possible life threat; high = needs a family member now; medium = today; low = no action needed.',
        },
        summary: {
          type: 'string',
          description:
            'One or two short English sentences a family member will hear before being connected, e.g. "Your father fell in the bathroom a minute ago. He is awake and talking but cannot get up."',
        },
        parent_state: {
          type: 'string',
          description: 'What is known about his condition: conscious, talking, bleeding, location in the home. "unknown" if not known yet.',
        },
        person_requested: {
          type: ['string', 'null'],
          description: 'Name of the family member he asked for, if any; otherwise null.',
        },
      },
    },
  },
];
