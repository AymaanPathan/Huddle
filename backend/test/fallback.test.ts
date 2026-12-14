import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withFallback } from '../src/ai/providers/fallback.js';
import type { AiProvider, Completion, CompletionRequest } from '../src/ai/providers/types.js';

console.warn = () => undefined;

type Answer = (request: CompletionRequest) => Promise<Completion>;
const works: Answer = (request) => {
  request.onText('ok');
  return Promise.resolve({ refused: false, message: { role: 'assistant', text: 'ok', toolCalls: [] } });
};
const down: Answer = () => Promise.reject(new Error('DEGRADED'));
const silent: Answer = (request) =>
  new Promise((_, reject) => {
    request.signal.addEventListener('abort', () => {
      reject(new Error('aborted'));
    });
  });

function ai(name: string, answer: Answer): AiProvider & { asked: number } {
  const provider = {
    name,
    model: name,
    asked: 0,
    complete: (request: CompletionRequest) => {
      provider.asked++;
      return answer(request);
    },
  };
  return provider;
}

function request(signal = new AbortController().signal) {
  const heard: string[] = [];
  return { heard, signal, system: '', messages: [], tools: [], allowTools: true, onText: (t: string) => heard.push(t) };
}

test('when the first AI is down the next one answers, and the first is then left alone for a while', async () => {
  const first = ai('nvidia', down);
  const second = ai('groq', works);
  const both = withFallback([first, second], 1000);
  const r = request();
  await both.complete(r);
  await both.complete(request());
  assert.deepEqual(r.heard, ['ok']);
  assert.equal(both.name, 'groq');
  assert.equal(first.asked, 1);
  assert.equal(second.asked, 2);
});

test('an AI that says nothing is given up on', async () => {
  const both = withFallback([ai('slow', silent), ai('groq', works)], 20);
  assert.equal((await both.complete(request())).message.text, 'ok');
});

test('he never hears one AI stop halfway and another start over', async () => {
  const halfway: Answer = (r) => {
    r.onText('half');
    return Promise.reject(new Error('lost'));
  };
  const second = ai('groq', works);
  await assert.rejects(withFallback([ai('nvidia', halfway), second], 1000).complete(request()), /lost/);
  assert.equal(second.asked, 0);
});

test('when he interrupts, nobody else is asked', async () => {
  const stop = new AbortController();
  const second = ai('groq', works);
  const reply = withFallback([ai('nvidia', silent), second], 1000).complete(request(stop.signal));
  stop.abort();
  await assert.rejects(reply);
  assert.equal(second.asked, 0);
});
