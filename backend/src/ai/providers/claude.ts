import Anthropic from '@anthropic-ai/sdk';
import type { AiProvider, ChatMessage, Completion, CompletionRequest, ProviderOptions, ToolCall } from './types.js';

type MessageParam = Anthropic.Beta.BetaMessageParam;

export const CLAUDE_DEFAULT_MODEL = 'claude-opus-5-5';

/**
 * Claude (Anthropic). Uses server-side fallbacks: if a safety classifier
 * declines a reply (medical talk can trip one), the API re-runs it on a
 * fallback model in the same request.
 */
export function createClaudeProvider({ apiKey, model, effort }: ProviderOptions): AiProvider {
  const client = new Anthropic({ apiKey, timeout: 20_000, maxRetries: 1 });

  return {
    name: 'claude',
    model,
    async complete(request: CompletionRequest): Promise<Completion> {
      const stream = client.beta.messages.stream(
        {
          model,
          max_tokens: request.maxTokens ?? 4096,
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          system: [{ type: 'text', text: request.system, cache_control: { type: 'ephemeral' } }],
          tools: request.tools.map((tool) => ({
            name: tool.name,
            description: tool.description,
            input_schema: tool.schema,
            strict: tool.strict ?? false,
          })),
          tool_choice: { type: request.mustUseTool ? 'any' : request.allowTools ? 'auto' : 'none' },
          messages: request.messages.map(toClaudeMessage),
          output_config: { effort },
        },
        { signal: request.signal },
      );
      stream.on('text', request.onText);

      const message = await stream.finalMessage();
      const text = message.content.map((block) => (block.type === 'text' ? block.text : '')).join('');

      // A tool call cut off by a refusal or the token limit must not be run.
      const toolCalls: ToolCall[] =
        message.stop_reason === 'tool_use'
          ? message.content
              .filter((block) => block.type === 'tool_use')
              .map(({ id, name, input }) => ({ id, name, input }))
          : [];

      return {
        message: { role: 'assistant', text, toolCalls, native: message.content },
        refused: message.stop_reason === 'refusal',
      };
    },
  };
}

function toClaudeMessage(message: ChatMessage): MessageParam {
  switch (message.role) {
    case 'user':
      return { role: 'user', content: message.text };
    case 'assistant':
      // Replay Claude's own blocks so its thinking and tool calls stay intact.
      return {
        role: 'assistant',
        content: (message.native as Anthropic.Beta.BetaContentBlockParam[] | undefined) ?? message.text,
      };
    case 'tool':
      return {
        role: 'user',
        content: message.results.map((result) => ({
          type: 'tool_result',
          tool_use_id: result.callId,
          content: result.content,
          is_error: result.isError,
        })),
      };
  }
}
