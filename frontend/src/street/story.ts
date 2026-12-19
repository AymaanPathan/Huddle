import { PLACES } from './town.ts';

// The simulated story: who is called, what they say, who walks where. Nothing
// here touches a phone or the backend. The 3D street and the page both read
// from this, so real calls can drive the same street later.

export const PEOPLE = {
  huddle: { name: 'Huddle', role: 'Coordinator', body: 'f', home: PLACES.huddle, facing: 0 },
  dad: { name: 'Dad', role: 'Henry, 74', body: 'm', home: PLACES.dadChair, facing: 0 },
  mia: { name: 'Mia', role: 'Your sister', body: 'f', home: PLACES.miaDoor, facing: 0 },
  marcus: { name: 'Marcus', role: 'Family friend', body: 'm', home: PLACES.marcusDoor, facing: 0 },
  kenji: { name: 'Kenji', role: 'Dad’s neighbour', body: 'm', home: PLACES.kenjiDoor, facing: 0 },
  pharmacist: { name: 'Sofia', role: 'Pharmacist', body: 'f', home: PLACES.pharmacist, facing: 0 },
} as const satisfies Record<string, { name: string; role: string; body: 'm' | 'f'; home: [number, number]; facing: number }>;

export type PersonId = keyof typeof PEOPLE;
export const PERSON_IDS = Object.keys(PEOPLE) as PersonId[];

export type Move = 'idle' | 'look' | 'shift' | 'walk' | 'phone' | 'listen' | 'talk' | 'nod' | 'sit' | 'give' | 'wave' | 'bag';
type Point = readonly [number, number];

/** Read by the 3D scene on every frame, so it is changed in place. */
export interface Person {
  at: [number, number];
  /** Radians, 0 looks towards the park. */
  facing: number;
  move: Move;
  path: Point[] | null;
  /** Changes with every new walk. */
  walk: number;
  talking: boolean;
  holding: 'phone' | 'bag' | null;
}

export type Glow = 'ringing' | 'call' | 'yes' | 'no' | null;

export interface Line {
  who: PersonId | 'you';
  text: string;
}

export interface Call {
  who: PersonId;
  state: 'ringing' | 'talking' | 'missed' | 'done';
  lines: Line[];
  result: string | null;
}

export interface Task {
  who: PersonId;
  what: string;
  state: 'planned' | 'confirmed' | 'doing' | 'done';
}

export type Stage = 'ask' | 'understanding' | 'calling' | 'approve' | 'doing' | 'done' | 'stopped';

export type Shot =
  | { kind: 'street' }
  | { kind: 'person'; who: PersonId; close?: boolean }
  | { kind: 'follow'; who: PersonId }
  | { kind: 'pair'; a: PersonId; b: PersonId };

/** Everything the page shows. Replaced, never changed in place. */
export interface View {
  stage: Stage;
  clock: number;
  request: string | null;
  needs: string[];
  calls: Call[];
  tasks: Task[];
  deadline: string | null;
  glow: Partial<Record<PersonId, Glow>>;
  badge: Partial<Record<PersonId, string>>;
  saying: Line | null;
  link: { from: PersonId; to: PersonId; points: Point[] } | null;
  shot: Shot;
  note: string | null;
}

interface CallScript {
  who: PersonId;
  /** Nobody picks up. */
  missed?: boolean;
  lines: Line[];
  result: string;
  can: boolean;
}

interface Scenario {
  id: string;
  example: string;
  matches: RegExp;
  heard: string;
  needs: string[];
  deadline: string;
  calls: CallScript[];
  tasks: { who: PersonId; what: string; badge: string }[];
  meeting: { a: PersonId; b: PersonId };
  confirm: Partial<Record<PersonId, Line[]>>;
  act: (s: Story) => Promise<void>;
  check: Line[];
  summary: string;
}

const line = (who: Line['who'], text: string): Line => ({ who, text });

