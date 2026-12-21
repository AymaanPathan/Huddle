// Fields Twilio sends (form-encoded) with voice webhooks that we use.
// Full list: https://www.twilio.com/docs/voice/twiml#request-parameters
export interface VoiceWebhookBody {
  CallSid: string;
  AccountSid: string;
  From: string;
  To: string;
  CallStatus: string;
  Direction: string;
  /** Whether the phone network confirmed the caller's number, e.g. "TN-Validation-Passed-A". Not always sent. */
  StirVerstat?: string;
}

// Sent to <Connect action="..."> when a ConversationRelay session ends.
export interface RelayEndedBody extends VoiceWebhookBody {
  SessionId: string;
  SessionStatus: string;
  SessionDuration: string;
  HandoffData?: string;
  ErrorCode?: string;
  ErrorMessage?: string;
}

// ConversationRelay WebSocket messages, Twilio -> app.
// https://www.twilio.com/docs/voice/conversationrelay/websocket-messages
export type RelayInbound =
  | {
      type: 'setup';
      sessionId: string;
      callSid: string;
      from: string;
      to: string;
      direction: string;
      customParameters?: Record<string, string>;
    }
  | { type: 'prompt'; voicePrompt: string; lang: string; last: boolean }
  | { type: 'interrupt'; utteranceUntilInterrupt: string; durationUntilInterruptMs: number }
  | { type: 'dtmf'; digit: string }
  | { type: 'info'; name: string; value: unknown }
  | { type: 'error'; description: string };

// ConversationRelay WebSocket messages, app -> Twilio.
export type RelayOutbound =
  | { type: 'text'; token: string; last: boolean; lang?: string; interruptible?: boolean; preemptible?: boolean }
  | { type: 'language'; ttsLanguage: string; transcriptionLanguage: string }
  | { type: 'end'; handoffData?: string };
