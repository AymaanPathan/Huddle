// The family page with a pretend family and a pretend phone. Nobody is ever
// called or texted, and nothing is saved. Only this computer can open it.
//
// Usage: npm run demo, then open http://localhost:3100
// Press "Play an emergency" on the page to watch one happen.

import type { Contact, Family } from '../src/family/family.js';
import { loadFamily } from '../src/family/family.js';
import type { Phone } from '../src/care/engine.js';

process.env.PUBLIC_URL = 'http://localhost:3100';
process.env.TWILIO_ACCOUNT_SID = 'ACdemo';
process.env.TWILIO_AUTH_TOKEN = 'demo';
process.env.TWILIO_PHONE_NUMBER = '+15005550006';
const { createApp } = await import('../src/app.js');
const { createProvider } = await import('../src/ai/providers/index.js');
const { openDatabase } = await import('../src/db.js');
const { defaultPlan } = await import('../src/care/plan.js');

const PORT = Number(process.env.DEMO_PORT ?? 3100);
const example = loadFamily('family.example.json');
const family: Family = {
  parent: { ...example.parent, phone: '+15555550100' },
  contacts: example.contacts.map((c, i) => ({ ...c, phone: `+1555555010${String(i + 1)}` })),
};
const wait = (seconds: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, seconds * 1000));

class PretendPhone implements Phone {
  readonly calls = new Map<string, string>();
  incidentId = '';
  ringContact(incidentId: string, contact: Contact): Promise<string> {
    this.incidentId = incidentId;
    this.calls.set(contact.id, `CA-${contact.id}`);
    return Promise.resolve(`CA-${contact.id}`);
  }
  callParent = (): Promise<string> => Promise.resolve('CA-parent');
  callParentIntoConference = (): Promise<void> => Promise.resolve();
  sayAndHangUp = (): Promise<void> => Promise.resolve();
  hangUp = (): Promise<void> => Promise.resolve();
  sms = (): Promise<void> => Promise.resolve();
}

const phone = new PretendPhone();
const db = openDatabase(':memory:');
const { server, engine, plans, timeline } = createApp({
  family,
  db,
  phone,
  provider: createProvider(),
  planner: createProvider(undefined, 'high'),
  accessKey: null,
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
  if (playing) return;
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
    urgency: 'critical',
    summary: 'Ramesh-ji fell in the bathroom. He is awake and talking but cannot get up.',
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

  const helper = phone.calls.has('priya') ? 'priya' : ([...phone.calls.keys()][0] ?? 'rahul');
  const { incidentId } = phone;
  engine.claim(incidentId, helper);
  await wait(5);
  engine.join(incidentId);
  await wait(14);
  engine.contactCallEnded(incidentId, helper, `CA-${helper}`, 'completed');
  phone.calls.clear();
  playing = false;
}

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Huddle demo on http://localhost:${String(PORT)}`);
  console.log('Pretend family, pretend phone: nobody is called and nothing is saved.');
});
