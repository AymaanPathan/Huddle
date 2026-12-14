import { z } from 'zod';
import { NEEDS } from '../care/needs.js';
import type { ToolDefinition } from './providers/types.js';

const CATEGORIES = ['emergency_fall', 'emergency_medical', 'wants_to_talk', ...NEEDS, 'unwell_non_urgent', 'casual_chat'] as const;
const URGENCY_LEVELS = ['urgent', 'today', 'whenever'] as const;
const LANGUAGES = ['hi', 'en'] as const;

/** Models sometimes trail off ("awake and ... ???"). The family shouldn't hear that. */
const isGarbled = (text: string): boolean => text.trim() === '' || /\?\?|\.\.|…/.test(text);

const GENERIC_SUMMARY: Record<(typeof CATEGORIES)[number], { en: string; hi: string }> = {
  emergency_fall: { en: 'He has fallen or needs help.', hi: 'वे गिर गए हैं या उन्हें मदद चाहिए।' },
  emergency_medical: { en: 'He says he feels very unwell.', hi: 'उनकी तबीयत बहुत खराब है।' },
  wants_to_talk: { en: 'He wants to talk to the family.', hi: 'वे परिवार से बात करना चाहते हैं।' },
  medicine: { en: 'He needs medicine.', hi: 'उन्हें दवाई चाहिए।' },
  ride: { en: 'He needs a ride.', hi: 'उन्हें कहीं जाना है।' },
  bill: { en: 'He needs help with a bill.', hi: 'उन्हें bill भरने में मदद चाहिए।' },
  doctor_visit: { en: 'He needs to see a doctor.', hi: 'उन्हें doctor के पास जाना है।' },
  errand: { en: 'He needs something done.', hi: 'उन्हें किसी काम में मदद चाहिए।' },
  lonely: { en: 'He would like some company.', hi: 'वे किसी से बात करना चाहते हैं।' },
  unwell_non_urgent: { en: 'He is not feeling well.', hi: 'उनकी तबीयत ठीक नहीं है।' },
  casual_chat: { en: 'He called to chat.', hi: 'उन्होंने बात करने के लिए call किया।' },
};

/** Other sentences follow it in texts and briefings, so it needs its full stop. */
const sentence = (text: string, stop = '.'): string => {
  const trimmed = text.trim().slice(0, 300);
  return /[.!?।]$/.test(trimmed) ? trimmed : trimmed + stop;
};

/** Models sometimes write "null" or "unknown" instead of leaving it empty. */
const detail = (text: string | null): string | null =>
  text === null || isGarbled(text) || /^(null|none|unknown|n\/a)$/i.test(text.trim()) ? null : text.trim().slice(0, 100);

function urgencyOf(category: (typeof CATEGORIES)[number], reported: (typeof URGENCY_LEVELS)[number], due: string | null) {
  if (category.startsWith('emergency')) return 'urgent';
  // Without a date, these can wait. Models like to call everything "today".
  const canWait = category === 'bill' || category === 'errand';
  return canWait && detail(due) === null && reported === 'today' ? 'whenever' : reported;
}

export const SituationSchema = z
  .object({
    category: z.enum(CATEGORIES),
    urgency: z.enum(URGENCY_LEVELS),
    summary: z.string(),
    summary_hindi: z.string(),
    item: z.string().nullable(),
    due: z.string().nullable(),
    parent_state: z.string(),
    person_requested: z.string().nullable(),
    language: z.enum(LANGUAGES),
  })
  .transform((s) => ({
    ...s,
    urgency: urgencyOf(s.category, s.urgency, s.due),
    summary: isGarbled(s.summary) ? GENERIC_SUMMARY[s.category].en : sentence(s.summary),
    summary_hindi: isGarbled(s.summary_hindi) ? GENERIC_SUMMARY[s.category].hi : sentence(s.summary_hindi, '।'),
    item: detail(s.item),
    due: detail(s.due),
    person_requested: detail(s.person_requested),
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
      'Record what the parent needs so Huddle can act on it: it rings the family in an emergency, calls the person he asks for, or asks a helper. Call it as soon as you understand, once for each separate need, and again only if a need clearly changes or you learn a missing detail.',
    strict: true,
    schema: {
      type: 'object',
      additionalProperties: false,
      required: ['category', 'urgency', 'summary', 'summary_hindi', 'item', 'due', 'parent_state', 'person_requested', 'language'],
      properties: {
        category: { type: 'string', enum: [...CATEGORIES], description: 'What kind of situation this is.' },
        urgency: {
          type: 'string',
          enum: [...URGENCY_LEVELS],
          description: 'urgent = needs someone right now; today = should happen today, such as medicine or a visit; whenever = can wait, such as a bill, or no action needed.',
        },
        summary: {
          type: 'string',
          description:
            'In ENGLISH: translate what he said, never Hindi script. One or two short sentences a family member or neighbour will hear before being connected. Use his name, not "your father". Only facts he told you. Example: "Ramesh-ji fell in the bathroom. He is awake and talking but cannot get up."',
        },
        summary_hindi: {
          type: 'string',
          description: 'The same summary in simple Hindi, in Devanagari script, for helpers who speak Hindi.',
        },
        item: {
          type: ['string', 'null'],
          description:
            'In ENGLISH, what exactly he needs: the medicine name copied from his medicines list ("Telma 40"), the bill ("electricity bill"), or the place to go. null if it does not apply or he has not said.',
        },
        due: {
          type: ['string', 'null'],
          description: 'In ENGLISH, only a day or time he said himself, e.g. "tomorrow at 11 AM" or "by Friday". null if he did not say one. Never fill in "today" yourself.',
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