export const SCENARIOS: Scenario[] = [
  {
    id: 'medicine',
    example: 'Dad needs his medicine before 6 PM. Find someone who can handle it.',
    matches: /medic|tablet|pill|pharmac|chemist|prescri|blood pressure/i,
    heard: 'Dad’s medicine, at his door before six. I’ll find out who can help.',
    needs: ['Collect the prescription from the pharmacy', 'Bring it to Dad at home'],
    deadline: 'before 6:00 PM',
    calls: [
      { who: 'kenji', missed: true, can: false, lines: [], result: 'No answer' },
      {
        who: 'mia',
        can: true,
        result: 'Can collect, can’t deliver',
        lines: [
          line('huddle', 'Hi Mia, it’s Huddle. Your dad needs his medicine before six. Could you help?'),
          line('mia', 'I can pick it up, the pharmacy is close. But I have a class at five, I can’t get to Dad’s.'),
          line('huddle', 'That’s fine. If you collect it, I’ll find someone to take it from you.'),
          line('mia', 'Perfect, then yes.'),
        ],
      },
      {
        who: 'marcus',
        can: true,
        result: 'Can deliver, can’t collect',
        lines: [
          line('huddle', 'Hi Marcus, Huddle here. Henry’s medicine has to reach him before six. Are you free?'),
          line('marcus', 'I can drop it at his house. But they won’t give it to me without the prescription.'),
          line('huddle', 'No problem, Mia is collecting it. Could you meet her outside the pharmacy?'),
          line('marcus', 'Sure, I can do that.'),
        ],
      },
    ],
    tasks: [
      { who: 'mia', what: 'Collects the medicine', badge: 'Collects' },
      { who: 'marcus', what: 'Takes it to Dad', badge: 'Delivers' },
    ],
    meeting: { a: 'mia', b: 'marcus' },
    confirm: {
      mia: [line('huddle', 'It’s settled, Mia. You collect, Marcus meets you outside.'), line('mia', 'Great, I’m leaving now.')],
      marcus: [line('huddle', 'Marcus, Mia will hand it to you next to the pharmacy.'), line('marcus', 'On my way.')],
    },
    act: async (s) => {
      const collect = s.walk('mia', [[-18, -4.9], [-9, -4.75], [0.4, -4.9], PLACES.shopFront], 3.14);
      s.shot({ kind: 'follow', who: 'mia' });
      await s.wait(4);
      const ride = s.walk('marcus', [[-29, -4.9], [-18, -4.75], [-4, -4.5], [5, -4.4], [9.25, -4.9]], 1.57);
      await collect;
      s.shot({ kind: 'pair', a: 'mia', b: 'pharmacist' });
      s.move('pharmacist', 'give');
      await s.speak('mia', 'Hi, I’m picking up for Henry Walker. Here’s the prescription.', 'talk');
      await s.speak('pharmacist', 'Here you go. One tablet a day, after breakfast.', 'talk');
      s.hold('mia', 'bag');
      s.task('mia', 'done');
      await s.walk('mia', [[4, -5.4], [8, -5], PLACES.meet], 1.57);
      s.shot({ kind: 'pair', a: 'mia', b: 'marcus' });
      s.face('mia', -1.57);
      s.move('mia', 'bag');
      await ride;
      s.task('marcus', 'doing');
      s.move('mia', 'give');
      await s.speak('mia', 'Here you go, Marcus. One a day, after breakfast.', 'give');
      s.hold('mia', null);
      s.hold('marcus', 'bag');
      s.unlink();
      await s.speak('marcus', 'Got it. I’ll take it to him right away.', 'nod');
      const away = s.walk('mia', [[10, -4.05], [8, -3.95], [0, -4.2], [-10, -4.7], PLACES.miaDoor], 0);
      await s.wait(0.8);
      await deliver(s, 'marcus', [[11, -5.5], [17.6, -5], PLACES.dadStep, PLACES.dadVisitor]);
      await s.speak('marcus', 'Hi Henry! Your medicine. Mia picked it up.', 'give');
      s.hold('marcus', null);
      s.hold('dad', 'bag');
      await s.speak('dad', 'That was quick! Thank you, Marcus.', 'nod');
      s.task('marcus', 'done');
      void away;
    },
    check: [line('huddle', 'Hi Henry, did your medicine arrive?'), line('dad', 'Marcus just gave it to me. After breakfast, I know, I know!')],
    summary: 'Mia collected it, Marcus delivered it. Dad has his medicine, well before six.',
  },
  {
    id: 'dinner',
    example: 'Dad is alone tonight. Can someone bring him dinner and keep him company?',
    matches: /dinner|food|lunch|\beat|alone|lonely|company|sit with|meal|cook/i,
    heard: 'A home-cooked dinner, and some company for Dad. Let me ask around.',
    needs: ['Cook or bring dinner', 'Sit with Dad while he eats'],
    deadline: 'this evening',
    calls: [
      {
        who: 'marcus',
        can: false,
        result: 'Driving until nine',
        lines: [
          line('huddle', 'Hi Marcus, it’s Huddle. Could you take dinner to Henry this evening?'),
          line('marcus', 'Sorry, I’m driving to the airport. I won’t be back until nine.'),
          line('huddle', 'No worries at all. Drive safely.'),
        ],
      },
      {
        who: 'mia',
        can: true,
        result: 'Can cook, can’t stay',
        lines: [
          line('huddle', 'Hi Mia. Your dad is on his own tonight. Could you take him dinner and stay a little?'),
          line('mia', 'I’ve just made soup and fresh bread, there’s plenty. But I can’t stay, my class starts soon.'),
          line('huddle', 'The food is half of it. Can you bring it to his gate? I’ll find him company.'),
          line('mia', 'Yes, that works.'),
        ],
      },
      {
        who: 'kenji',
        can: true,
        result: 'Can stay, has no food',
        lines: [
          line('huddle', 'Good evening, Kenji. Henry is alone tonight. Would you sit with him over dinner?'),
          line('kenji', 'With pleasure! But I haven’t been shopping, I have nothing to bring.'),
          line('huddle', 'Mia has cooked. She’ll hand you the food at his gate.'),
          line('kenji', 'Then I’m coming. He owes me a game of chess.'),
        ],
      },
    ],
    tasks: [
      { who: 'mia', what: 'Brings soup and bread to the gate', badge: 'Cooks' },
      { who: 'kenji', what: 'Takes it in and sits with Dad', badge: 'Keeps company' },
    ],
    meeting: { a: 'mia', b: 'kenji' },
    confirm: {
      mia: [line('huddle', 'All set, Mia. Kenji will be at your dad’s gate.'), line('mia', 'I’m packing it up now.')],
      kenji: [line('huddle', 'Kenji, Mia is on her way with the food.'), line('kenji', 'Good, good. Walking over.')],
    },
    act: async (s) => {
      s.hold('mia', 'bag');
      const bring = s.walk('mia', [[-18, -4.9], [-8, -4.7], [4, -4.6], [12, -4.6], [16.3, -4.9]], 1.57);
      s.shot({ kind: 'follow', who: 'mia' });
      await s.wait(13);
      const join = s.walk('kenji', [[32, -4.7], [25, -4.7], [17.5, -4.9]], -1.57);
      await Promise.all([bring, join]);
      s.shot({ kind: 'pair', a: 'mia', b: 'kenji' });
      await s.speak('mia', 'Careful, it’s still hot. Tell him I’ll call later.', 'give');
      s.hold('mia', null);
      s.hold('kenji', 'bag');
      s.unlink();
      s.task('mia', 'done');
      s.task('kenji', 'doing');
      await s.speak('kenji', 'It smells wonderful. Off you go, I have him.', 'nod');
      void s.walk('mia', [[15, -4.2], [8, -4.2], [0, -4.4], [-10, -4.7], PLACES.miaDoor], 0);
      await deliver(s, 'kenji', [[18.4, -5.4], PLACES.dadStep, PLACES.dadVisitor]);
      await s.speak('kenji', 'Henry! Dinner is here, and so am I.', 'give');
      s.hold('kenji', null);
      await s.speak('dad', 'Kenji! Come in, come in. I’ll get the chessboard.', 'talk');
      s.task('kenji', 'done');
    },
    check: [line('huddle', 'Hi Henry, is everything all right? Have you eaten?'), line('dad', 'Eating now. Kenji is already losing at chess.')],
    summary: 'Mia cooked, Kenji stayed. Dad had dinner and good company.',
  },
];

