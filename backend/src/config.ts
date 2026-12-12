// All settings come from environment variables, so switching between the
// trial and paid Twilio accounts is just a different .env file.

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing environment variable ${name}. Copy .env.example to .env and fill it in.`);
  }
  return value;
}

function oneOf<T extends string>(name: string, allowed: readonly T[], fallback: T): T {
  const value = process.env[name] ?? fallback;
  if (!(allowed as readonly string[]).includes(value)) {
    throw new Error(`${name} must be one of: ${allowed.join(', ')} (got "${value}")`);
  }
  return value as T;
}

export const VOICE_MODES = ['greeting', 'ai'] as const;
export type VoiceMode = (typeof VOICE_MODES)[number];

// multi  = auto-detects Hindi/English per sentence (Deepgram + ElevenLabs), best for Hinglish
// hi-IN  = Hindi first, with English as a second language
// en-US  = English only
export const CALL_LANGUAGES = ['multi', 'hi-IN', 'en-US'] as const;
export type CallLanguage = (typeof CALL_LANGUAGES)[number];

export const EFFORT_LEVELS = ['low', 'medium', 'high'] as const;
export type Effort = (typeof EFFORT_LEVELS)[number];

export interface Config {
  port: number;
  accountLabel: string;
  publicUrl: string;
  validateTwilioSignature: boolean;
  /** greeting = Day 1 TwiML greeting (works on trial); ai = ConversationRelay (paid only). */
  voiceMode: VoiceMode;
  twilio: {
    accountSid: string;
    authToken: string;
    phoneNumber: string;
  };
  ai: {
    model: string;
    effort: Effort;
  };
  voice: {
    language: CallLanguage;
    /** ElevenLabs voice ID (default: Twilio's default Hindi voice). */
    ttsVoice: string;
    speechModel: string;
  };
}

export const config: Config = {
  port: Number(process.env.PORT ?? 3000),
  accountLabel: process.env.ACCOUNT_LABEL ?? 'default',
  publicUrl: (process.env.PUBLIC_URL ?? '').replace(/\/$/, ''),
  validateTwilioSignature: process.env.VALIDATE_TWILIO_SIGNATURE !== 'false',
  voiceMode: oneOf('VOICE_MODE', VOICE_MODES, 'greeting'),
  twilio: {
    accountSid: required('TWILIO_ACCOUNT_SID'),
    authToken: required('TWILIO_AUTH_TOKEN'),
    phoneNumber: required('TWILIO_PHONE_NUMBER'),
  },
  ai: {
    model: process.env.HUDDLE_AI_MODEL ?? 'claude-opus-5-5',
    // Voice needs fast replies: low effort keeps thinking short.
    effort: oneOf('HUDDLE_AI_EFFORT', EFFORT_LEVELS, 'low'),
  },
  voice: {
    language: oneOf('CALL_LANGUAGE', CALL_LANGUAGES, 'multi'),
    ttsVoice: process.env.TTS_VOICE ?? 'IvLWq57RKibBrqZGpQrC',
    speechModel: process.env.SPEECH_MODEL ?? 'nova-3-general',
  },
};

/** Public WebSocket URL Twilio connects ConversationRelay to. */
export function relayUrl(): string {
  return `${config.publicUrl.replace(/^http/, 'ws')}/relay`;
}
