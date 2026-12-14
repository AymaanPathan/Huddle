import type { Outcome } from '../care/engine.js';
import type { Family } from '../family/family.js';
import { systemPrompt } from './prompts.js';
import { fixHindi, speechFixer } from './speech.js';
import type { AiProvider, ChatMessage, ToolCall, ToolResult } from './providers/types.js';
import { detectEmergency, spokenLanguage } from './safetyNet.js';
import { REPORT_SITUATION_TOOL, SituationSchema, SWITCH_LANGUAGE_TOOL, SwitchLanguageSchema, tools } from './tools.js';
import type { Situation, SpokenLanguage } from './tools.js';

export interface AgentOptions {
  callSid: string;
  family: Family;
  /** False for a caller we don't know. They never hear private details. */
  isParent: boolean;
  /** What the caller heard when the call opened. */
  greeting: string;
  provider: AiProvider;
  /** Acts on the reported situation. */
  onSituation: (situation: Situation) => Outcome;
  onSwitchLanguage: (language: SpokenLanguage) => void;
}

interface ActiveTurn {
  controller: AbortController;
  /** Said to the caller but not yet in the message history. */
  unrecorded: string;
  /** Whether the caller has been given anything to hear this turn. */
  spoke: boolean;
  say: (text: string) => void;
  /** A fixed line he has just heard. Models often open with the same words again. */
  justSaid: string;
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
  private readonly names: string[];
  private readonly messages: ChatMessage[] = [];
  private turn: ActiveTurn | null = null;

  constructor(private readonly options: AgentOptions) {
    this.names = [options.family.parent.address, ...options.family.contacts.map((c) => c.name)];
    this.system = systemPrompt(options.family, options.greeting, options.isParent);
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
      justSaid: '',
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
        const speech = speechFixer(withoutRepeating(turn), this.names);
        const { message, refused } = await this.options.provider.complete({
          system: this.system,
          messages: this.messages,
          tools,
          allowTools: request < MAX_REQUESTS_PER_TURN,
          signal,
          onText: speech.push,
        });
        if (signal.aborted) return false;
        if (refused) throw new Error('the model declined to reply');
        speech.flush();

        if (message.toolCalls.length === 0) {
          if (message.text.trim()) this.messages.push({ ...message, text: fixHindi(message.text, this.names) });
          break;
        }

        turn.unrecorded = '';
        const outcomes = message.toolCalls.map((call) => this.runTool(call));
        this.messages.push(message, { role: 'tool', results: outcomes.map((o) => o.result) });

        const lines = outcomes.map((o) => o.say).filter((line) => line !== undefined);
        if (lines.length > 0) turn.say(lines.join(' '));
        if (lines.length === outcomes.length) {
          this.addSpoken(lines.join(' '));
          turn.unrecorded = '';
          break;
        }
        this.fillSilence(turn, message.toolCalls);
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
    const { say } = this.options.onSituation(emergency);
    const advice = emergency.category === 'emergency_medical' ? CALL_112[emergency.language] : '';
    this.sayFixed(turn, say ? say[emergency.language] : EMERGENCY_REPLY[emergency.language] + advice);
  }

  private runTool(call: ToolCall): { result: ToolResult; say?: string } {
    const answer = (content: string, isError = false): ToolResult => ({ callId: call.id, isError, content });

    if (call.name === SWITCH_LANGUAGE_TOOL) {
      const parsed = SwitchLanguageSchema.safeParse(call.input);
      if (!parsed.success) return { result: answer('language must be "hi" or "en".', true) };
      this.options.onSwitchLanguage(parsed.data.language);
      return { result: answer('Switched. Reply in that language now.') };
    }
    if (call.name !== REPORT_SITUATION_TOOL) return { result: answer(`Unknown tool ${call.name}`, true) };

    const parsed = SituationSchema.safeParse(call.input);
    if (!parsed.success) {
      return { result: answer(`INVALID_INPUT: ${parsed.error.message}. Call ${call.name} again with valid fields.`, true) };
    }

    const situation = { ...parsed.data, summary_hindi: fixHindi(parsed.data.summary_hindi, this.names) };
    const { note, say } = this.options.onSituation(situation);
    if (!say) return { result: answer(note) };
    const line = say[situation.language];
    return { result: answer(`${note} You have already told him: "${line}"`), say: line };
  }

  /** In an emergency the model needs another second or two to reply. Don't leave him in silence. */
  private fillSilence(turn: ActiveTurn, calls: ToolCall[]): void {
    if (turn.spoke) return;
    for (const { input } of calls) {
      const reported = SituationSchema.safeParse(input);
      if (!reported.success || !reported.data.category.startsWith('emergency')) continue;
      const reply = EMERGENCY_REPLY[reported.data.language];
      turn.say(reply);
      turn.justSaid = reply.trim();
      return;
    }
  }

  private logError(err: unknown): void {
    const { name, model } = this.options.provider;
    const reason = err instanceof Error ? err.message : String(err);
    console.error(`[${this.options.callSid.slice(-6)}] ${name} (${model}) request failed: ${reason}`);
  }
}

/** Passes speech on, but drops an opening that repeats what he has just heard. */
function withoutRepeating(turn: ActiveTurn): (token: string) => void {
  const { justSaid } = turn;
  let held = '';
  let isChecking = justSaid !== '';
  return (token) => {
    if (!isChecking) {
      turn.say(token);
      return;
    }
    held += token;
    const opening = held.trimStart();
    if (opening.length < justSaid.length && justSaid.startsWith(opening)) return;
    isChecking = false;
    turn.say(opening.startsWith(justSaid) ? opening.slice(justSaid.length).trimStart() : held);
  };
}
