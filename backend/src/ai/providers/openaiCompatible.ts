import OpenAI from 'openai';
import type { AiProvider, ChatMessage, Completion, CompletionRequest, ToolCall } from './types.js';

type MessageParam = OpenAI.Chat.Completions.ChatCompletionMessageParam;

export interface OpenAiCompatibleOptions {
  name: string;
  baseURL: string;
  apiKey: string;
  model: string;
  /** What this provider calls the reply limit. */
  maxTokensField: 'max_tokens' | 'max_completion_tokens';
  /** Extra request fields only this provider understands (e.g. reasoning settings). */
  extraBody: Record<string, unknown>;
}

/** Shared code for every provider that speaks the OpenAI chat format (Groq, NVIDIA, ...). */
export function createOpenAiCompatibleProvider(options: OpenAiCompatibleOptions): AiProvider {
  const { name, baseURL, apiKey, model, maxTokensField, extraBody } = options;
  const client = new OpenAI({ apiKey, baseURL, timeout: 20_000, maxRetries: 1 });

  return {
    name,
    model,
    async complete(request: CompletionRequest): Promise<Completion> {
      const stream = await client.chat.completions.create(
        {
          model,
          stream: true,
          messages: [{ role: 'system', content: request.system }, ...request.messages.flatMap(toOpenAiMessages)],
          tools: request.tools.map((tool) => ({
            type: 'function',
            function: { name: tool.name, description: tool.description, parameters: tool.schema },
          })),
          tool_choice: request.mustUseTool ? 'required' : request.allowTools ? 'auto' : 'none',
          [maxTokensField]: request.maxTokens ?? 1024,
          // The same words should always lead to the same action.
          ...(request.mustUseTool ? { temperature: 0 } : {}),
          ...extraBody,
        },
        { signal: request.signal },
      );

      let text = '';
      let finishReason: string | null = null;
      // Tool calls arrive in pieces, matched up by index.
      const pending = new Map<number, { id: string; name: string; json: string }>();

      for await (const chunk of stream) {
        const choice = chunk.choices[0];
        if (!choice) continue;
        finishReason = choice.finish_reason ?? finishReason;

        if (choice.delta.content) {
          text += choice.delta.content;
          request.onText(choice.delta.content);
        }
        for (const part of choice.delta.tool_calls ?? []) {
          const call = pending.get(part.index) ?? { id: '', name: '', json: '' };
          if (part.id) call.id = part.id;
          if (part.function?.name) call.name = part.function.name;
          call.json += part.function?.arguments ?? '';
          pending.set(part.index, call);
        }
      }

      // The SDK ends the loop quietly on abort, so surface it ourselves.
      request.signal.throwIfAborted();

      // A tool call cut off by the token limit must not be run.
      const toolCalls: ToolCall[] =
        finishReason === 'length'
          ? []
          : [...pending.values()].map(({ id, name: tool, json }) => ({ id, name: tool, input: parseJson(json) }));

      return {
        message: { role: 'assistant', text, toolCalls },
        refused: finishReason === 'content_filter',
      };
    },
  };
}

function parseJson(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    return undefined;
  }
}

function toOpenAiMessages(message: ChatMessage): MessageParam[] {
  switch (message.role) {
    case 'user':
      return [{ role: 'user', content: message.text }];
    case 'assistant':
      if (message.toolCalls.length === 0) return [{ role: 'assistant', content: message.text }];
      return [
        {
          role: 'assistant',
          content: message.text,
          tool_calls: message.toolCalls.map((call) => ({
            id: call.id,
            type: 'function',
            function: { name: call.name, arguments: JSON.stringify(call.input ?? {}) },
          })),
        },
      ];
    case 'tool':
      return message.results.map((result) => ({ role: 'tool', tool_call_id: result.callId, content: result.content }));
  }
}
