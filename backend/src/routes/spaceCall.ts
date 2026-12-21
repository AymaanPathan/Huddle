import twilio from 'twilio';
import { config, spaceRelayUrl } from '../config.js';
import type { Match } from '../spaces/hub.js';

const { VoiceResponse } = twilio.twiml;
type VoiceResponse = InstanceType<typeof VoiceResponse>;

/** The simple voice, for fixed lines outside the AI conversation. */
export const PLAIN_VOICE = { voice: 'Polly.Joanna', language: 'en-US' } as const;

interface TalkOptions {
  callers: Match[];
  greeting: string;
  /** Where Twilio goes when the conversation ends, with its query. */
  ended: string;
  /** Passed on to the conversation. */
  parameters?: Record<string, string>;
}

/** Connects a call to Huddle's AI conversation for spaces. */
export function talkToHuddle({ callers, greeting, ended, parameters = {} }: TalkOptions): VoiceResponse {
  const names = callers.flatMap(({ space }) => [...space.members.values()].map((m) => m.name));
  const attributes = {
    url: spaceRelayUrl(),
    welcomeGreeting: greeting,
    welcomeGreetingInterruptible: 'any',
    language: 'en-US',
    ttsProvider: 'ElevenLabs',
    elevenlabsTextNormalization: 'on', // reads "6:30 PM" the way people say it
    transcriptionProvider: 'Deepgram',
    speechModel: config.voice.speechModel,
    // Names are the words speech recognition gets wrong most.
    hints: [...new Set([...names, 'Huddle'])].slice(0, 80).join(','),
    interruptible: 'any',
    ignoreBackchannel: 'true', // "mhm" doesn't stop Huddle
    echoPromptFiltering: true, // on speakerphone, Huddle can hear itself
    turnDetection: true, // waits when someone pauses in the middle of a sentence
    dtmfDetection: true,
  };
  const response = new VoiceResponse();
  const relay = response.connect({ action: `${config.publicUrl}/spaces/${ended}` }).conversationRelay(attributes);
  for (const [name, value] of Object.entries({ ...parameters, greeting })) relay.parameter({ name, value });
  return response;
}
