import type { Config } from '../config/index.js';

export type TokenStream = (prompt: string, signal?: AbortSignal) => AsyncIterable<string>;
export interface AI {
  stream?: TokenStream;
  generate(prompt: string, signal?: AbortSignal): Promise<string>;
}
export interface StreamingAI extends AI {
  stream: TokenStream;
}

export async function* tokenEvents(tokens: AsyncIterable<string>) {
  for await (const data of tokens) yield { event: 'token', data };
}

type Active = Exclude<Config['aiProvider'], 'off'>;
export function selectAI(config: Config, factories: Partial<Record<Active, (model: string) => AI>>): AI {
  const name = config.aiProvider;
  if (name === 'off') throw new Error('AI is disabled');
  const factory = factories[name];
  if (!factory) throw new Error(`No adapter for ${name}`);
  if (['openai', 'anthropic'].includes(name) && !config.aiModel.trim())
    throw new Error('Missing AI model');
  return factory(config.aiModel);
}

interface OpenAIClient {
  responses: {
    create(
      input: { model: string; input: string; stream: true },
      options: { signal?: AbortSignal },
    ): PromiseLike<AsyncIterable<{ type: string; delta?: unknown }>>;
    create(
      input: { model: string; input: string },
      options: { signal?: AbortSignal },
    ): PromiseLike<{ output_text: string }>;
  };
}
export function openai(client: OpenAIClient, model: string): StreamingAI {
  return {
    async *stream(input, signal) {
      const events = await client.responses.create({ model, input, stream: true }, { signal });
      for await (const e of events) {
        signal?.throwIfAborted();
        if (e.type === 'response.output_text.delta' && typeof e.delta === 'string') yield e.delta;
        if (e.type === 'error' || e.type === 'response.failed') throw new Error('OpenAI stream failed');
      }
    },
    async generate(input, signal) {
      return (await client.responses.create({ model, input }, { signal })).output_text;
    },
  };
}

interface ClaudeClient {
  messages: {
    create(
      input: {
        model: string;
        max_tokens: number;
        messages: { role: 'user'; content: string }[];
        stream: true;
      },
      options: { signal?: AbortSignal },
    ): PromiseLike<AsyncIterable<{ type: string; delta?: unknown }>>;
    create(
      input: { model: string; max_tokens: number; messages: { role: 'user'; content: string }[] },
      options: { signal?: AbortSignal },
    ): PromiseLike<{ content: { type: string; text?: string }[] }>;
  };
}
export function anthropic(client: ClaudeClient, model: string, maxTokens = 1024): StreamingAI {
  return {
    async *stream(content, signal) {
      const events = await client.messages.create(
        { model, max_tokens: maxTokens, messages: [{ role: 'user', content }], stream: true },
        { signal },
      );
      for await (const e of events) {
        signal?.throwIfAborted();
        const delta = e.delta;
        if (
          e.type === 'content_block_delta' &&
          delta &&
          typeof delta === 'object' &&
          'text' in delta &&
          typeof delta.text === 'string'
        )
          yield delta.text;
        if (e.type === 'error') throw new Error('Anthropic stream failed');
      }
    },
    async generate(content, signal) {
      const result = await client.messages.create(
        {
          model,
          max_tokens: maxTokens,
          messages: [{ role: 'user', content }],
        },
        { signal },
      );
      return result.content
        .filter((block) => block.type === 'text')
        .map((block) => block.text)
        .join('');
    },
  };
}

/** Adapt LangChain Runnable or a compiled LangGraph with application-specific state. */
export function runnable<I, O>(
  client: { invoke(input: I, options: { signal?: AbortSignal }): Promise<O> },
  input: (prompt: string) => I,
  output: (result: O) => string,
): AI {
  return {
    async generate(prompt, signal) {
      return output(await client.invoke(input(prompt), { signal }));
    },
  };
}