async function deliver(s: Story, who: PersonId, path: Point[]): Promise<void> {
  s.shot({ kind: 'follow', who });
  const arrive = s.walk(who, path, 2.2);
  await s.wait(6);
  await arrive;
  s.shot({ kind: 'pair', a: who, b: 'dad' });
  s.place('dad', PLACES.dadStand, -0.9);
  s.move('dad', 'nod');
  await s.wait(0.7);
}

class Stopped extends Error {}

const START = 16 * 60 + 12;

const FRESH: View = {
  stage: 'ask',
  clock: START,
  request: null,
  needs: [],
  calls: [],
  tasks: [],
  deadline: null,
  glow: {},
  badge: {},
  saying: null,
  link: null,
  shot: { kind: 'street' },
  note: null,
};

function freshPeople(): Record<PersonId, Person> {
  const person = (id: PersonId): Person => ({
    at: [...PEOPLE[id].home],
    facing: PEOPLE[id].facing,
    move: id === 'dad' ? 'sit' : 'idle',
    path: null,
    walk: 0,
    talking: false,
    holding: null,
  });
  return { huddle: person('huddle'), dad: person('dad'), mia: person('mia'), marcus: person('marcus'), kenji: person('kenji'), pharmacist: person('pharmacist') };
}

export class Story {
  view: View = FRESH;
  people = freshPeople();
  speed = 1;
  paused = false;

