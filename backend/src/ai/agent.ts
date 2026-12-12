import Anthropic from '@anthropic-ai/sdk';
import type { BetaMessageStream } from '@anthropic-ai/sdk/lib/BetaMessageStream';
import type { ParentProfile } from '../demo/profile.js';
import { systemPrompt } from './prompts.js';
import { REPORT_SITUATION_TOOL, SituationSchema, tools } from './tools.js';
import type { Situation } from './tools.js';

type MessageParam = Anthropic.Beta.BetaMessageParam;
type ToolUseBlock = Anthropic.Beta.BetaToolUseBlock;
type ToolResultBlockParam = Anthropic.Beta.BetaToolResultBlockParam;
type MessageStream = BetaMessageStream;

export interface AgentOptions {
  callSid: string;
  profile: ParentProfile;
  model: string;
  effort: 'low' | 'medium' | 'high';
  /** Called whenever the model reports (or updates) the situation. */
  onSituation: (situation: Situation) => void;
  client?: Anthropic;
}

interface ActiveTurn {
  stream: MessageStream | null;
  aborted: boolean;
  /** Text streamed to the caller in the current model request. */
  streamedText: string;
}

/** Model requests per caller turn: reply, or tool call + reply. Guards against loops. */
const MAX_REQUESTS_PER_TURN = 3;

const FALLBACK_REPLY = 'माफ़ कीजिए, एक पल रुकिए। मैं आपके साथ हूँ।';

/**
 * One phone conversation with the parent.
 *
 * Streams Claude's reply token by token (so speech starts quickly), stops the
 * moment the caller interrupts, and turns report_situation tool calls into
 * structured events. The conversation history is append-only.
 *
 * Uses server-side fallbacks: if a safety classifier declines a reply (medical
 * talk can trip one), the API re-runs it on a fallback model in the same call,
 * so the caller is never left without an answer.
 */
export class CallAgent {
  private readonly client: Anthropic;
  private readonly system: Anthropic.Beta.BetaTextBlockParam[];
  private readonly messages: MessageParam[] = [];
  private turn: ActiveTurn | null = null;

  constructor(private readonly options: AgentOptions) {
    this.client = options.client ?? new Anthropic();
    this.system = [
      { type: 'text', text: systemPrompt(options.profile), cache_control: { type: 'ephemeral' } },
    ];
  }

  /**
   * Responds to what the caller said. Calls onToken for each piece of speech.
   * Resolves true if the reply finished, false if it was interrupted.
   */
  async respond(callerText: string, onToken: (token: string) => void): Promise<boolean> {
    if (this.turn) this.interrupt();

    const turn: ActiveTurn = { stream: null, aborted: false, streamedText: '' };
    this.turn = turn;
    this.messages.push({ role: 'user', content: callerText });

    try {
      for (let request = 0; request < MAX_REQUESTS_PER_TURN; request++) {
        turn.streamedText = '';
        const stream = this.client.beta.messages.stream({
          model: this.options.model,
          max_tokens: 4096,
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          system: this.system,
          tools,
          messages: this.messages,
          output_config: { effort: this.options.effort },
        });
        turn.stream = stream;

        stream.on('text', (delta) => {
          if (turn.aborted) return;
          turn.streamedText += delta;
          onToken(delta);
        });

        const message = await stream.finalMessage();
        if (turn.aborted) return false;

        if (message.stop_reason === 'refusal') {
          // The whole fallback chain declined. Never leave the caller in silence.
          console.warn(`[${this.options.callSid}] reply refused: ${message.stop_details?.category ?? 'no category'}`);
          onToken(FALLBACK_REPLY);
          this.messages.push({ role: 'assistant', content: FALLBACK_REPLY });
          return true;
        }

        this.messages.push({ role: 'assistant', content: message.content });

        const toolUses = message.content.filter((b): b is ToolUseBlock => b.type === 'tool_use');
        if (toolUses.length === 0 || message.stop_reason !== 'tool_use') return true;

        this.messages.push({ role: 'user', content: toolUses.map((t) => this.runTool(t)) });
      }
      return true;
    } catch (err) {
      if (turn.aborted) return false;
      this.logError(err);
      onToken(FALLBACK_REPLY);
      return true;
    } finally {
      if (this.turn === turn) this.turn = null;
    }
  }

  /**
   * Stops the reply in progress (the caller started talking).
   * Records what was actually heard so the model knows where it was cut off.
   */
  interrupt(heardByCaller?: string): void {
    const turn = this.turn;
    if (!turn) return;
    turn.aborted = true;
    turn.stream?.abort();
    this.turn = null;

    const heard = (heardByCaller ?? turn.streamedText).trim();
    if (heard) {
      this.messages.push({ role: 'assistant', content: `${heard} …` });
    }
  }

  private runTool(tool: ToolUseBlock): ToolResultBlockParam {
    if (tool.name !== REPORT_SITUATION_TOOL) {
      return { type: 'tool_result', tool_use_id: tool.id, is_error: true, content: `Unknown tool ${tool.name}` };
    }

    // The streaming parser is tolerant of truncated JSON, so validate before acting.
    const parsed = SituationSchema.safeParse(tool.input);
    if (!parsed.success) {
      return {
        type: 'tool_result',
        tool_use_id: tool.id,
        is_error: true,
        content: `INVALID_INPUT: ${parsed.error.message}. Call ${REPORT_SITUATION_TOOL} again with valid fields.`,
      };
    }

    this.options.onSituation(parsed.data);
    return { type: 'tool_result', tool_use_id: tool.id, content: toolResultText(parsed.data) };
  }

  private logError(err: unknown): void {
    const prefix = `[${this.options.callSid}] Claude request failed:`;
    if (err instanceof Anthropic.RateLimitError) console.error(prefix, 'rate limited');
    else if (err instanceof Anthropic.AuthenticationError) console.error(prefix, 'invalid credentials (check ANTHROPIC_API_KEY)');
    else if (err instanceof Anthropic.APIError) console.error(prefix, `API error ${String(err.status)}: ${err.message}`);
    else console.error(prefix, err);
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
