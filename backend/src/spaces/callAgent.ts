import { z } from 'zod';
import type { AiProvider, ChatMessage, Completion, ToolCall, ToolDefinition } from '../ai/providers/types.js';
import { callPrompt, sayPlan, sayStarted, taskLine, toCaller } from './callPrompt.js';
import { isOpen, isOwner, mayFinish, mayManage, SpaceError } from './hub.js';
import type { Match, SpaceHub } from './hub.js';
import type { Requests } from './requests.js';
import type { Member, Plan, Task } from './types.js';

/** Tries to choose what to do, per thing the caller says. Guards against loops. */
const MAX_DECISIONS = 3;
/** Planning takes a moment. After this long, the caller hears that Huddle is still there. */
const STILL_WORKING_MS = 5000;
/** Silence on the phone sounds like a lost call. */
const ONE_MOMENT_MS = 2500;
/** Words for something that already happened. Without any, "perfect, thanks" must not mark a task as done. */
const HAPPENED = /\b(?!need\b|feed\b|bed\b|red\b)(done|did|finish\w*|complet\w*|already|over|got|made|brought|took|put|built|went|gave|bought|set up|\w{2,}ed)\b/i;
const ALREADY = /\b(i've|i have|we've|already|finished|done|i did)\b/i;
/** One sentence must never clear the list. */
const EVERYTHING = /\b(everything|everyone|everybody|all (of )?(it|them|the|these|those|my|our))\b/i;
/** Never hang up on someone who says this. */
const HURT = /\b(hurts?|injur\w*|bleed\w*|blood|unconscious|faint\w*|chok\w*|overdos\w*|stroke|seizure|heart attack|chest pain|ambulance|emergency|on fire|(can't|cannot|can not) (breathe|move|get up)|i (fell|have fallen)|i've fallen|broke\w* (my|his|her|their)|(leg|arm|hip|wrist|ankle|neck|back) is broken)\b/i;
const SORRY = 'Sorry, I missed that. Could you say it again?';

const TaskNumber = z.number().int().describe('The number of the task in the list.');
const TOOLS = {
  plan_request: {
    about:
      'Work out who can help with something the caller needs. Saves nothing and asks nobody yet. Call it again with the full new request when they change something.',
    input: z.object({
      request: z.string().min(1).max(2000).describe('Everything the caller said they need, in their words: what, when, where, and who to ask.'),
    }),
  },
  start_plan: { about: 'Start asking people. Only after you read the plan out and the caller said yes to it.', input: z.object({}) },
  answer_task: {
    about: 'Save if the caller will do an open task: one they were asked to do, or one they offer to take. Not for something they already did.',
    input: z.object({
      task: TaskNumber,
      answer: z.enum(['yes', 'no']),
      note: z.string().max(200).default('').describe('A condition or detail they added, like "only after 6 PM". "" if none.'),
      minutes: z
        .number()
        .int()
        .min(0)
        .max(24 * 60)
        .default(0)
        .describe('If they said when they will get there, in minutes from now, e.g. 10 for "ten minutes". 0 if they did not say.'),
    }),
  },
  arrived: {
    about: 'Save that the caller has got to where they are helping, for a task they are doing. "I\'m here" or "I just got to Dad\'s".',
    input: z.object({ task: TaskNumber }),
  },
  finish_task: { about: 'Save that the work of an open task has already happened. Only when they clearly say so.', input: z.object({ task: TaskNumber }) },
  ask_someone: {
    about: 'Ask a particular person to do a task that is already in the list, in place of whoever has it now.',
    input: z.object({ task: TaskNumber, person: z.string().describe('Their name, as in the list of people.') }),
  },
  cancel_task: { about: 'Drop a task that is not needed any more.', input: z.object({ task: TaskNumber }) },
  answer_invitation: { about: 'Save if the caller wants to join the space they were invited to.', input: z.object({ answer: z.enum(['yes', 'no']) }) },
  choose_space: { about: 'Open the space the call is about.', input: z.object({ space: z.string().describe('Its name.') }) },
  just_talk: {
    about: 'Nothing to plan or save right now: answer a question from what you know, ask something, or chat. Saves nothing.',
    input: z.object({}),
  },
  hang_up: { about: 'They said goodbye or need nothing else, so the call ends. You can say goodbye after this.', input: z.object({}) },
} as const;
type ToolName = keyof typeof TOOLS;

export interface CallAgentOptions {
  hub: SpaceHub;
  requests: Requests;
  provider: AiProvider;
  /** The spaces this person is in. They choose one when there are more. */
  callers: Match[];
  /** Set when Huddle called them about this task. */
  about: string | null;
  greeting: string;
  /** Speaks a piece of a reply. */
  say: (token: string) => void;
  onHangUp: () => void;
  /** They chose a space, so it knows who is on the phone. */
  onSpace: (match: Match) => void;
}

export interface Reply {
  said: string;
  /** False when the caller talked over it. */
  finished: boolean;
}

/** What an action did. With `say`, its words are ready ("" if there is nothing to add), and the AI writes none. */
type Outcome = string | { content: string; say: string };

interface Turn {
  stop: AbortController;
  /** What the caller said. */
  text: string;
  /** Asked once if they meant that it already happened. */
  wasChecked: boolean;
  /** Said since the last message in the history. */
  said: string;
  spoke: boolean;
  /** What they heard before they started talking. Set when they interrupt. */
  heard: string | null;
}

/**
 * One phone conversation with someone in a space. It plans what they need, reads the
 * plan back, and starts it only when they say yes. They can interrupt at any time.
 *
 * Each reply has two steps: choose and do, then speak. Fast models that do both at once
 * like to say "I've saved that" without saving anything.
 */
export class SpaceCallAgent {
  private match: Match | null;
  private readonly messages: ChatMessage[] = [];
  private turn: Turn | null = null;
  private last: Promise<unknown> = Promise.resolve();
  private turns = 0;
  /** Waiting for the caller's yes. `heardIn` is the turn it was read out in. Null if they talked over it. */
  private plan: { plan: Plan; request: string; heardIn: number | null } | null = null;
  /** News that comes in while a tool runs belongs to that tool's result. */
  private news: string[] | null = null;

  constructor(private readonly options: CallAgentOptions) {
    const [only, ...others] = options.callers;
    this.match = only && others.length === 0 ? only : null;
  }

  get caller(): Match | null {
    return this.match;
  }

  get isBusy(): boolean {
    return this.turn !== null;
  }

  /** True if the tool that is running right now will pass this on. */
  takeNews(text: string): boolean {
    this.news?.push(text);
    return this.news !== null;
  }

  /** Answers what they said. Resolves when the reply is written, or cut off. */
  respond(text: string): Promise<Reply> {
    this.interrupt();
    const turn: Turn = { stop: new AbortController(), text, wasChecked: false, said: '', spoke: false, heard: null };
    this.turn = turn;
    // A tool that is already running finishes first, so its result is never lost.
    const reply = this.last.then(() => this.reply(turn, text));
    this.last = reply;
    return reply;
  }

  /** They started talking. Only what they heard stays in the history. */
  interrupt(heard?: string): void {
    const { turn } = this;
    if (turn) {
      turn.heard = heard ?? turn.said;
      turn.stop.abort();
      this.turn = null;
      return;
    }
    // Usually the whole reply was written long before it was spoken.
    const last = this.messages.at(-1);
    if (heard?.trim() && last?.role === 'assistant' && last.toolCalls.length === 0) {
      if (this.plan?.heardIn === this.turns && heard.length < last.text.length / 2) this.plan.heardIn = null;
      this.messages.pop();
      this.addSpoken(`${heard.trim()} …`);
    }
  }

  /** Something the caller heard that the AI didn't write. */
  addSpoken(text: string): void {
    this.messages.push({ role: 'assistant', text: text.trim(), toolCalls: [] });
  }

  private async reply(turn: Turn, text: string): Promise<Reply> {
    const { signal } = turn.stop;
    this.turns++;
    this.messages.push({ role: 'user', text });
    let all = '';
    const say = (token: string): void => {
      // The voice would read "**", list marks and emoji out loud.
      const clean = token.replace(/\n\s*[-•]\s/g, ' ').replace(/[*_#`]|\p{Extended_Pictographic}/gu, '').replace(/\s+/g, ' ');
      if (signal.aborted || !clean) return;
      turn.said += clean;
      all += clean;
      if (clean.trim()) turn.spoke = true;
      this.options.say(clean);
    };

    const pause = setTimeout(() => {
      if (!turn.spoke) say('One moment. ');
    }, ONE_MOMENT_MS);
    try {
      const { isOver, line } = await this.decide(turn, say);
      if (signal.aborted) return this.close(turn, all);
      if (line) this.sayLine(turn, say, isOver ? `${line} Bye!` : line);
      else await this.speak(turn, say);
      if (isOver && !wasCutOff(signal)) this.options.onHangUp();
    } catch (err) {
      if (!signal.aborted) {
        console.error('A call with Huddle hit a problem:', err instanceof Error ? err.message : err);
        this.sayLine(turn, say, turn.spoke ? ' Sorry, I lost my thread. Could you say that again?' : SORRY);
      }
    } finally {
      clearTimeout(pause);
    }
    return this.close(turn, all);
  }

  private close(turn: Turn, all: string): Reply {
    const { aborted } = turn.stop.signal;
    if (aborted && turn.heard?.trim()) this.addSpoken(`${turn.heard.trim()} …`);
    if (this.turn === turn) this.turn = null;
    return { said: all.trim(), finished: !aborted };
  }

  /** Step 1: choose what to do, and do it. The AI has to pick something here, even if it is only talking. */
  private async decide(turn: Turn, say: (token: string) => void): Promise<{ isOver: boolean; line: string }> {
    const { signal } = turn.stop;
    for (let round = 1; round <= MAX_DECISIONS && !signal.aborted; round++) {
      const { message } = await this.choose(signal, round);
      if (wasCutOff(signal) || message.toolCalls.length === 0) break;
      const results = [];
      const lines: string[] = [];
      for (const call of message.toolCalls) {
        const { say: line, ...result } = await this.runTool(call, turn, say);
        results.push({ callId: call.id, ...result });
        if (line !== null) lines.push(line);
      }
      this.messages.push({ ...message, text: '' }, { role: 'tool', results });
      const chose = message.toolCalls.map((c) => c.name);
      const isOver = chose.includes('hang_up') && !HURT.test(turn.text);
      // Ready words are used when they cover everything. With just_talk, they also said something else.
      const done = chose.filter((name) => name !== 'hang_up').length;
      if (lines.length > 0 && lines.length === done) return { isOver, line: lines.filter(Boolean).join(' ') };
      if (isOver) return { isOver, line: '' };
      // After a mistake it can correct itself, and after choosing a space it can act in it.
      if (!results.some((r) => r.isError) && !chose.includes('choose_space')) break;
    }
    return { isOver: false, line: '' };
  }

  /** Now and then a model answers without choosing, or its API fails at once. A second try is usually fine. */
  private async choose(signal: AbortSignal, round: number): Promise<Completion> {
    try {
      return await this.options.provider.complete({
        system: this.system('decide'),
        messages: this.messages,
        tools: this.tools(),
        allowTools: true,
        mustUseTool: true,
        signal,
        onText: () => undefined,
      });
    } catch (err) {
      if (signal.aborted || round > 1) throw err;
      return this.choose(signal, round + 1);
    }
  }

  /** Step 2: say it, knowing what was really saved. */
  private async speak(turn: Turn, say: (token: string) => void, isSecondTry = false): Promise<void> {
    const { signal } = turn.stop;
    const { message, refused } = await this.options.provider.complete({
      system: this.system('speak'),
      messages: this.messages,
      tools: this.tools(),
      allowTools: false,
      signal,
      onText: say,
    });
    if (signal.aborted) return;
    if (refused) throw new Error('the model declined to reply');
    if (!message.text.trim()) {
      if (isSecondTry) this.sayLine(turn, say, SORRY);
      else await this.speak(turn, say, true);
      return;
    }
    this.messages.push({ ...message, toolCalls: [] });
    turn.said = '';
  }

  private sayLine(turn: Turn, say: (token: string) => void, line: string): void {
    say(line);
    this.addSpoken(turn.said);
    turn.said = '';
  }

  private tools(): ToolDefinition[] {
    let names: ToolName[] = ['plan_request', 'start_plan', 'answer_task', 'finish_task', 'ask_someone', 'cancel_task', 'just_talk', 'hang_up'];
    if (!this.match) names = ['choose_space', 'just_talk', 'hang_up'];
    else if (this.match.member.status === 'invited') names = ['answer_invitation', 'just_talk', 'hang_up'];
    return names.map((name) => ({
      name,
      description: TOOLS[name].about,
      schema: { ...z.toJSONSchema(TOOLS[name].input, { io: 'input' }), type: 'object' },
    }));
  }

  private system(step: 'decide' | 'speak'): string {
    const { hub, callers, about, greeting } = this.options;
    return callPrompt(hub, step, { match: this.match, callers, about, greeting, waiting: this.plan });
  }

  // ── Tools ──────────────────────────────────────────────────

  private async runTool(call: ToolCall, turn: Turn, say: (token: string) => void): Promise<{ content: string; isError: boolean; say: string | null }> {
    const news: string[] = [];
    this.news = news;
    try {
      const outcome = await this.act(call, turn, say);
      if (typeof outcome === 'string') return { content: [outcome, ...news].join('\n'), isError: false, say: null };
      return { content: [outcome.content, ...news].join('\n'), isError: false, say: [...news, outcome.say].filter(Boolean).join(' ') };
    } catch (err) {
      if (err instanceof z.ZodError) return { content: `Invalid input. Fix it and call ${call.name} again: ${z.prettifyError(err)}`, isError: true, say: null };
      if (err instanceof SpaceError) return { content: `That did not work: ${err.message}`, isError: true, say: null };
      console.error(`Tool ${call.name} failed in a call:`, err instanceof Error ? err.message : err);
      return { content: 'That did not work right now. Say sorry, and offer to try again.', isError: true, say: null };
    } finally {
      this.news = null;
    }
  }

  private act({ name, input }: ToolCall, turn: Turn, say: (token: string) => void): Outcome | Promise<Outcome> {
    const { hub, callers } = this.options;
    if (name === 'hang_up' && HURT.test(turn.text)) return 'The call stays open, because someone may be hurt. Tell them to call their local emergency number right now.';
    if (name === 'hang_up') return 'The call ends after this. Say a short goodbye, and ask nothing.';
    if (name === 'just_talk') return "Nothing was planned, saved or changed, and nobody is being asked anything. Reply in one or two short sentences, and don't claim that you did anything.";
    if (name === 'choose_space') {
      const wanted = TOOLS.choose_space.input.parse(input).space.trim().toLowerCase();
      const found = callers.find(({ space }) => space.info.name.toLowerCase() === wanted);
      if (!found) throw new SpaceError(`there is no space with that name. Choose from: ${callers.map((c) => c.space.info.name).join(', ')}.`);
      this.match = found;
      this.options.onSpace(found);
      return `This call is about "${found.space.info.name}" now.`;
    }
    const { space, member } = this.here();

    if (name === 'answer_invitation') {
      if (member.status !== 'invited') return 'They have already joined.';
      if (TOOLS.answer_invitation.input.parse(input).answer === 'yes') {
        hub.joined(space, member, space.info.live ? 'text' : 'practice');
        return `${member.name} has joined "${space.info.name}". Welcome them, and ask if they need anything.`;
      }
      hub.declineInvite(space, member);
      return 'Saved. Huddle will not contact them again. Say thank you and goodbye.';
    }
    // They may have been removed while talking.
    if (member.status !== 'joined' || !space.members.has(member.id)) throw new SpaceError('they are not in this space.');

    switch (name) {
      case 'plan_request':
        return this.makePlan(TOOLS.plan_request.input.parse(input).request, turn, say);
      case 'start_plan':
        return this.startPlan();
      case 'answer_task': {
        const { task: code, answer, note, minutes } = TOOLS.answer_task.input.parse(input);
        const task = this.task(code);
        if (answer === 'yes' && !turn.wasChecked && ALREADY.test(turn.text)) {
          turn.wasChecked = true;
          throw new SpaceError('it sounds like they have already done it. If so, use finish_task. If they only mean that they will do it, call this again.');
        }
        const wasAsked = task.tries.some((t) => t.member === member.id);
        if (answer === 'yes' && task.holder === member.id && !note) {
          throw new SpaceError('they already said yes to this before. If they mean it has been done, use finish_task. Otherwise use just_talk.');
        }
        if (answer === 'no') {
          if (!wasAsked) return 'They were not asked to do this, so there is nothing to save.';
          hub.answer(space, task, member, 'no');
          return { content: `Saved. ${taskLine(hub, space, task)}`, say: "No problem, thanks for telling me. I'll sort it out." };
        } else if (wasAsked) hub.answer(space, task, member, 'yes', note, minutes);
        else hub.volunteer(space, task, member, note, minutes);
        const asker = task.requestedBy === member.id ? '' : ` I'll let ${hub.asker(space, task)} know.`;
        return { content: `Saved. ${taskLine(hub, space, task)}`, say: `Great, thank you!${asker} Anything else?` };
      }
      case 'arrived': {
        const task = this.task(TOOLS.arrived.input.parse(input).task);
        hub.arrived(space, task, member);
        return { content: `Saved. ${taskLine(hub, space, task)}`, say: `Thank you! I'll tell ${hub.asker(space, task)} you're there.` };
      }
      case 'finish_task': {
        const task = this.task(TOOLS.finish_task.input.parse(input).task);
        if (!HAPPENED.test(turn.text)) throw new SpaceError('they did not say that the work has happened, so nothing was saved. Choose another action: hang_up if that was all, otherwise just_talk.');
        if (!mayFinish(space, task, member)) throw new SpaceError('only the person doing this, or who asked for it, can say it is done.');
        hub.finish(space, task, member);
        return { content: `Saved. ${taskLine(hub, space, task)}`, say: `Great, "${toCaller(task.title, member)}" is done. Thank you! Anything else?` };
      }
      case 'ask_someone': {
        const { task: code, person } = TOOLS.ask_someone.input.parse(input);
        const task = this.task(code);
        this.needManager(task);
        const next = this.person(person);
        hub.askPerson(space, task, next);
        return { content: `Saved. ${taskLine(hub, space, task)}`, say: next.id === member.id ? "OK, it's on your list." : `OK, I'm asking ${next.name} now.` };
      }
      case 'cancel_task': {
        const task = this.task(TOOLS.cancel_task.input.parse(input).task);
        if (EVERYTHING.test(turn.text)) throw new SpaceError('only one task at a time can be dropped, and they have to say which one. Nothing was dropped. Use just_talk.');
        this.needManager(task);
        hub.cancel(space, task, member);
        return { content: `Saved. "${task.title}" was dropped.`, say: `OK, I took "${toCaller(task.title, member)}" off the list. Anything else?` };
      }
      default:
        throw new SpaceError(`there is no tool called ${name}.`);
    }
  }

  private async makePlan(summary: string, turn: Turn, say: (token: string) => void): Promise<Outcome> {
    const { hub, requests } = this.options;
    const { space, member } = this.here();
    // For a change, the conversation is safer than a summary: "not Jack, Bob" is easy to get wrong.
    const request = this.plan
      ? `${this.plan.request}\nHuddle: "${sayPlan(hub, space, member, this.plan.plan)}"\n${member.name}: "${turn.text}"`
      : `${summary}\n\n${member.name}: "${turn.text}"`;
    if (space.members.size < 2) throw new SpaceError('nobody else is in this space yet, so there is nobody to ask.');
    if (!turn.spoke) say('Let me see who can help. ');
    const waiting = setTimeout(() => {
      say('Just a second more. ');
    }, STILL_WORKING_MS);
    let plan: Plan;
    try {
      plan = await requests.plan(space, member, this.plan ? `${request}\n\nPlan what ${member.name} wants now. The newest words win over older ones.` : request);
    } finally {
      clearTimeout(waiting);
    }
    this.plan = null;
    if (plan.steps.length === 0) {
      return `Huddle found nobody here who can do that. ${plan.notSupported.join(' ')} Tell them, and ask if someone in the list should be asked anyway.`;
    }
    if (plan.repeat && !isOwner(space, member)) {
      return `This repeats, and only ${hub.owner(space).name} can set that up, on the Huddle page. Offer to ask someone just once.`;
    }
    // Cut off while planning: their next words are not a yes to something they never heard.
    this.plan = { plan, request, heardIn: turn.stop.signal.aborted ? null : this.turns };
    return { content: 'The plan was read out to them. It has NOT started: they have to say yes first.', say: sayPlan(hub, space, member, plan) };
  }

  private startPlan(): Outcome {
    const { hub } = this.options;
    const { space, member } = this.here();
    if (!this.plan) throw new SpaceError('there is no plan waiting. If it already started, look at the list of tasks.');
    const { plan, heardIn, request } = this.plan;
    if (heardIn === this.turns) return { content: 'NOT started: they have to answer first.', say: '' };
    if (heardIn === null) {
      this.plan.heardIn = this.turns;
      return { content: 'NOT started: they had not heard the plan, so it was read out to them.', say: sayPlan(hub, space, member, plan) };
    }
    if (plan.repeat) {
      hub.saveWorkflow(space, null, { name: plan.title, prompt: '', steps: plan.steps, repeat: plan.repeat });
      this.plan = null;
      return { content: `Saved as the workflow "${plan.title}". Huddle starts it by itself each time.`, say: "Done. I'll start it by myself each time." };
    }
    hub.log(space, 'request', `${member.name} asked by phone: ${plan.title}`, null, member.id);
    const id = hub.addPlan(space, plan, member, { start: true, ask: request.split('\n')[0] ?? '' });
    this.plan = null;
    const started = [...space.tasks.values()].filter((t) => t.plan.id === id);
    return { content: `Started.\n${started.map((t) => taskLine(hub, space, t)).join('\n')}`, say: sayStarted(hub, space, member, started) };
  }

  // ── What they mean ─────────────────────────────────────────

  private here(): Match {
    if (!this.match) throw new SpaceError('they have to choose a space first.');
    return this.match;
  }

  private needManager(task: Task): void {
    const { space, member } = this.here();
    if (mayManage(space, task, member)) return;
    const { hub } = this.options;
    throw new SpaceError(`only ${hub.asker(space, task)} or ${hub.owner(space).name} can change that.`);
  }

  private task(code: number): Task {
    const task = [...this.here().space.tasks.values()].find((t) => t.code === code);
    if (!task) throw new SpaceError(`there is no task ${String(code)} in the list.`);
    if (!isOpen(task)) throw new SpaceError(`task ${String(code)} is already finished.`);
    return task;
  }

  private person(name: string): Member {
    const wanted = name.trim().toLowerCase();
    const found = [...this.here().space.members.values()].find((m) => m.name.toLowerCase() === wanted);
    if (!found) throw new SpaceError(`there is nobody called ${name} in this space.`);
    return found;
  }
}

/** Read through a function, because the caller can interrupt while we wait. */
const wasCutOff = (signal: AbortSignal): boolean => signal.aborted;
