import { positions } from '../street/Actor.tsx';
import type { Model } from '../street/Actor.tsx';
import type { Glow, Move, Person } from '../street/story.ts';
import { askedOf, moodOf } from './data';
import type { Mood, SpaceView, TaskView } from './data';
import { homes, HUDDLE_SPOT, route } from './village/layout';

// Turns the live space into people on the street. Nothing here is invented: people stand at home
// unless Huddle is talking to them, they said yes to something, or they just finished it.

type Point = readonly [number, number];
export type Shot = { kind: 'street' } | { kind: 'person'; id: string };

export const HUDDLE = 'huddle';


const WOMEN = /daughter|mother|\bmom|\bmum|wife|sister|aunt|niece|grand(ma|mother)|girl|lady|woman|female|\bher\b/i;
const MEN = /son\b|father|\bdad|husband|brother|uncle|nephew|grand(pa|father)|boy|\bman\b|male|\bhim\b/i;
const ELDER = /father|\bdad|grand|elder|old|retired|lives alone/i;
/** Common first names, only to pick a body. Anyone not listed gets the next free one. */
const WOMEN_NAMES = new Set(
  'anna ana maria mary sarah sara emma olivia sophia sofia mia emily rosa rose grace lucy laura julia lisa nina eva ella amelia isabella chloe zoe hannah lea leah aisha fatima amira yasmin mei yuki sakura hana priya ananya sana noor elena ines lucia carmen marta claire alice jane kate kim jess jessica amy anne helen linda susan karen nancy betty ruth diana fiona chiara giulia ingrid freya astrid aiko min naledi amara zara layla leila mila nora ivy ruby'.split(' '),
);
const MEN_NAMES = new Set(
  'john james david daniel michael robert bob bill william tom thomas jack harry george peter paul mark luke matt matthew chris alex sam ben adam noah liam lucas leo max oliver ethan ryan kevin brian eric omar ali ahmed hassan yusuf ibrahim kenji hiroshi takeshi wei chen jun raj arjun rohan carlos diego juan jose luis pedro marco luca giovanni hans lars erik sven ivan dmitri kwame kofi tunde marcus henry frank joe joseph andrew simon tim nick victor felix hugo oscar'.split(' '),
);
const firstName = (name: string) => name.trim().split(/\s+/)[0]?.toLowerCase() ?? '';

/** Seconds a fresh answer stays lit, and a line stays on screen. */
const GLOW_SECONDS = 4;
const SAY_SECONDS = 6.5;

export interface Label {
  name: string;
  line: string;
  mood: Mood | 'huddle';
  saying: string | null;
  glow: Glow;
  /** Raised above someone they stand next to, so both names can be read. */
  lift: number;
}

interface Actor {
  id: string;
  model: Model;
  home: Point;
  facing: number;
  yard: boolean;
  person: Person;
  glow: Glow;
  /** A short-lived glow (an answer) that goes back to `glow`. */
  flash: { glow: Glow; until: number } | null;
  saying: { text: string; until: number } | null;
  /** Where they want to be, as a key, so a walk starts only when it changes. */
  goal: string;
  /** What to do once they arrive. */
  then: { move: Move; facing: number; holding: Person['holding']; talking: boolean } | null;
  /** Something to do in a moment, like stopping talking. */
  later: { at: number; run: () => void } | null;
  /** Handing something over: they stay put until then. */
  busyUntil: number;
  lift: number;
  idleAt: number;
}

const point = (at: Point): [number, number] => [at[0], at[1]];

/** Picks a body for each person once, from what their relation says, with as few repeats as possible. */
function chooseModels(view: SpaceView, taken: Map<string, Model>): void {
  const women: Model[] = ['mia', 'pharmacist'];
  const men: Model[] = ['marcus', 'kenji', 'dad'];
  const used = new Map<Model, number>();
  for (const model of taken.values()) used.set(model, (used.get(model) ?? 0) + 1);
  const least = (pool: Model[]) => [...pool].sort((a, b) => (used.get(a) ?? 0) - (used.get(b) ?? 0))[0] ?? 'marcus';
  view.members.forEach((member, i) => {
    if (taken.has(member.id)) return;
    const words = `${member.relation} ${member.name}`;
    const first = firstName(member.name);
    const woman = WOMEN.test(words) || WOMEN_NAMES.has(first);
    const man = !woman && (MEN.test(words) || MEN_NAMES.has(first));
    let model: Model;
    if (ELDER.test(words) && !woman) model = (used.get('dad') ?? 0) === 0 ? 'dad' : least(men);
    else if (woman) model = least(women);
    else if (man) model = least(men.filter((m) => m !== 'dad'));
    else model = least(i % 2 === 0 ? men.filter((m) => m !== 'dad') : women);
    taken.set(member.id, model);
    used.set(model, (used.get(model) ?? 0) + 1);
  });
}

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