  private time = 0;
  /** Goes up whenever the story restarts, so old steps know to stop. */
  private run = 0;
  private timers: { at: number; run: number; done: () => void; stop: (e: Stopped) => void }[] = [];
  private arrivals = new Map<PersonId, { done: () => void; facing: number }>();
  private answer: ((yes: boolean) => void) | null = null;
  private readonly listeners = new Set<() => void>();

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  readonly getView = (): View => this.view;

  // ── What the viewer does ───────────────────────────────────

  /** Returns false when this preview has no story for the request. */
  ask(request: string): boolean {
    const scenario = SCENARIOS.find((x) => x.matches.test(request));
    if (!scenario) {
      this.set({ note: 'This preview knows two errands so far: Dad’s medicine, and dinner with company.' });
      return false;
    }
    this.reset();
    const run = this.run;
    this.play(scenario, request).catch((err: unknown) => {
      if (!(err instanceof Stopped) && run === this.run) throw err;
    });
    return true;
  }

  decide(yes: boolean): void {
    this.answer?.(yes);
    this.answer = null;
  }

  reset(): void {
    this.run++;
    const stopped = this.timers;
    this.timers = [];
    this.arrivals.clear();
    this.answer = null;
    const walks = Object.fromEntries(PERSON_IDS.map((id) => [id, this.people[id].walk + 1]));
    this.people = freshPeople();
    for (const id of PERSON_IDS) this.people[id].walk = walks[id] ?? 0;
    this.view = FRESH;
    this.emit();
    for (const t of stopped) t.stop(new Stopped());
  }

  /** Moves the story's clock. Called once per frame. */
  tick(seconds: number): void {
    if (this.paused) return;
    this.time += seconds * this.speed;
    const due = this.timers.filter((t) => t.at <= this.time);
    if (due.length === 0) return;
    this.timers = this.timers.filter((t) => t.at > this.time);
    for (const t of due) t.done();
  }

  /** The 3D scene says someone has reached the end of their path. */
  arrived(who: PersonId): void {
    const arrival = this.arrivals.get(who);
    const person = this.people[who];
    if (!arrival || !person.path) return;
    const end = person.path.at(-1);
    if (end) person.at = [end[0], end[1]];
    person.path = null;
    person.facing = arrival.facing;
    person.move = 'idle';
    this.arrivals.delete(who);
    arrival.done();
  }

