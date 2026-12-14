import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CallAgent } from '../src/ai/agent.js';
import type { AiProvider, Completion, CompletionRequest, ToolCall } from '../src/ai/providers/types.js';
import { toParent } from '../src/care/phrases.js';
import type { Outcome } from '../src/care/engine.js';
import { detectEmergency } from '../src/ai/safetyNet.js';
import { SituationSchema } from '../src/ai/tools.js';
import type { Situation } from '../src/ai/tools.js';
import { family, situation } from './helpers.js';

type Step = (request: CompletionRequest) => Promise<Completion>;

const reply = (text: string): Step => (request) => {
  request.onText(text);
  return Promise.resolve({ refused: false, message: { role: 'assistant', text, toolCalls: [] } });
};
const toolCall = (name: string, input: unknown): Step => () => {
  const call: ToolCall = { id: 'c1', name, input };
  return Promise.resolve({ refused: false, message: { role: 'assistant', text: '', toolCalls: [call] } });
};
const fail: Step = () => Promise.reject(new Error('rate limited'));

function start(steps: Step[], outcome: Outcome = { note: 'Now ringing Priya.' }) {
  const reported: Situation[] = [];
  const languages: string[] = [];
  const requests: CompletionRequest[] = [];
  const provider: AiProvider = {
    name: 'fake',
    model: 'fake',
    complete: (request) => {
      requests.push({ ...request, messages: structuredClone(request.messages) });
      return (steps.shift() ?? fail)(request);
    },
  };
  const agent = new CallAgent({
    callSid: 'CAtest',
    family,
    isParent: true,
    greeting: 'Hello',
    provider,
    onSituation: (s) => {
      reported.push(s);
      return outcome;
    },
    onSwitchLanguage: (l) => languages.push(l),
  });
  const ask = async (text: string): Promise<string> => {
    let heard = '';
    await agent.respond(text, (token) => (heard += token));
    return heard;
  };
  return { agent, ask, reported, languages, requests };
}

test('in an emergency he hears something before the model writes its reply', async () => {
  const t = start([toolCall('report_situation', situation()), reply('Priya को phone कर रही हूँ।')]);
  assert.equal(await t.ask('गिर गया'), 'घबराइए मत, मैं आपके साथ हूँ। Priya को phone कर रही हूँ।');
  assert.equal(t.reported.length, 1);
  assert.match(JSON.stringify(t.requests[1]?.messages), /Now ringing Priya/);
});

test('the model repeating the first words is not spoken twice', async () => {
  const again: Step = (request) => {
    for (const token of ['घबराइए मत, ', 'मैं आपके साथ हूँ।', ' Priya को phone लग रहा है।']) request.onText(token);
    return Promise.resolve({ refused: false, message: { role: 'assistant', text: 'x', toolCalls: [] } });
  };
  const t = start([toolCall('report_situation', situation()), again]);
  assert.equal(await t.ask('गिर गया'), 'घबराइए मत, मैं आपके साथ हूँ। Priya को phone लग रहा है।');
});

test('if the AI is down, a cry for help still raises the alarm', async () => {
  const t = start([]);
  assert.match(await t.ask('मैं bathroom में गिर गया हूँ'), /घबराइए मत/);
  assert.equal(t.reported[0]?.category, 'emergency_fall');
  assert.match(await t.ask('I have chest pain'), /112/);
  assert.match(await t.ask('Good morning'), /I'm here with you/);
  assert.equal(t.reported.length, 2);
});

test('what Huddle does is said word for word, without asking the model again', async () => {
  const say = toParent.emergency(true, ['Mehta-ji', 'Priya']);
  const t = start([toolCall('report_situation', situation({ category: 'emergency_medical' })), reply('my son is coming')], { note: 'Ringing.', say });
  const heard = await t.ask('सीने में दर्द है');
  assert.match(heard, /Mehta-ji और Priya को फ़ोन कर रही हूँ।.*112/);
  assert.equal(t.requests.length, 1);
  await t.ask('हाँ');
  assert.equal(t.requests[1]?.messages.at(-2)?.role, 'assistant', 'the model knows what he heard');
});

test('a bad tool call is sent back to the model, and languages can be switched', async () => {
  const t = start([toolCall('report_situation', { category: 'x' }), toolCall('switch_language', { language: 'en' }), reply('Sure.')]);
  assert.equal(await t.ask('speak English'), 'Sure.');
  assert.deepEqual(t.languages, ['en']);
  assert.match(JSON.stringify(t.requests[1]?.messages), /INVALID_INPUT/);
});

test('after a late interruption only what he heard is remembered', async () => {
  const t = start([reply('One two three four.'), reply('Ok.')]);
  await t.ask('hello');
  t.agent.interrupt('One two');
  await t.ask('wait');
  assert.deepEqual(t.requests[1]?.messages[1], { role: 'assistant', text: 'One two …', toolCalls: [] });
});

test('garbled report text is never read out to the family', () => {
  const parsed = SituationSchema.parse(situation({ summary: 'conscious aware and ... ???', parent_state: '' }));
  assert.equal(parsed.summary, 'He has fallen or needs help.');
  assert.equal(parsed.parent_state, 'unknown');
});

test('safety net keywords', () => {
  assert.equal(detectEmergency('seene mein dard hai', 'Ramesh-ji')?.category, 'emergency_medical');
  assert.equal(detectEmergency('main gir gaya', 'Ramesh-ji')?.category, 'emergency_fall');
  assert.equal(detectEmergency('aaj mausam accha hai', 'Ramesh-ji'), null);
});
