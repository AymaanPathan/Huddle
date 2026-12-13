import type { ParentProfile } from '../demo/profile.js';
import { systemPrompt } from './prompts.js';
import type { AiProvider, ChatMessage, ToolCall, ToolResult } from './providers/types.js';
import { REPORT_SITUATION_TOOL, SituationSchema, tools } from './tools.js';
import type { Situation } from './tools.js';

export interface AgentOptions {
  callSid: string;
  profile: ParentProfile;
  provider: AiProvider;
  /** Called whenever the model reports (or updates) the situation. */
  onSituation: (situation: Situation) => void;
}

interface ActiveTurn {
  controller: AbortController;
  /** Everything sent to the caller since the last completed model request. */
  streamedText: string;
  /** Whether the caller has been given anything to hear this turn. */
  spoke: boolean;
}

/** Model requests per caller turn: tool call(s), then a reply. Guards against loops. */
const MAX_REQUESTS_PER_TURN = 3;

const FALLBACK_REPLY = 'माफ़ कीजिए, एक पल रुकिए। मैं आपके साथ हूँ।';

/**
 * One phone conversation with the parent, on any AI provider.
 *
 * Streams the reply token by token (so speech starts quickly), stops the
 * moment the caller interrupts, and turns report_situation tool calls into
 * structured events. The caller always hears something, even if the AI fails.
 */
export class CallAgent {
  private readonly system: string;
  private readonly messages: ChatMessage[] = [];
  private turn: ActiveTurn | null = null;

  constructor(private readonly options: AgentOptions) {
    this.system = systemPrompt(options.profile);
  }

  /**
   * Responds to what the caller said. Calls onToken for each piece of speech.
   * Resolves true if the reply finished, false if it was interrupted.
   */
  async respond(callerText: string, onToken: (token: string) => void): Promise<boolean> {
    if (this.turn) this.interrupt();

    const turn: ActiveTurn = { controller: new AbortController(), streamedText: '', spoke: false };
    const { signal } = turn.controller;
    this.turn = turn;
    this.messages.push({ role: 'user', text: callerText });

    try {
      for (let request = 1; request <= MAX_REQUESTS_PER_TURN; request++) {
        turn.streamedText = '';
        const { message, refused } = await this.options.provider.complete({
          system: this.system,
          messages: this.messages,
          tools,
          allowTools: request < MAX_REQUESTS_PER_TURN,
          signal,
          onText: (delta) => {
            if (signal.aborted) return;
            turn.streamedText += delta;
            if (delta.trim()) turn.spoke = true;
            onToken(delta);
          },
        });
        if (signal.aborted) return false;

        if (refused) {
          console.warn(`[${this.options.callSid}] ${this.options.provider.name} declined to reply`);
          break;
        }

        if (message.toolCalls.length === 0) {
          if (message.text.trim()) this.messages.push(message);
          break;
        }

        this.messages.push(message, { role: 'tool', results: message.toolCalls.map((call) => this.runTool(call)) });
      }
    } catch (err) {
      if (signal.aborted) return false;
      this.logError(err);
      // Cut off mid-sentence: still tell the caller we are here.
      turn.spoke = false;
    } finally {
      if (this.turn === turn) this.turn = null;
    }

    if (!turn.spoke) {
      onToken(FALLBACK_REPLY);
      this.messages.push({ role: 'assistant', text: FALLBACK_REPLY, toolCalls: [] });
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
      const heard = (heardByCaller ?? turn.streamedText).trim();
      if (heard) this.messages.push({ role: 'assistant', text: `${heard} …`, toolCalls: [] });
      return;
    }

    // Usually the text is finished long before it has been spoken, so the
    // full reply is already in the history: shorten it to what was heard.
    const heard = heardByCaller?.trim();
    const last = this.messages.at(-1);
    if (heard && last?.role === 'assistant' && last.toolCalls.length === 0) {
      this.messages[this.messages.length - 1] = { role: 'assistant', text: `${heard} …`, toolCalls: [] };
    }
  }

  private runTool(call: ToolCall): ToolResult {
    if (call.name !== REPORT_SITUATION_TOOL) {
      return { callId: call.id, isError: true, content: `Unknown tool ${call.name}` };
    }

    const parsed = SituationSchema.safeParse(call.input);
    if (!parsed.success) {
      return {
        callId: call.id,
        isError: true,
        content: `INVALID_INPUT: ${parsed.error.message}. Call ${REPORT_SITUATION_TOOL} again with valid fields.`,
      };
    }

    this.options.onSituation(parsed.data);
    return { callId: call.id, isError: false, content: toolResultText(parsed.data) };
  }

  private logError(err: unknown): void {
    const { name, model } = this.options.provider;
    const reason = err instanceof Error ? err.message : String(err);
    console.error(`[${this.options.callSid}] ${name} (${model}) request failed: ${reason}`);
  }
}

function toolResultText(situation: Situation): string {
  switch (situation.category) {
    case 'emergency_fall':
    case 'emergency_medical':
      return 'Recorded. The family emergency alert has started. Keep him calm, stay with him, and do not name who is coming until the system tells you.';
    case 'wants_to_talk':
      return `Recorded. The system will try to reach ${situation.person_requested ?? 'the family member'}. Tell him you are trying them now.`;
    case 'unwell_non_urgent':
      return 'Recorded. The family will see a note. Keep talking with him kindly.';
    case 'casual_chat':
      return 'Recorded.';
  }
}
