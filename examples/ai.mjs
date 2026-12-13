// Offline contract checks. No API keys or outbound requests.
import assert from 'node:assert/strict';
import OpenAI from 'openai';
import Anthropic from '@anthropic-ai/sdk';
import { RunnableLambda } from '@langchain/core/runnables';
import { StateGraph, Annotation, START, END } from '@langchain/langgraph';
import { openai, anthropic, runnable, selectAI, configure } from 'yrframework';

const echo = (value) => value;
const chain = RunnableLambda.from((text) => text.toUpperCase());
const state = Annotation.Root({ input: Annotation(), reply: Annotation() });
const graph = new StateGraph(state)
  .addNode('respond', (s) => ({ reply: s.input.toUpperCase() }))
  .addEdge(START, 'respond')
  .addEdge('respond', END)
  .compile();

const factories = {
  openai: (model) =>
    openai(
      new OpenAI({
        apiKey: 'offline',
        fetch: async () =>
          Response.json({
            object: 'response',
            output: [{ type: 'message', content: [{ type: 'output_text', text: 'HI' }] }],
          }),
      }),
      model,
    ),
  anthropic: (model) =>
    anthropic(
      new Anthropic({
        apiKey: 'offline',
        fetch: async () => Response.json({ content: [{ type: 'text', text: 'HI' }] }),
      }),
      model,
    ),
  langchain: () => runnable(chain, echo, echo),
  langgraph: () =>
    runnable(
      graph,
      (input) => ({ input }),
      (s) => s.reply,
    ),
};
for (const aiProvider of Object.keys(factories)) {
  const ai = selectAI(configure({ aiProvider, aiModel: 'offline' }), factories);
  assert.equal(await ai.generate('hi'), 'HI');
  console.log(aiProvider, 'adapter passed');
}

// Exercise the installed SDK stream decoders against local SSE fixtures.
const eventStream = (events) =>
  new Response(
    events.map((e) => 'event: ' + e.type + '\ndata: ' + JSON.stringify(e) + '\n\n').join(''),
    { headers: { 'Content-Type': 'text/event-stream' } },
  );
const responses = openai(
  new OpenAI({
    apiKey: 'offline',
    fetch: async () => eventStream([{ type: 'response.output_text.delta', delta: 'hello' }]),
  }),
  'offline',
);
const messages = anthropic(
  new Anthropic({
    apiKey: 'offline',
    fetch: async () =>
      eventStream([
        { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'hello' } },
        { type: 'message_stop' },
      ]),
  }),
  'offline',
);
for (const adapter of [responses, messages]) {
  assert.deepEqual(await Array.fromAsync(adapter.stream('hi')), ['hello']);
}
console.log('OpenAI and Anthropic offline streaming passed');