export class Cast {
  readonly actors = new Map<string, Actor>();
  shot: Shot = { kind: 'street' };
  /** True while people move around, so the camera can follow them. */
  private shotUntil = 0;
  private time = 0;
  private models = new Map<string, Model>();
  private count = 0;
  private seenEvent = -1;
  private seenMessage = -1;
  private tasks = new Map<string, TaskView['status']>();
  private view: SpaceView | null = null;
  private labels: Record<string, Label> = {};
  private listeners = new Set<() => void>();

  constructor() {
    this.actors.set(HUDDLE, this.makeActor(HUDDLE, 'huddle', { at: HUDDLE_SPOT, facing: 0 }));
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  getLabels = () => this.labels;

  private makeActor(id: string, model: Model, home: { at: Point; facing: number; yard?: boolean }): Actor {
    return {
      id,
      model,
      home: home.at,
      facing: home.facing,
      yard: home.yard ?? false,
      person: { at: point(home.at), facing: home.facing, move: 'idle', path: null, walk: 0, talking: false, holding: null },
      glow: null,
      flash: null,
      saying: null,
      goal: 'home',
      then: null,
      later: null,
      busyUntil: 0,
      lift: 0,
      idleAt: 4 + Math.random() * 8,
    };
  }

  glowOf(id: string): Glow {
    const actor = this.actors.get(id);
    if (!actor) return null;
    return actor.flash && actor.flash.until > this.time ? actor.flash.glow : actor.glow;
  }

  /** Called with every new view from the server. */
  update(view: SpaceView): void {
    const first = this.view === null;
    this.view = view;
    chooseModels(view, this.models);

    // People who joined or left
    const ids = new Set(view.members.map((m) => m.id));
    for (const id of this.actors.keys()) if (id !== HUDDLE && !ids.has(id)) this.actors.delete(id);
    // Everyone has a cottage. When people join or leave, the ring is laid out again.
    const places = homes(view.members.length);
    this.count = view.members.length;
    view.members.forEach((member, i) => {
      const home = places[i] ?? { at: [0, 6] as Point, facing: 0 };
      const actor = this.actors.get(member.id);
      if (!actor) {
        this.actors.set(member.id, this.makeActor(member.id, this.models.get(member.id) ?? 'marcus', home));
        return;
      }
      if (actor.home[0] !== home.at[0] || actor.home[1] !== home.at[1]) {
        actor.home = home.at;
        actor.facing = home.facing;
        // Walk to the new home.
        if (actor.goal === 'home') actor.goal = 'moving';
      }
    });

    if (first) {
      this.seenEvent = Math.max(-1, ...view.events.map((e) => e.id));
      this.seenMessage = Math.max(-1, ...view.messages.map((m) => m.id));
    } else this.react(view);
    for (const task of view.tasks) this.tasks.set(task.id, task.status);

    this.place(view, first);
    this.refresh();
  }

  /** Something just happened: show it as words, lights and moves. */
  private react(view: SpaceView): void {
    const fresh = view.events.filter((e) => e.id > this.seenEvent).sort((a, b) => a.id - b.id);
    const messages = view.messages.filter((m) => m.id > this.seenMessage).sort((a, b) => a.id - b.id);
    this.seenEvent = Math.max(this.seenEvent, ...fresh.map((e) => e.id));
    this.seenMessage = Math.max(this.seenMessage, ...messages.map((m) => m.id));
    const name = (id: string | null) => view.members.find((m) => m.id === id)?.name ?? 'someone';
    const task = (id: string | null) => view.tasks.find((t) => t.id === id);

    for (const event of fresh) {
      const who = event.memberId;
      const t = task(event.taskId);
      if (event.type === 'ask' && who) {
        this.say(HUDDLE, t ? `${name(who)}, could you ${lowerFirst(t.title)}?` : event.text);
        this.focus(who, 9);
      } else if (event.type === 'yes' && who) {
        this.say(who, t ? `Yes, I’ll ${lowerFirst(t.title)}.` : 'Yes, I can do that.');
        this.flash(who, 'yes');
        this.focus(who, 10);
      } else if (event.type === 'no' && who) {
        this.say(who, event.text.includes('invitation') ? 'Not for me, sorry.' : 'Sorry, I can’t do that one.');
        this.flash(who, 'no');
        this.focus(who, 6);
      } else if (event.type === 'done' && who) {
        this.say(who, t ? `Done: ${lowerFirst(t.title)}.` : 'All done!');
        this.flash(who, 'yes');
        this.handOver(who);
        this.focus(who, 7);
      } else if (event.type === 'join' && who && event.text.endsWith('joined')) {
        this.say(who, 'I’m in!');
        this.setMove(who, 'wave');
        const actor = this.actors.get(who);
        if (actor) actor.busyUntil = this.time + 3;
      } else if (event.type === 'request' && who) {
        this.say(who, event.text.replace(/^.*? asked: /, ''));
      } else if (event.type === 'problem') {
        this.say(HUDDLE, event.text);
      }
    }
    // Real words, where this page may see them
    for (const message of messages) this.say(message.from === 'huddle' ? HUDDLE : message.memberId, message.text);
  }

  /** Where everyone should be, from the state of their tasks. */
  private place(view: SpaceView, first: boolean): void {
    const near = new Map<string, number>();
    let huddleBusy = false;

    for (const member of view.members) {
      const actor = this.actors.get(member.id);
      if (!actor) continue;
      const { mood } = moodOf(view, member);
      const ringing = view.tasks.find((t) => askedOf(t) === member.id && t.tries.at(-1)?.channel === 'call');
      const texted = view.tasks.find((t) => askedOf(t) === member.id && t.tries.at(-1)?.channel !== 'call');
      const doing = view.tasks.find((t) => t.status === 'accepted' && t.holder === member.id);
      actor.lift = 0;

      actor.glow = mood === 'calling' ? 'call' : ringing ? 'ringing' : null;
      if (mood === 'calling' || ringing) huddleBusy = true;

      if (mood === 'calling' || ringing) {
        this.goHome(actor, { move: mood === 'calling' ? 'phone' : 'listen', facing: actor.facing, holding: 'phone', talking: mood === 'calling' }, first);
      } else if (doing) {
        const asker = doing.requestedBy && doing.requestedBy !== member.id ? this.actors.get(doing.requestedBy) : undefined;
        const carrying = /bring|deliver|drop|take|carry|food|dinner|meal|collect|pick ?up|buy|shop|parcel|medic|prescri/i.test(doing.title) ? 'bag' : null;
        if (!asker) {
          // Their own task: busy in their garden.
          this.goHome(actor, { move: carrying ? 'bag' : 'look', facing: actor.facing, holding: carrying, talking: false }, first);
        } else {
          // Across the green, beside whoever asked, turned towards them.
          const spot = near.get(asker.id) ?? 0;
          near.set(asker.id, spot + 1);
          actor.lift = spot + 1;
          const side = spot % 2 === 0 ? 1 : -1;
          const step = 1.25 + Math.floor(spot / 2) * 1.1;
          const outward: Point = [-Math.sin(asker.facing), -Math.cos(asker.facing)];
          const along: Point = [outward[1] * -1, outward[0]];
          const at: Point = [asker.home[0] + along[0] * side * step - outward[0] * 0.7, asker.home[1] + along[1] * side * step - outward[1] * 0.7];
          const facing = Math.atan2(asker.home[0] - at[0], asker.home[1] - at[1]);
          this.go(actor, `help:${doing.id}`, at, { move: 'talk', facing, holding: carrying, talking: false }, first);
        }
      } else if (texted) {
        this.goHome(actor, { move: 'idle', facing: actor.facing, holding: 'phone', talking: false }, first);
      } else if (actor.busyUntil <= this.time) {
        this.goHome(actor, { move: mood === 'invited' || mood === 'declined' ? 'look' : 'idle', facing: actor.facing, holding: null, talking: false }, first);
      }
    }

    const huddle = this.actors.get(HUDDLE);
    if (huddle) {
      huddle.person.move = huddleBusy ? 'phone' : huddle.person.move === 'phone' ? 'idle' : huddle.person.move;
      huddle.person.holding = huddleBusy ? 'phone' : null;
      huddle.person.talking = huddleBusy;
      huddle.glow = huddleBusy ? 'call' : null;
    }
    const calling = view.members.find((m) => view.onCall.includes(m.id));
    if (calling) this.focus(calling.id, 3600);
    else if (this.shot.kind === 'person' && this.shotUntil > this.time + 60) this.shotUntil = this.time + 2;
  }

  private goHome(actor: Actor, then: NonNullable<Actor['then']>, first: boolean): void {
    this.go(actor, 'home', actor.home, then, first);
  }

  /** Walks somewhere, or just changes what they do if they are there already. */
  private go(actor: Actor, goal: string, at: Point, then: NonNullable<Actor['then']>, first: boolean): void {
    const { person } = actor;
    if (actor.goal === goal) {
      // Already there, or on the way: only what they do at the end changes.
      actor.then = then;
      if (!person.path) this.settle(actor);
      return;
    }
    actor.goal = goal;
    actor.then = then;
    // Mid-walk, they turn around where they are now.
    const now = positions.get(actor.id);
    const from: Point = now ? [now.x, now.z] : person.at;
    if (first || Math.hypot(from[0] - at[0], from[1] - at[1]) < 0.3) {
      person.at = point(at);
      person.path = null;
      person.walk++;
      this.settle(actor);
      return;
    }
    person.path = route(from, at, this.count);
    person.walk++;
    person.move = 'walk';
    person.talking = false;
    if (goal !== 'home') this.focus(actor.id, 14);
  }

  private settle(actor: Actor): void {
    const { then, person } = actor;
    if (!then) return;
    person.move = then.move;
    person.facing = then.facing;
    person.holding = then.holding;
    person.talking = then.talking;
  }

  /** From the 3D scene, when a walk ends. */
  arrived(id: string): void {
    const actor = this.actors.get(id);
    if (!actor) return;
    const end = actor.person.path?.at(-1);
    if (end) actor.person.at = point(end);
    actor.person.path = null;
    this.settle(actor);
    this.refresh();
  }

  /** Finished: hand it over, say goodbye, walk home. */
  private handOver(id: string): void {
    const actor = this.actors.get(id);
    if (!actor || actor.goal === 'home') return;
    this.setMove(id, 'give');
    actor.person.holding = null;
    actor.busyUntil = this.time + 3.2;
  }

  private setMove(id: string, move: Move): void {
    const actor = this.actors.get(id);
    if (actor && !actor.person.path) actor.person.move = move;
  }

  private say(id: string, text: string): void {
    const actor = this.actors.get(id);
    if (!actor) return;
    actor.saying = { text, until: this.time + Math.max(SAY_SECONDS, text.length / 14) };
    if (id !== HUDDLE) {
      actor.person.talking = true;
      actor.later ??= {
        at: this.time + 2.5,
        run: () => {
          actor.later = null;
          actor.person.talking = actor.then?.talking ?? false;
        },
      };
    }
  }

  private flash(id: string, glow: Glow): void {
    const actor = this.actors.get(id);
    if (actor) actor.flash = { glow, until: this.time + GLOW_SECONDS };
  }

  private focus(id: string, seconds: number): void {
    this.shot = { kind: 'person', id };
    this.shotUntil = this.time + seconds;
  }

  /** Every frame. */
  tick(delta: number): void {
    this.time += delta;
    let changed = false;
    let replace = false;
    for (const actor of this.actors.values()) {
      if (actor.later && actor.later.at <= this.time) actor.later.run();
      if (actor.busyUntil > 0 && actor.busyUntil <= this.time) {
        actor.busyUntil = 0;
        replace = true;
      }
      if (actor.saying && actor.saying.until <= this.time) {
        actor.saying = null;
        changed = true;
      }
      if (actor.flash && actor.flash.until <= this.time) {
        actor.flash = null;
        changed = true;
      }
      // Standing around is never perfectly still.
      const { person } = actor;
      if (!person.path && (person.move === 'idle' || person.move === 'look' || person.move === 'shift') && this.time > actor.idleAt) {
        const moves: Move[] = ['idle', 'idle', 'look', 'shift'];
        person.move = moves[Math.floor(Math.random() * moves.length)] ?? 'idle';
        actor.idleAt = this.time + 6 + Math.random() * 9;
      }
    }
    if (replace && this.view) this.place(this.view, false);
    if (this.shot.kind === 'person' && this.time > this.shotUntil) {
      this.shot = { kind: 'street' };
      changed = true;
    }
    if (changed) this.refresh();
  }

  /** The words shown over everyone's head. */
  private refresh(): void {
    const view = this.view;
    if (!view) return;
    const labels: Record<string, Label> = {};
    const huddle = this.actors.get(HUDDLE);
    labels[HUDDLE] = {
      name: 'Huddle',
      line: view.onCall.length > 0 ? 'On a call' : view.tasks.some((t) => t.status === 'asking') ? 'Asking around' : 'Talk to me',
      mood: 'huddle',
      saying: huddle?.saying?.text ?? null,
      glow: this.glowOf(HUDDLE),
      lift: 0,
    };
    for (const member of view.members) {
      const { mood, line, tasks } = moodOf(view, member);
      const first = tasks[0];
      labels[member.id] = {
        name: member.id === view.me ? `${member.name} (you)` : member.name,
        line: mood === 'doing' && first ? first.title : line,
        mood,
        saying: this.actors.get(member.id)?.saying?.text ?? null,
        glow: this.glowOf(member.id),
        lift: this.actors.get(member.id)?.person.path ? 0 : (this.actors.get(member.id)?.lift ?? 0),
      };
    }
    this.labels = labels;
    for (const listener of this.listeners) listener();
  }
}
