import type { Situation, SpokenLanguage } from './tools.js';

// If the AI can't be reached (rate limit, outage), a cry for help must still
// reach the family. This only runs when the AI has failed, so it's simple
// and leans towards raising the alarm.

const MEDICAL =
  /सीने|छाती|साँस|सांस|बेहोश|खून|ख़ून|लकवा|दौरा|chest pain|breath|unconscious|bleeding|stroke|heart attack|seene mein|saans|behosh|khoon/i;
const FALL =
  /गिर ग|गिर प|चोट|उठ नहीं|बचाओ|मदद|\bfell\b|fallen|i'm hurt|i am hurt|can't get up|cannot get up|help me|gir ga|chot|uth nahi|bachao|madad/i;

export function detectEmergency(callerText: string, parentName: string): Situation | null {
  const medical = MEDICAL.test(callerText);
  if (!medical && !FALL.test(callerText)) return null;
  return {
    category: medical ? 'emergency_medical' : 'emergency_fall',
    urgency: 'critical',
    summary: medical ? `${parentName} says he feels very unwell.` : `${parentName} has fallen or needs help.`,
    parent_state: 'unknown',
    person_requested: null,
    language: spokenLanguage(callerText),
  };
}

export function spokenLanguage(text: string): SpokenLanguage {
  return /\p{Script=Devanagari}/u.test(text) ? 'hi' : 'en';
}