  // ── Steps a story is made of ───────────────────────────────

  wait(seconds: number): Promise<void> {
    return new Promise((done, stop) => {
      this.timers.push({ at: this.time + seconds, run: this.run, done, stop });
    });
  }

  shot(shot: Shot): void {
    this.set({ shot });
  }

  move(who: PersonId, move: Move): void {
    this.people[who].move = move;
  }

  face(who: PersonId, facing: number): void {
    this.people[who].facing = facing;
  }

  place(who: PersonId, at: Point, facing: number): void {
    this.people[who].at = [at[0], at[1]];
    this.people[who].facing = facing;
  }

  hold(who: PersonId, what: Person['holding']): void {
    this.people[who].holding = what;
  }

  walk(who: PersonId, points: Point[], facing: number): Promise<void> {
    const person = this.people[who];
    const run = this.run;
    person.path = [person.at, ...points];
    person.walk++;
    person.move = 'walk';
    return new Promise((done, stop) => {
      this.arrivals.set(who, {
        facing,
        done: () => {
          if (run === this.run) done();
          else stop(new Stopped());
        },
      });
    });
  }

  async speak(who: PersonId, text: string, move: Move = 'talk'): Promise<void> {
    const person = this.people[who];
    person.move = move;
    person.talking = true;
    this.set({ saying: line(who, text) });
    await this.wait(readingTime(text));
    person.talking = false;
    if (person.move === move) person.move = 'idle';
    this.set({ saying: null });
  }

  task(who: PersonId, state: Task['state']): void {
    this.set({
      tasks: this.view.tasks.map((t) => (t.who === who ? { ...t, state } : t)),
      glow: { ...this.view.glow, [who]: state === 'done' ? null : 'yes' },
      clock: this.view.clock + 3,
    });
  }

  unlink(): void {
    this.set({ link: null });
  }

  // ── The story itself ───────────────────────────────────────

  private async play(scenario: Scenario, request: string): Promise<void> {
    const { huddle } = this.people;
    this.set({ stage: 'understanding', request, shot: { kind: 'person', who: 'huddle' } });
    huddle.move = 'nod';
    await this.wait(1.4);
    await this.speak('huddle', scenario.heard);
    for (const need of scenario.needs) {
      this.set({ needs: [...this.view.needs, need], deadline: scenario.deadline });
      await this.wait(0.7);
    }
    await this.wait(0.5);

    this.set({ stage: 'calling' });
    for (const call of scenario.calls) await this.call(call);

    // The plan
    this.hangUp('huddle');
    this.set({ stage: 'approve', shot: { kind: 'person', who: 'huddle' }, clock: this.view.clock + 1, badge: Object.fromEntries(scenario.tasks.map((t) => [t.who, t.badge])) });
    for (const { who, what } of scenario.tasks) {
      this.set({ tasks: [...this.view.tasks, { who, what, state: 'planned' }] });
      await this.wait(0.6);
    }
    huddle.move = 'talk';
    const { a, b } = scenario.meeting;
    const yes = await new Promise<boolean>((done) => {
      const run = this.run;
      this.answer = (answer) => {
        if (run === this.run) done(answer);
      };
    });
    if (!yes) {
      huddle.move = 'nod';
      this.set({ stage: 'stopped', badge: {}, glow: {}, shot: { kind: 'street' } });
      return;
    }

    // Everyone hears their part
    this.set({ stage: 'doing' });
    for (const [who, lines] of Object.entries(scenario.confirm) as [PersonId, Line[]][]) {
      await this.call({ who, lines, result: 'Confirmed', can: true }, true);
      this.task(who, 'confirmed');
    }
    this.hangUp('huddle');
    this.set({ link: { from: a, to: b, points: [this.people[a].at, [(this.people[a].at[0] + this.people[b].at[0]) / 2, -4.4], this.people[b].at] }, shot: { kind: 'pair', a, b } });
    await this.wait(4);
    this.task(a, 'doing');
    await scenario.act(this);

    // Huddle doesn't take anyone's word for it: it asks Dad.
    await this.wait(1);
    const helper = scenario.tasks.at(-1)?.who;
    if (helper) {
      this.move(helper, 'idle');
      if (helper !== 'kenji') void this.walk(helper, [PLACES.dadStep, [18.3, -5], [10, -4.4], [-12, -4.5], PEOPLE[helper].home], 0);
    }
    this.place('dad', PLACES.dadStand, 0);
    this.hold('dad', null);
    await this.call({ who: 'dad', lines: scenario.check, result: 'All good', can: true }, true);
    this.hangUp('huddle');
    this.place('dad', PLACES.dadChair, 0);
    this.move('dad', 'sit');
    this.set({ stage: 'done', note: scenario.summary, badge: {}, glow: {}, shot: { kind: 'street' } });
    huddle.move = 'wave';
    await this.wait(2.6);
    huddle.move = 'idle';
  }

