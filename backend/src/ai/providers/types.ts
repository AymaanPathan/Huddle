// The one interface every AI provider implements. The phone agent only knows
// about these types, so adding or switching a provider never touches it.

export type Effort = 'low' | 'medium' | 'high';

export interface ToolDefinition {
  name: string;
  description: string;
  /** JSON Schema for the tool's input. */
  schema: { type: 'object'; [key: string]: unknown };
  /** Ask the provider to enforce the schema, where it can. */
  strict?: boolean;
}

export interface ToolCall {
  id: string;
  name: string;
  /** Parsed JSON, not yet validated. Undefined if the model sent invalid JSON. */
  input: unknown;
}

export interface ToolResult {
  callId: string;
  content: string;
  isError: boolean;
}

export type ChatMessage =
  | { role: 'user'; text: string }
  | {
      role: 'assistant';
      text: string;
      toolCalls: ToolCall[];
      /** The provider's own version of this message, replayed as is when it needs that. */
      native?: unknown;
    }
  | { role: 'tool'; results: ToolResult[] };

export type AssistantMessage = Extract<ChatMessage, { role: 'assistant' }>;

export interface CompletionRequest {
  system: string;
  messages: readonly ChatMessage[];
  tools: readonly ToolDefinition[];
  /** False forces a spoken reply instead of another tool call. */
  allowTools: boolean;
  /** Forces a tool call: the reply is a decision, not speech. */
  mustUseTool?: boolean;
  /** Reply limit in tokens. The default suits short spoken replies. */
  maxTokens?: number;
  signal: AbortSignal;
  onText: (delta: string) => void;
}

export interface Completion {
  message: AssistantMessage;
  /** True if the model declined to answer. */
  refused: boolean;
}

export interface AiProvider {
  /** Shown in logs, e.g. "groq". */
  readonly name: string;
  readonly model: string;
  /** Streams one reply. Rejects on API errors or when the signal aborts. */
  complete(request: CompletionRequest): Promise<Completion>;
}

export interface ProviderOptions {
  apiKey: string;
  model: string;
  effort: Effort;
}
