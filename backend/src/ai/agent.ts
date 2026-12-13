import type { Family } from '../family/family.js';
import { systemPrompt } from './prompts.js';
import type { AiProvider, ChatMessage, ToolCall, ToolResult } from './providers/types.js';
import { detectEmergency, spokenLanguage } from './safetyNet.js';
import { REPORT_SITUATION_TOOL, SituationSchema, SWITCH_LANGUAGE_TOOL, SwitchLanguageSchema, tools } from './tools.js';
import type { Situation, SpokenLanguage } from './tools.js';

export interface AgentOptions {
  callSid: string;
  family: Family;
  /** What the caller heard when the call opened. */
  greeting: string;
  provider: AiProvider;
  /** Acts on the reported situation. Returns what the model should know about the outcome. */
  onSituation: (situation: Situation) => string;
  onSwitchLanguage: (language: SpokenLanguage) => void;
}

interface ActiveTurn {
  controller: AbortController;
  /** Said to the caller but not yet in the message history. */
  unrecorded: string;
  /** Whether the caller has been given anything to hear this turn. */
  spoke: boolean;
  say: (text: string) => void;
}

/** Model requests per caller turn: tool call(s), then a reply. Guards against loops. */
const MAX_REQUESTS_PER_TURN = 3;

const FALLBACK_REPLY = {
  hi: 'माफ़ कीजिए, एक पल रुकिए। मैं आपके साथ हूँ।',
  en: "I'm sorry, give me a moment. I'm here with you.",
};

/** Said the instant an emergency is recognised, while the model writes the rest. */
const EMERGENCY_REPLY = {
  hi: 'घबराइए मत, मैं आपके साथ हूँ। ',
  en: "Don't worry, I'm here with you. ",
};

const CALL_112 = {
  hi: 'कृपया अभी 112 पर call कीजिए।',
  en: 'Please call 112 right now.',
};

/**
 * One phone conversation with the parent, on any AI provider.
 *
 * Streams the reply token by token (so speech starts quickly), stops the
 * moment the caller interrupts, and hands reported situations to the care
 * engine. The caller always hears something, even if the AI fails.
 */
export class CallAgent {
  private readonly system: string;
  private readonly messages: ChatMessage[] = [];
  private turn: ActiveTurn | null = null;

  constructor(private readonly options: AgentOptions) {
    this.system = systemPrompt(options.family, options.greeting);
  }

  /**
   * Responds to what the caller said. Calls onToken for each piece of speech.
   * Resolves true if the reply finished, false if it was interrupted.
   */
  async respond(callerText: string, onToken: (token: string) => void): Promise<boolean> {
    if (this.turn) this.interrupt();

    const controller = new AbortController();
    const { signal } = controller;
    const turn: ActiveTurn = {
      controller,
      unrecorded: '',
      spoke: false,
      say: (text) => {
        if (signal.aborted) return;
        turn.unrecorded += text;
        if (text.trim()) turn.spoke = true;
        onToken(text);
      },
    };
    this.turn = turn;
    this.messages.push({ role: 'user', text: callerText });

    try {
      for (let request = 1; request <= MAX_REQUESTS_PER_TURN; request++) {
        const { message, refused } = await this.options.provider.complete({
          system: this.system,
          messages: this.messages,
          tools,
          allowTools: request < MAX_REQUESTS_PER_TURN,
          signal,
          onText: turn.say,
        });
        if (signal.aborted) return false;
        if (refused) throw new Error('the model declined to reply');

        if (message.toolCalls.length === 0) {
          if (message.text.trim()) this.messages.push(message);
          break;
        }

        turn.unrecorded = '';
        this.messages.push(message, {
          role: 'tool',
          results: message.toolCalls.map((call) => this.runTool(call, turn)),
        });
      }
      if (!turn.spoke) this.sayFixed(turn, FALLBACK_REPLY[spokenLanguage(callerText)]);
    } catch (err) {
      if (signal.aborted) return false;
      this.logError(err);
      this.recoverFromFailure(turn, callerText);
    } finally {
      if (this.turn === turn) this.turn = null;
    }
    return true;
  }

  /**
   * The caller started talking over the AI. Stops the reply if it is still
   * being written, and records only what the caller actually heard.
   */
  interrupt(heardByCaller?: string): void {
    const turn = this.turn;
    if (turn) {
      turn.controller.abort();
      this.turn = null;
      const heard = (heardByCaller ?? turn.unrecorded).trim();
      if (heard) this.addSpoken(`${heard} …`);
      return;
    }

    // Usually the text is finished long before it has been spoken, so the
    // full reply is already in the history: shorten it to what was heard.
    const heard = heardByCaller?.trim();
    const last = this.messages.at(-1);
    if (heard && last?.role === 'assistant' && last.toolCalls.length === 0) {
      this.messages.pop();
      this.addSpoken(`${heard} …`);
    }
  }

  /** Records something the caller heard that the model didn't write. */
  addSpoken(text: string): void {
    this.messages.push({ role: 'assistant', text: text.trim(), toolCalls: [] });
  }

  private sayFixed(turn: ActiveTurn, text: string): void {
    turn.say(text);
    this.addSpoken(text);
  }

  /** The AI is down: never leave him in silence, and still act on a cry for help. */
  private recoverFromFailure(turn: ActiveTurn, callerText: string): void {
    const emergency = detectEmergency(callerText, this.options.family.parent.address);
    if (!emergency) {
      this.sayFixed(turn, FALLBACK_REPLY[spokenLanguage(callerText)]);
      return;
    }
    this.options.onSituation(emergency);
    const advice = emergency.category === 'emergency_medical' ? CALL_112[emergency.language] : '';
    this.sayFixed(turn, EMERGENCY_REPLY[emergency.language] + advice);
  }

  private runTool(call: ToolCall, turn: ActiveTurn): ToolResult {
    const fail = (content: string): ToolResult => ({ callId: call.id, isError: true, content });

    if (call.name === SWITCH_LANGUAGE_TOOL) {
      const parsed = SwitchLanguageSchema.safeParse(call.input);
      if (!parsed.success) return fail('language must be "hi" or "en".');
      this.options.onSwitchLanguage(parsed.data.language);
      return { callId: call.id, isError: false, content: 'Switched. Reply in that language now.' };
    }
    if (call.name !== REPORT_SITUATION_TOOL) return fail(`Unknown tool ${call.name}`);

    const parsed = SituationSchema.safeParse(call.input);
    if (!parsed.success) {
      return fail(`INVALID_INPUT: ${parsed.error.message}. Call ${call.name} again with valid fields.`);
    }

    const situation = parsed.data;
    let content = this.options.onSituation(situation);

    // The model needs another second or two to reply. Don't leave him in silence.
    if (situation.category.startsWith('emergency') && !turn.spoke) {
      const reply = EMERGENCY_REPLY[situation.language];
      turn.say(reply);
      content += ` You have already said: "${reply.trim()}" Continue from there without repeating it.`;
    }
    return { callId: call.id, isError: false, content };
  }

  private logError(err: unknown): void {
    const { name, model } = this.options.provider;
    const reason = err instanceof Error ? err.message : String(err);
    console.error(`[${this.options.callSid.slice(-6)}] ${name} (${model}) request failed: ${reason}`);
  }
}
