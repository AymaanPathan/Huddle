// The family page with a pretend family and a pretend phone. Nobody is ever
// called or texted, and nothing is saved. Only this computer can open it.
//
// Usage: npm run demo here, then `npm run dev` in the frontend folder, and
// open http://localhost:5173
// - "Call Huddle" on the page lets you talk as the parent, and press 1 for the
//   helpers. The AI is the real one (its key comes from .env.paid).
// - "Play an emergency" acts one out by itself.

import type { Family } from '../src/family/family.js';
import { loadFamily } from '../src/family/family.js';
import { FamilyStore } from '../src/family/familyStore.js';

const PORT = Number(process.env.DEMO_PORT ?? 3000);
process.env.PUBLIC_URL = `http://localhost:${String(PORT)}`;
process.env.TWILIO_ACCOUNT_SID = 'ACdemo';
process.env.TWILIO_AUTH_TOKEN = 'demo';
process.env.TWILIO_PHONE_NUMBER = '+15005550006';
const { createApp } = await import('../src/app.js');
const { Practice } = await import('../src/practice.js');
const { createProvider } = await import('../src/ai/providers/index.js');
const { openDatabase } = await import('../src/db.js');
const { defaultPlan } = await import('../src/care/plan.js');

const example = loadFamily('family.example.json');
const family: Family = {
  parent: { ...example.parent, phone: '+15555550100' },
  contacts: example.contacts.map((c, i) => ({ ...c, phone: `+1555555010${String(i + 1)}` })),
};
const wait = (seconds: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, seconds * 1000));

const provider = createProvider();
const phone = new Practice(family, provider);
const db = openDatabase(':memory:');
const { server, engine, plans, timeline } = createApp({
  familyStore: new FamilyStore(family, null),
  db,
  phone,
  provider,
  planner: createProvider(undefined, 'medium'),
  accessKey: null,
  practice: phone,
  playDemo: () => {
    void playEmergency();
  },
});

// ── A plan and a quiet day so far ────────────────────────────

const plan = defaultPlan(family);
const emergency = plan.rules[0];
if (!emergency) throw new Error('The default plan has no emergency rule');
emergency.do.ring = [
  { contacts: ['priya', 'mehta'], seconds: 30 },
  { contacts: ['rahul'], seconds: 30 },
];
plan.rules.push({
  when: { trigger: 'check_in', times: ['09:00', '20:00'], forDays: null },
  check: { days: 'any', person: null, tries: 2, minutesBetweenTries: 10 },
  do: { ring: [], text: [], textUpdateAfterCall: ['rahul'], ifNoAnswer: 'start_emergency', say: null },
});
plan.quietHours = [{ contact: 'rahul', from: '23:00', to: '07:00', emergencies: 'text_only' }];
plans.save(plan, 'Rahul', 'Demo plan');

const minutesAgo = (minutes: number): string => new Date(Date.now() - minutes * 60_000).toISOString();
const addEvent = (minutes: number, type: string, text: string, data = {}): void => {
  db.prepare('INSERT INTO timeline (at, type, text, data) VALUES (?, ?, ?, ?)').run(minutesAgo(minutes), type, text, JSON.stringify(data));
};
const addLine = (minutes: number, speaker: string, text: string): void => {
  db.prepare('INSERT INTO conversation (call_sid, at, speaker, text) VALUES (?, ?, ?, ?)').run('CA-earlier', minutesAgo(minutes), speaker, text);
};
const summary = 'Ramesh-ji is well. He has eaten and is going for a walk.';
addEvent(142, 'call', 'Missed call from Ramesh-ji');
addEvent(142, 'call', 'Calling Ramesh-ji back (try 1 of 2)');
addLine(141, 'huddle', 'नमस्ते Ramesh-ji, मैं Huddle हूँ। बताइए, आप कैसे हैं? सब ठीक है?');
addLine(141, 'parent', 'हाँ, सब ठीक है। खाना खा लिया, अब थोड़ा टहलने जा रहा हूँ।');
addEvent(140, 'situation', `casual_chat (low): ${summary}`, { category: 'casual_chat', summary, state: 'well' });
addLine(140, 'huddle', 'बहुत अच्छा! आराम से जाइए, और पानी साथ ले लीजिए।');
addEvent(139, 'call', 'The call with Ramesh-ji ended');

// ── Acting out an emergency ──────────────────────────────────

let playing = false;
async function playEmergency(): Promise<void> {
  if (playing || phone.state().onCall || engine.live()) return;
  playing = true;
  const callSid = `CA-demo-${String(Date.now())}`;
  const say = (text: string): void => {
    timeline.said(callSid, 'huddle', text);
  };
  timeline.record('call', 'Missed call from Ramesh-ji');
  await wait(2);
  timeline.record('call', 'Calling Ramesh-ji back (try 1 of 2)');
  await wait(2.5);
  engine.parentConnected(callSid, {
    say: (text) => {
      say(text.hi);
    },
    moveToConference: () => {
      engine.parentDisconnected(callSid);
    },
  });
  timeline.record('call', 'Ramesh-ji answered and is talking to the AI');
  say('नमस्ते Ramesh-ji, मैं Huddle हूँ। बताइए, आप कैसे हैं? सब ठीक है?');
  await wait(3);
  timeline.said(callSid, 'parent', 'मैं bathroom में गिर गया हूँ, उठ नहीं पा रहा।');
  await wait(1);
  engine.report(callSid, {
    category: 'emergency_fall',
    urgency: 'urgent',
    summary: 'Ramesh-ji fell in the bathroom. He is awake and talking but cannot get up.',
    summary_hindi: 'Ramesh-ji bathroom में गिर गए हैं। वे होश में हैं, पर उठ नहीं पा रहे।',
    item: null,
    due: null,
    parent_state: 'awake, in the bathroom',
    person_requested: null,
    language: 'hi',
  });
  say('घबराइए मत, मैं आपके साथ हूँ। Priya और Mehta-ji को फ़ोन कर रही हूँ।');
  await wait(5);
  timeline.said(callSid, 'parent', 'घुटने में दर्द है।');
  await wait(1.5);
  say('उठने की कोशिश मत कीजिए। क्या कहीं से खून आ रहा है?');
  await wait(4);
  timeline.said(callSid, 'parent', 'नहीं, खून नहीं है।');
  await wait(2);

  const ringing = phone.state().calls.map((c) => c.contactId);
  const helper = ringing.includes('priya') ? 'priya' : (ringing[0] ?? 'rahul');
  phone.press1(helper);
  await wait(18);
  phone.hangUpHelper(helper);
  playing = false;
}

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Huddle demo backend on port ${String(PORT)}. Pretend family, pretend phone: nobody is called and nothing is saved.`);
  console.log('Family page: start it in the frontend folder with `npm run dev`, then open http://localhost:5173');
});
