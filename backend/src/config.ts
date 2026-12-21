// All settings come from environment variables (backend/.env.paid in development).

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing environment variable ${name}. See .env.example.`);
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

// The language a call starts in. The AI can switch between Hindi and English.
// hi-IN = Hindi, including English words mixed in
// en-US = English
// multi = guesses per sentence; on a real call it took Hindi for Spanish
export const CALL_LANGUAGES = ['hi-IN', 'en-US', 'multi'] as const;
export type CallLanguage = (typeof CALL_LANGUAGES)[number];

export interface Config {
  port: number;
  accountLabel: string;
  publicUrl: string;
  validateTwilioSignature: boolean;
  /** Safety limit so a bug can't drain the Twilio credit. */
  maxCallsPerHour: number;
  maxTextsPerHour: number;
  /** No call lasts longer than this. */
  maxCallMinutes: number;
  /** Off saves credit while testing calls. The timeline still shows what would have been sent. */
  sendSms: boolean;
  twilio: {
    accountSid: string;
    authToken: string;
    phoneNumber: string;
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
  publicUrl: required('PUBLIC_URL').replace(/\/$/, ''),
  validateTwilioSignature: process.env.VALIDATE_TWILIO_SIGNATURE !== 'false',
  maxCallsPerHour: Number(process.env.MAX_CALLS_PER_HOUR ?? 30),
  maxTextsPerHour: Number(process.env.MAX_TEXTS_PER_HOUR ?? 30),
  maxCallMinutes: Number(process.env.MAX_CALL_MINUTES ?? 30),
  sendSms: process.env.SEND_SMS !== 'false',
  twilio: {
    accountSid: required('TWILIO_ACCOUNT_SID'),
    authToken: required('TWILIO_AUTH_TOKEN'),
    phoneNumber: required('TWILIO_PHONE_NUMBER'),
  },
  voice: {
    language: oneOf('CALL_LANGUAGE', CALL_LANGUAGES, 'hi-IN'),
    ttsVoice: process.env.TTS_VOICE ?? 'IvLWq57RKibBrqZGpQrC',
    speechModel: process.env.SPEECH_MODEL ?? 'nova-3-general',
  },
};

/** Public WebSocket URL Twilio connects ConversationRelay to. */
export function relayUrl(): string {
  return `${config.publicUrl.replace(/^http/, 'ws')}/relay`;
}

/** The same, for calls with people in spaces. */
export function spaceRelayUrl(): string {
  return `${relayUrl()}/space`;
}