  private async call(script: CallScript, short = false): Promise<void> {
    const { who } = script;
    const person = this.people[who];
    const huddle = this.people.huddle;
    const index = this.view.calls.length;
    const update = (change: Partial<Call>): void => {
      this.set({ calls: this.view.calls.map((c, i) => (i === index ? { ...c, ...change } : c)) });
    };
    huddle.move = 'listen';
    huddle.holding = 'phone';
    this.set({ calls: [...this.view.calls, { who, state: 'ringing', lines: [], result: null }], glow: { ...this.view.glow, [who]: 'ringing' }, clock: this.view.clock + 1 });
    await this.wait(short ? 0.5 : 1.2);
    this.set({ shot: { kind: 'person', who } });
    person.move = script.missed ? 'look' : 'shift';
    await this.wait(script.missed ? 5.2 : short ? 1.4 : 2.4);

    if (script.missed) {
      update({ state: 'missed', result: script.result });
      this.set({ glow: { ...this.view.glow, [who]: 'no' } });
      await this.wait(1.6);
      person.move = 'idle';
      this.set({ glow: { ...this.view.glow, [who]: null } });
      return;
    }

    person.holding = 'phone';
    person.move = 'listen';
    this.set({ glow: { ...this.view.glow, [who]: 'call' } });
    for (const [i, said] of script.lines.entries()) {
      const speaker = said.who === 'you' ? null : this.people[said.who];
      const other = said.who === who ? huddle : person;
      other.move = 'listen';
      if (speaker) {
        speaker.move = 'phone';
        speaker.talking = true;
      }
      // Cut to Huddle for the odd line, as a film would.
      this.set({ shot: { kind: 'person', who: !short && said.who === 'huddle' && i === 2 ? 'huddle' : who, close: i > 0 }, saying: said });
      update({ state: 'talking', lines: script.lines.slice(0, i + 1) });
      await this.wait(readingTime(said.text));
      if (speaker) speaker.talking = false;
      await this.wait(0.25);
    }
    update({ state: 'done', result: script.result });
    this.hangUp(who);
    person.move = 'nod';
    this.set({ saying: null, glow: { ...this.view.glow, [who]: script.can ? 'yes' : 'no' } });
    await this.wait(short ? 0.9 : 1.6);
    person.move = 'idle';
    if (!script.can) this.set({ glow: { ...this.view.glow, [who]: null } });
  }

  private hangUp(who: PersonId): void {
    const person = this.people[who];
    if (person.holding === 'phone') person.holding = null;
    person.talking = false;
    person.move = 'idle';
  }

  private set(change: Partial<View>): void {
    this.view = { ...this.view, ...change };
    this.emit();
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }
}

/** Long enough to read, or to say out loud. */
function readingTime(text: string): number {
  return Math.max(1.7, 0.7 + text.length * 0.054);
}

export function clockText(minutes: number): string {
  const hour = Math.floor(minutes / 60);
  return `${hour % 12 || 12}:${String(minutes % 60).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`;
}
