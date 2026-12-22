import { randomBytes, randomUUID } from 'node:crypto';
import type { SpacePhone } from './phone.js';
import type { Space, SpaceStore } from './store.js';
import { freeFrom, instantOf, isFree, localNow, toMinutes } from './time.js';
import type {
  EventType,
  Hours,
  InviteView,
  Member,
  Plan,
  PlanStep,
  Repeat,
  SpaceInfo,
  SpaceSummary,
  SpaceView,
  Task,
  Try,
  Workflow,
} from './types.js';

/** A mistake the person can fix. The message is shown to them. */
export class SpaceError extends Error {}

/** How long Huddle waits for an answer before it counts as silence. */
export const REPLY_MS = 15 * 60_000;
const INVITE_MS = 14 * 86_400_000;
/** How far back the world counts what someone did. */
const HELPED_MS = 30 * 86_400_000;
/** A workflow missed by more than this (the server was off) waits for its next day. */
const WORKFLOW_LATE_MINUTES = 30;
const FINISHED_SHOWN_MS = 24 * 60 * 60_000;
const MAX_PEOPLE = 60;
const MAX_OPEN_TASKS = 200;
/** In practice, answers that come by themselves take this long. */
const AUTOPLAY_ANSWER_MS = 5000;
/** How far away people in practice say they are. */
const AUTOPLAY_ETA_MS = 25_000;
const AUTOPLAY_DONE_MS = 8000;

export interface MemberInput {
  name: string;
  phone: string;
  relation: string;
  skills: string[];
  hours: Hours | null;
  timeZone: string;
  allowCalls: boolean;
  minutesAway?: number | null | undefined;
}

export interface SpaceHubOptions {
  store: SpaceStore;
  phone: SpacePhone;
  /** Where links in text messages point, e.g. "https://huddle.example". */
  publicUrl: string;
  /** The number people call and text. Shown to members of live spaces. */
  number?: string;
  now?: () => Date;
}

export interface Match {
  space: Space;
  member: Member;
}

/** What to reply to a text, or the sender's own words when they ask for something new. */
export type TextResult = { reply: string } | ({ request: string } & Match);

const OPEN = new Set<Task['status']>(['draft', 'waiting', 'asking', 'accepted', 'stuck']);
export const isOpen = (task: Task): boolean => OPEN.has(task.status);

/** Every space, its people and its tasks: who is asked, who said yes, what is done, and what comes next. */
export class SpaceHub {
  private readonly spaces = new Map<string, Space>();
  private readonly listeners = new Set<(spaceId: string) => void>();
  private readonly store: SpaceStore;
  private readonly phone: SpacePhone;
  private readonly publicUrl: string;
  private readonly number: string;
  private readonly now: () => Date;
  /** People talking with Huddle right now, and how to tell them something in that call. */
  private readonly onCall = new Map<string, (text: string) => void>();
  private nextCode = 1;

  constructor({ store, phone, publicUrl, number, now }: SpaceHubOptions) {
    this.store = store;
    this.phone = phone;
    this.publicUrl = publicUrl;
    this.number = number ?? '';
    this.now = now ?? (() => new Date());
    for (const space of store.load()) {
      this.spaces.set(space.info.id, space);
      for (const task of space.tasks.values()) this.nextCode = Math.max(this.nextCode, task.code + 1);
    }
  }

  /** Checks once a second for silence, due times, hours that start, and workflows. */
  start(): () => void {
    const timer = setInterval(() => {
      this.tick();
    }, 1000);
    return () => {
      clearInterval(timer);
    };
  }

  onChange(fn: (spaceId: string) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  // ── Spaces ─────────────────────────────────────────────────

  create(
    owner: { id: string; name: string },
    input: { name: string; timeZone: string; live: boolean; phone: string; demo?: boolean },
  ): Space {
    const info: SpaceInfo = {
      id: randomUUID(),
      name: input.name,
      ownerId: owner.id,
      createdAt: this.now().toISOString(),
      timeZone: input.timeZone,
      live: input.live,
      autopilot: false,
      demo: input.demo ?? false,
      autoplaySince: null,
    };
    const space: Space = { info, members: new Map(), tasks: new Map(), workflows: new Map() };
    this.spaces.set(info.id, space);
    this.store.saveInfo(info);
    this.saveMember(space, {
      id: randomUUID(),
      name: owner.name,
      phone: input.phone,
      relation: '',
      skills: [],
      hours: null,
      timeZone: input.timeZone,
      allowCalls: false,
      status: 'joined',
      joinedVia: 'owner',
      accountId: owner.id,
      invite: null,
      problem: null,
    });
    this.log(space, 'info', `${owner.name} made this space`);
    return space;
  }

  get(id: string): Space | undefined {
    return this.spaces.get(id);
  }

  /** The person this account is in this space, if they are in it. */
  memberOf(space: Space, accountId: string): Member | undefined {
    return [...space.members.values()].find((m) => m.accountId === accountId);
  }

  owner(space: Space): Member {
    const owner = this.memberOf(space, space.info.ownerId);
    if (!owner) throw new Error('space without its owner');
    return owner;
  }

  forAccount(accountId: string): SpaceSummary[] {
    const list: SpaceSummary[] = [];
    for (const space of this.spaces.values()) {
      const me = this.memberOf(space, accountId);
      if (!me) continue;
      const isOwner = space.info.ownerId === accountId;
      const open = [...space.tasks.values()].filter(isOpen);
      const needsMe = (t: Task): boolean =>
        (isOwner && (t.status === 'stuck' || t.status === 'draft')) || pendingTry(t)?.member === me.id || t.holder === me.id;
      list.push({
        id: space.info.id,
        name: space.info.name,
        demo: space.info.demo,
        live: space.info.live,
        isOwner,
        people: [...space.members.values()].filter((m) => m.status !== 'declined').map(({ id, name }) => ({ id, name })),
        open: open.length,
        needsYou: open.filter(needsMe).length,
      });
    }
    return list;
  }

  remove(space: Space): void {
    this.spaces.delete(space.info.id);
    this.store.removeSpace(space.info.id);
    this.changed(space);
  }

  rename(space: Space, name: string): void {
    space.info.name = name;
    this.saveInfo(space);
  }

  setAutopilot(space: Space, on: boolean): void {
    if (space.info.autopilot === on) return;
    space.info.autopilot = on;
    this.saveInfo(space);
    this.log(space, 'info', `Autonomous mode is ${on ? 'on' : 'off'}`);
    if (!on) return;
    for (const task of space.tasks.values()) if (task.status === 'stuck') this.advance(space, task);
  }

  setAutoplay(space: Space, on: boolean): void {
    if (on && space.info.live) throw new SpaceError('Real people answer for themselves in a live space.');
    space.info.autoplaySince = on ? this.now().toISOString() : null;
    this.saveInfo(space);
  }

  /** Live sends real texts and calls. Nothing agreed to in practice carries over. */
  setLive(space: Space, live: boolean): void {
    if (space.info.live === live) return;
    if (space.info.demo) throw new SpaceError('The demo only works in practice mode. Make your own space to reach real people.');
    for (const task of space.tasks.values()) if (isOpen(task)) this.drop(space, task, null);
    space.info.live = live;
    space.info.autoplaySince = null;
    this.saveInfo(space);
    this.log(space, 'info', live ? 'This space is live: texts and calls are real now' : 'Back to practice: nothing is sent');
    if (!live) return;
    for (const member of space.members.values()) {
      if (member.joinedVia === 'practice') Object.assign(member, { status: 'invited', joinedVia: null });
      if (member.status === 'invited') this.invite(space, member);
    }
  }

  // ── People ─────────────────────────────────────────────────

  addMember(space: Space, input: MemberInput): Member {
    if (space.info.demo) throw new SpaceError('The people in the demo are fixed. Make your own space to add yours.');
    return this.addPerson(space, input);
  }

  /** Also used to fill the demo. */
  addPerson(space: Space, input: MemberInput): Member {
    if (space.members.size >= MAX_PEOPLE) throw new SpaceError(`A space can have ${String(MAX_PEOPLE)} people.`);
    this.checkPhoneIsNew(space, input.phone, null);
    const member: Member = { ...input, id: randomUUID(), status: 'invited', joinedVia: null, accountId: null, invite: null, problem: null };
    this.invite(space, member);
    this.log(space, 'join', `${member.name} was invited`, null, member.id);
    return member;
  }

  /** Sends a new invitation. The old link stops working. */
  invite(space: Space, member: Member): void {
    if (member.status === 'joined') throw new SpaceError(`${member.name} has already joined.`);
    const token = randomBytes(18).toString('base64url');
    Object.assign(member, { status: 'invited', invite: { token, at: this.now().toISOString() }, problem: null });
    this.saveMember(space, member);
    const how = member.allowCalls ? 'text and call' : 'text';
    this.text(
      space,
      member,
      `Hi ${member.name}, ${this.owner(space).name} invited you to "${space.info.name}" on Huddle, to share everyday tasks. ` +
        `Huddle will ${how} you when something needs doing.\n` +
        `Reply YES to join, NO to say no, or fill in your details: ${this.publicUrl}/#/join/${token}`,
    );
  }

  updateMember(space: Space, member: Member, patch: Partial<MemberInput>, byAccount: string): void {
    if (patch.phone !== undefined) this.checkPhoneIsNew(space, patch.phone, member.id);
    if (space.info.live && member.accountId !== byAccount && member.status === 'joined') {
      if (patch.allowCalls && !member.allowCalls) {
        throw new SpaceError(`Only ${member.name} can allow calls. They can reply CALLS to any text from Huddle.`);
      }
      if (patch.phone && patch.phone !== member.phone) {
        throw new SpaceError(`${member.name} agreed with their old number. Remove them and invite the new number.`);
      }
    }
    const newNumber = patch.phone !== undefined && patch.phone !== '' && patch.phone !== member.phone;
    Object.assign(member, patch);
    this.saveMember(space, member);
    // Their new hours can mean someone can be asked now.
    this.retryWaiting(space);
    if (member.status === 'invited' && newNumber) this.invite(space, member);
  }

  removeMember(space: Space, member: Member): void {
    if (member.accountId === space.info.ownerId) throw new SpaceError('You made this space. Delete the space instead.');
    if (space.info.demo) throw new SpaceError('The people in the demo are fixed.');
    const only = [...space.workflows.values()].find((w) => w.steps.some((s) => s.people.length === 1 && s.people[0] === member.id));
    if (only) throw new SpaceError(`In the workflow "${only.name}", only ${member.name} is asked. Change it first.`);
    for (const workflow of space.workflows.values()) {
      for (const step of workflow.steps) step.people = step.people.filter((id) => id !== member.id);
      this.saveWorkflowItem(space, workflow);
    }
    space.members.delete(member.id);
    this.store.removeItem(space.info.id, 'member', member.id);
    this.log(space, 'join', `${member.name} was removed`);
    for (const task of space.tasks.values()) {
      if (!isOpen(task)) continue;
      if (task.holder === member.id || pendingTry(task)?.member === member.id) {
        task.holder = null;
        task.status = 'waiting';
      }
      task.people = task.people.filter((id) => id !== member.id);
      task.tries = task.tries.filter((t) => t.member !== member.id);
      this.saveTask(space, task);
    }
    this.retryWaiting(space);
  }

  findInvite(token: string): Match | null {
    for (const space of this.spaces.values()) {
      for (const member of space.members.values()) {
        if (member.invite?.token !== token || member.status !== 'invited') continue;
        return this.now().getTime() - Date.parse(member.invite.at) < INVITE_MS ? { space, member } : null;
      }
    }
    return null;
  }

  inviteView({ space, member }: Match): InviteView {
    const { name, relation, skills, hours, timeZone, allowCalls, phone } = member;
    return {
      space: space.info.name,
      inviter: this.owner(space).name,
      live: space.info.live,
      member: { name, relation, skills, hours, timeZone, allowCalls, phoneEnd: lastDigits(phone) },
    };
  }

  /** Someone opened their link, logged in, and filled in their own details. */
  joinWithAccount(token: string, accountId: string, details: Partial<MemberInput>): Space {
    const found = this.findInvite(token);
    if (!found) throw new SpaceError('This invitation has expired or was already used. Ask for a new one.');
    const { space, member } = found;
    const already = this.memberOf(space, accountId);
    if (already) {
      throw new SpaceError(`You are logged in as ${already.name}, who is already in this space. Log out to join as ${member.name}.`);
    }
    if (details.phone !== undefined) this.checkPhoneIsNew(space, details.phone, member.id);
    Object.assign(member, details, { accountId });
    this.joined(space, member, 'app');
    return space;
  }

  declineByToken(token: string): void {
    const found = this.findInvite(token);
    if (found) this.declineInvite(found.space, found.member);
  }

  /** `practice` is used when someone else plays this person. */
  joined(space: Space, member: Member, via: 'app' | 'text' | 'practice'): void {
    Object.assign(member, { status: 'joined', joinedVia: via, invite: null, problem: null });
    this.saveMember(space, member);
    this.log(space, 'join', `${member.name} joined`, null, member.id);
    this.retryWaiting(space);
  }

  declineInvite(space: Space, member: Member): void {
    Object.assign(member, { status: 'declined', invite: null });
    this.saveMember(space, member);
    this.log(space, 'no', `${member.name} said no to the invitation`, null, member.id);
  }

  private checkPhoneIsNew(space: Space, phone: string, except: string | null): void {
    if (!phone) return;
    const other = [...space.members.values()].find((m) => m.phone === phone && m.id !== except);
    if (other) throw new SpaceError(`${other.name} already has this phone number.`);
  }

  // ── Plans and workflows ────────────────────────────────────

  /** Problems in a plan written by the AI or by hand. Empty means it is fine. */
  planProblems(space: Space, plan: Pick<Plan, 'steps'>): string[] {
    const problems: string[] = [];
    if (plan.steps.length === 0) problems.push('There is nothing to do in this plan.');
    plan.steps.forEach((step, i) => {
      const unknown = step.people.filter((id) => !space.members.has(id));
      if (unknown.length > 0) problems.push(`Step ${String(i + 1)} names people who are not in this space: ${unknown.join(', ')}`);
      if (step.people.length === 0) problems.push(`Step ${String(i + 1)} ("${step.title}") has nobody to ask.`);
      if (step.after.some((a) => a < 0 || a >= i)) problems.push(`Step ${String(i + 1)} can only come after earlier steps.`);
    });
    return problems;
  }

  /** Turns a plan into tasks. They start now, or wait as a draft until someone approves. */
  addPlan(
    space: Space,
    plan: Pick<Plan, 'title' | 'steps'>,
    by: Member | null,
    options: { start: boolean; workflowId?: string; ask?: string },
  ): string {
    const [problem] = this.planProblems(space, plan);
    if (problem) throw new SpaceError(problem);
    if ([...space.tasks.values()].filter(isOpen).length + plan.steps.length > MAX_OPEN_TASKS) {
      throw new SpaceError('There are too many open tasks. Finish or drop some first.');
    }
    const at = this.now();
    const { date } = localNow(space.info.timeZone, at);
    const planId = randomUUID();
    const ids = plan.steps.map(() => randomUUID());
    const dueOf = (step: PlanStep): string | null => {
      if (!step.due) return null;
      const due = instantOf(space.info.timeZone, date, step.due.time, step.due.day);
      // A workflow started by hand in the evening can't be done by this morning.
      return options.workflowId && due <= at ? null : due.toISOString();
    };
    plan.steps.forEach((step, i) => {
      this.saveTask(space, {
        id: ids[i] ?? '',
        code: this.nextCode++,
        plan: { id: planId, title: plan.title, ...(options.ask ? { ask: options.ask.slice(0, 600) } : {}) },
        workflowId: options.workflowId ?? null,
        title: step.title,
        details: step.details,
        skill: step.skill,
        people: [...new Set(step.people)],
        after: step.after.map((a) => ids[a] ?? ''),
        due: dueOf(step),
        status: 'draft',
        holder: null,
        tries: [],
        problem: null,
        requestedBy: by?.id ?? null,
        createdAt: at.toISOString(),
        updatedAt: at.toISOString(),
        doneAt: null,
        doneBy: null,
        reminded: false,
      });
    });
    if (options.start) this.startPlan(space, planId);
    return planId;
  }

  startPlan(space: Space, planId: string): void {
    const tasks = this.planTasks(space, planId).filter((t) => t.status === 'draft');
    if (tasks.length === 0) throw new SpaceError('This plan has already started.');
    for (const task of tasks) task.status = 'waiting';
    for (const task of tasks) this.advance(space, task);
  }

  dropPlan(space: Space, planId: string): void {
    for (const task of this.planTasks(space, planId)) if (isOpen(task)) this.drop(space, task, null);
  }

  saveWorkflow(
    space: Space,
    id: string | null,
    input: { name: string; prompt: string; steps: PlanStep[]; repeat: Repeat | null },
  ): Workflow {
    const [problem] = this.planProblems(space, input);
    if (problem) throw new SpaceError(problem);
    if (id && !space.workflows.has(id)) throw new SpaceError('This workflow was deleted.');
    const { date, day, minutes } = localNow(space.info.timeZone, this.now());
    const passed = input.repeat !== null && input.repeat.days.includes(day) && toMinutes(input.repeat.time) < minutes;
    // Saved after today's time: the first run is next time.
    const workflow: Workflow = { ...input, id: id ?? randomUUID(), enabled: true, lastRun: passed ? date : null };
    this.saveWorkflowItem(space, workflow);
    this.log(space, 'workflow', `The workflow "${workflow.name}" was ${id ? 'changed' : 'made'}`);
    return workflow;
  }

  setWorkflow(space: Space, id: string, enabled: boolean): void {
    const workflow = this.workflow(space, id);
    workflow.enabled = enabled;
    this.saveWorkflowItem(space, workflow);
  }

  deleteWorkflow(space: Space, id: string): void {
    const workflow = this.workflow(space, id);
    space.workflows.delete(id);
    this.store.removeItem(space.info.id, 'workflow', id);
    this.log(space, 'workflow', `The workflow "${workflow.name}" was deleted`);
  }

  /** Saving a workflow was the approval, so its tasks start right away. */
  runWorkflow(space: Space, id: string): void {
    const workflow = this.workflow(space, id);
    for (const task of space.tasks.values()) {
      if (task.workflowId === id && isOpen(task)) this.drop(space, task, `"${task.title}" from last time was never marked as done`);
    }
    this.log(space, 'workflow', `The workflow "${workflow.name}" started`);
    this.addPlan(space, { title: workflow.name, steps: workflow.steps }, null, { start: true, workflowId: id });
  }

  private workflow(space: Space, id: string): Workflow {
    const workflow = space.workflows.get(id);
    if (!workflow) throw new SpaceError('This workflow was deleted.');
    return workflow;
  }

  // ── Tasks ──────────────────────────────────────────────────

  /** Asks the next person, if it is this task's turn and someone can be asked now. */
  private advance(space: Space, task: Task): void {
    if (task.status !== 'waiting' && task.status !== 'stuck') return;
    const earlier = this.earlierOpen(space, task);
    if (earlier) {
      this.park(space, task, 'waiting', `After "${earlier.title}"`);
      return;
    }

    const left = this.candidates(space, task);
    if (left.length === 0) {
      if (this.park(space, task, 'stuck', whyStuck(space, task))) {
        this.log(space, 'problem', `Nobody can do "${task.title}" yet`, task);
        this.tellRequester(space, task, `Nobody could do "${task.title}".`, ' Open Huddle to choose someone.');
        this.escalate(space, task);
      }
      return;
    }

    const at = this.now();
    const joined = left.filter((m) => m.status === 'joined');
    const ready = joined.find((m) => isFree(m.hours, m.timeZone, at));
    if (ready) {
      this.ask(space, task, ready);
      return;
    }
    const next = joined
      .flatMap((member) => {
        const from = freeFrom(member.hours, member.timeZone, at);
        return from ? [{ member, from }] : [];
      })
      .sort((a, b) => a.from.getTime() - b.from.getTime())[0];
    if (next && task.due && next.from > new Date(task.due)) {
      this.park(space, task, 'stuck', `Nobody is free before it is due. ${next.member.name} is first, from ${this.clock(space, next.from)}`);
    } else if (next) {
      this.park(space, task, 'waiting', `Huddle asks ${next.member.name} at ${this.clock(space, next.from)}, when their hours start`);
    } else if (joined.length < left.length) {
      const names = left.filter((m) => m.status === 'invited').map((m) => m.name);
      this.park(space, task, 'waiting', `Waiting for ${names.join(' or ')} to join`);
    } else {
      this.park(space, task, 'stuck', `${left.map((m) => m.name).join(' and ')} gave no hours when they can help`);
    }
  }

  /** Someone takes a task without being asked. */
  volunteer(space: Space, task: Task, member: Member, note = '', minutes = 0): void {
    if (!isOpen(task) || task.status === 'draft') throw new SpaceError('This task is not open.');
    if (this.earlierOpen(space, task)) throw new SpaceError('An earlier task has to be done first.');
    if (task.holder === member.id) return;
    if (task.holder) throw new SpaceError(`${space.members.get(task.holder)?.name ?? 'Someone else'} is already doing this.`);
    this.release(space, task, 'it is taken care of');
    task.tries = task.tries.filter((t) => t.member !== member.id);
    if (!task.people.includes(member.id)) task.people.push(member.id);
    task.tries.push({ member: member.id, at: this.now().toISOString(), channel: 'call', answer: 'yes' });
    this.accept(space, task, member, note, minutes);
  }

  /** People who were not asked yet, best first. */
  private candidates(space: Space, task: Task): Member[] {
    const tried = new Set(task.tries.map((t) => t.member));
    const listed = task.people
      .flatMap((id) => space.members.get(id) ?? [])
      .filter((m) => !tried.has(m.id) && m.status !== 'declined');
    const skill = task.skill.trim().toLowerCase();
    if (listed.length > 0 || !space.info.autopilot || !skill) return listed;
    // Autonomous mode: anyone else who said they can do this kind of thing.
    return [...space.members.values()].filter(
      (m) =>
        m.status === 'joined' &&
        m.id !== task.requestedBy &&
        !tried.has(m.id) &&
        m.skills.some((s) => s.toLowerCase().includes(skill) || skill.includes(s.toLowerCase())),
    );
  }

  private earlierOpen(space: Space, task: Task): Task | undefined {
    return task.after.map((id) => space.tasks.get(id)).find((t) => t !== undefined && isOpen(t));
  }

  private retryWaiting(space: Space): void {
    for (const task of space.tasks.values()) if (task.status === 'waiting') this.advance(space, task);
  }

  /** Someone chose who to ask next, even outside their hours. */
  askPerson(space: Space, task: Task, member: Member): void {
    if (!isOpen(task) || task.status === 'draft') throw new SpaceError('This task is not open.');
    if (member.status !== 'joined') throw new SpaceError(`${member.name} hasn’t joined yet.`);
    if (this.earlierOpen(space, task)) throw new SpaceError('An earlier task has to be done first.');
    if (task.holder === member.id) throw new SpaceError(`${member.name} is already doing this.`);
    if (pendingTry(task)?.member === member.id) throw new SpaceError(`${member.name} was already asked.`);
    this.release(space, task, 'it is taken care of');
    task.tries = task.tries.filter((t) => t.member !== member.id);
    if (!task.people.includes(member.id)) task.people.push(member.id);
    this.ask(space, task, member);
  }

  private ask(space: Space, task: Task, member: Member): void {
    const at = this.now().toISOString();
    if (member.id === task.requestedBy) {
      // They gave it to themselves, so there is nothing to ask.
      task.tries.push({ member: member.id, at, channel: 'app', answer: 'yes' });
      this.accept(space, task, member);
      return;
    }
    const channel = member.phone === '' ? 'app' : member.allowCalls ? 'call' : 'text';
    const attempt: Try = { member: member.id, at, channel, answer: null };
    task.tries.push(attempt);
    Object.assign(task, { status: 'asking', holder: null, problem: null });
    this.saveTask(space, task);
    this.log(space, 'ask', `Asked ${member.name}: ${task.title}`, task, member.id);

    if (channel !== 'call') {
      this.askByText(space, task, member, attempt);
      return;
    }
    this.store.addMessage(space.info.id, { memberId: member.id, at, from: 'huddle', channel, text: this.question(space, task) });
    if (!space.info.live) return;
    this.phone.call(member.phone, { space: space.info.id, task: task.id, member: member.id }).catch((err: unknown) => {
      this.log(space, 'problem', `Couldn't call ${member.name}: ${messageOf(err)}`, task, member.id);
      this.callMissed(space, task, member.id);
    });
  }

  private askByText(space: Space, task: Task, member: Member, attempt: Try): void {
    this.text(space, member, this.question(space, task), () => {
      this.noAnswer(space, task, attempt, 'failed');
    });
  }

  /** They didn't answer the call, or hung up without choosing: the same question goes by text. */
  callMissed(space: Space, task: Task, memberId: string): void {
    const attempt = pendingTry(task);
    const member = space.members.get(memberId);
    if (attempt?.member !== memberId || attempt.channel !== 'call' || !member) return;
    attempt.channel = 'text';
    this.saveTask(space, task);
    this.askByText(space, task, member, attempt);
  }

  private question(space: Space, task: Task): string {
    const details = task.details ? `\n${task.details}` : '';
    const code = String(task.code);
    return `${this.asker(space, task)} asks: can you do this${this.by(space, task)}?\n${task.title}${details}\nReply YES ${code} or NO ${code}`;
  }

  /** The question as it is said on the phone. */
  spokenQuestion(space: Space, task: Task, member: Member): string {
    const details = task.details ? ` ${task.details.replace(/[.!?]$/, '')}.` : '';
    const by = task.due ? ` by ${this.spokenClock(space, new Date(task.due))}` : '';
    return `Hi ${member.name}, it's Huddle, calling for ${this.asker(space, task)}. ${task.title}${by}.${details} Can you do it?`;
  }

  /** Who a task is for: the person who asked, or the space when a workflow did. */
  asker(space: Space, task: Task): string {
    return space.members.get(task.requestedBy ?? '')?.name ?? space.info.name;
  }

  private by(space: Space, task: Task): string {
    return task.due ? ` by ${this.clock(space, new Date(task.due))}` : '';
  }

  /** `note` is what they added to a yes, e.g. "after 6". The person who asked hears it too. */
  answer(space: Space, task: Task, member: Member, answer: 'yes' | 'no' | 'silence', note = '', minutes = 0): void {
    const own = task.tries.findLast((t) => t.member === member.id);
    if (!own) throw new SpaceError(`${member.name} was not asked to do this.`);
    if (!isOpen(task)) throw new SpaceError('This task is already finished.');
    const isAsked = pendingTry(task) === own;

    if (answer === 'silence') {
      if (isAsked) this.noAnswer(space, task, own, 'silence');
      return;
    }
    if (answer === 'yes') {
      if (task.holder === member.id) return;
      if (task.holder) throw new SpaceError(`${space.members.get(task.holder)?.name ?? 'Someone else'} is already doing this. Thank you!`);
      // They answered late, and someone else was being asked.
      if (!isAsked) this.release(space, task, 'it is taken care of');
      own.answer = 'yes';
      this.accept(space, task, member, note, minutes);
      return;
    }
    const had = task.holder === member.id;
    own.answer = 'no';
    if (!had && !isAsked) {
      this.saveTask(space, task);
      return;
    }
    Object.assign(task, { holder: null, status: 'waiting' });
    this.log(space, 'no', `${member.name} ${had ? 'can no longer do' : "can't do"} "${task.title}"`, task, member.id);
    this.advance(space, task);
  }

  /** `minutes` is when they said they would get there, if they did. */
  private accept(space: Space, task: Task, member: Member, note = '', minutes = 0): void {
    const eta = minutes > 0 ? new Date(this.now().getTime() + minutes * 60_000).toISOString() : null;
    Object.assign(task, { status: 'accepted', holder: member.id, problem: null, eta, arrivedAt: null });
    this.saveTask(space, task);
    const when = minutes > 0 ? ` They'll be there in about ${String(minutes)} minutes.` : '';
    const added = (note ? ` They said: ${note}` : '') + when;
    this.log(space, 'yes', `${member.name} is doing "${task.title}".${added}`.replace(/\.$/, ''), task, member.id);
    if (task.requestedBy && task.requestedBy !== member.id) {
      this.tellRequester(space, task, `${member.name} said yes to "${task.title}".${added}`);
    }
  }

  private noAnswer(space: Space, task: Task, attempt: Try, answer: 'silence' | 'failed'): void {
    if (pendingTry(task) !== attempt) return;
    attempt.answer = answer;
    task.status = 'waiting';
    const name = space.members.get(attempt.member)?.name ?? 'Someone';
    const text = answer === 'silence' ? `${name} didn't answer about "${task.title}"` : `Huddle couldn't reach ${name}`;
    this.log(space, 'no', text, task, attempt.member);
    this.advance(space, task);
  }

  /** The person doing it says they got there. */
  arrived(space: Space, task: Task, member: Member): void {
    if (task.status !== 'accepted' || task.holder !== member.id) throw new SpaceError('Only the person doing this can say they are there.');
    if (task.arrivedAt) return;
    task.arrivedAt = this.now().toISOString();
    this.saveTask(space, task);
    this.log(space, 'here', `${member.name} got there for "${task.title}"`, task, member.id);
    if (task.requestedBy && task.requestedBy !== member.id) this.tellRequester(space, task, `${member.name} is there now.`);
  }

  /** Nobody can do it: the owner hears about it too, so a person decides. */
  private escalate(space: Space, task: Task): void {
    const owner = this.owner(space);
    if (task.requestedBy === owner.id) return;
    this.text(space, owner, `Nobody could do "${task.title}" for ${this.asker(space, task)}. Open Huddle to choose someone.`);
  }

  finish(space: Space, task: Task, by: Member): void {
    if (task.status === 'done') return;
    if (!isOpen(task) || task.status === 'draft') throw new SpaceError('This task is not open.');
    if (task.holder !== by.id) this.release(space, task, 'it is done');
    Object.assign(task, { status: 'done', doneAt: this.now().toISOString(), doneBy: by.id, holder: by.id, problem: null });
    this.saveTask(space, task);
    this.log(space, 'done', `${by.name} marked "${task.title}" as done`, task, by.id);
    this.retryWaiting(space);
    if (task.requestedBy !== by.id && this.planTasks(space, task.plan.id).every((t) => !isOpen(t))) {
      this.tellRequester(space, task, `All done: ${task.plan.title}. ${by.name} finished the last part.`);
    }
  }

  cancel(space: Space, task: Task, by: Member): void {
    if (!isOpen(task)) throw new SpaceError('This task is already finished.');
    this.drop(space, task, `${by.name} dropped "${task.title}"`);
    this.retryWaiting(space);
  }

  private drop(space: Space, task: Task, why: string | null): void {
    this.release(space, task, 'the plan changed');
    Object.assign(task, { status: 'cancelled', problem: null });
    this.saveTask(space, task);
    if (why) this.log(space, 'info', why, task);
  }

  /** Whoever has it, or was just asked, hears that they don't have to do it. */
  private release(space: Space, task: Task, why: string): void {
    const pending = pendingTry(task);
    const member = space.members.get(task.holder ?? pending?.member ?? '');
    if (pending) pending.answer = 'silence';
    task.holder = null;
    if (member && member.id !== task.requestedBy) this.text(space, member, `No need to do "${task.title}" any more: ${why}. Thank you!`);
  }

  /** Returns true if this changed the status. */
  private park(space: Space, task: Task, status: 'waiting' | 'stuck', problem: string): boolean {
    if (task.status === status && task.problem === problem) return false;
    const isNew = task.status !== status;
    Object.assign(task, { status, problem });
    this.saveTask(space, task);
    return isNew;
  }

  /** Said in their call if they are talking with Huddle right now, otherwise sent by text. */
  private tellRequester(space: Space, task: Task, text: string, onlyInText = ''): void {
    const member = space.members.get(task.requestedBy ?? '') ?? this.owner(space);
    const tell = this.onCall.get(member.id);
    if (tell) tell(text);
    else this.text(space, member, text + onlyInText);
  }

  private planTasks(space: Space, planId: string): Task[] {
    return [...space.tasks.values()].filter((t) => t.plan.id === planId);
  }

  // ── Time ───────────────────────────────────────────────────

  tick(): void {
    const at = this.now();
    for (const space of this.spaces.values()) {
      for (const task of [...space.tasks.values()]) {
        if (!isOpen(task)) continue;
        if (task.status === 'waiting') this.advance(space, task);
        const pending = pendingTry(task);
        if (pending && at.getTime() - Date.parse(pending.at) > REPLY_MS) this.noAnswer(space, task, pending, 'silence');
        if (task.status === 'accepted' && !task.reminded && task.due && at >= new Date(task.due)) this.remind(space, task);
        this.autoplay(space, task, at);
      }
      for (const workflow of [...space.workflows.values()]) this.startIfDue(space, workflow, at);
    }
  }

  private remind(space: Space, task: Task): void {
    const member = space.members.get(task.holder ?? '');
    task.reminded = true;
    this.saveTask(space, task);
    if (member) this.text(space, member, `Is "${task.title}" done? Reply DONE ${String(task.code)} when it is.`);
  }

  private startIfDue(space: Space, workflow: Workflow, at: Date): void {
    if (!workflow.enabled || !workflow.repeat) return;
    const { date, day, minutes } = localNow(space.info.timeZone, at);
    const late = minutes - toMinutes(workflow.repeat.time);
    if (!workflow.repeat.days.includes(day) || workflow.lastRun === date || late < 0 || late > WORKFLOW_LATE_MINUTES) return;
    workflow.lastRun = date;
    this.saveWorkflowItem(space, workflow);
    try {
      this.runWorkflow(space, workflow.id);
    } catch (err) {
      this.log(space, 'problem', `"${workflow.name}" could not start: ${messageOf(err)}`);
    }
  }

  /** Practice only: people answer by themselves. Every fourth task gets a no, to show what happens then. */
  private autoplay(space: Space, task: Task, at: Date): void {
    const { live, autoplaySince } = space.info;
    if (live || !autoplaySince || task.createdAt <= autoplaySince) return;
    const waited = at.getTime() - Date.parse(task.updatedAt);
    const actor = space.members.get(pendingTry(task)?.member ?? task.holder ?? '');
    // People with their own login answer for themselves.
    if (actor?.accountId !== null) return;
    const say = (text: string): void => {
      this.store.addMessage(space.info.id, { memberId: actor.id, at: at.toISOString(), from: 'member', channel: 'call', text });
    };
    if (task.status === 'asking' && waited > AUTOPLAY_ANSWER_MS) {
      const no = task.code % 4 === 0 && task.tries.length === 1;
      say(no ? "Sorry, I'm at work until six, I can't." : "Yes, I can. I'll be there in about 25 seconds.");
      this.answer(space, task, actor, no ? 'no' : 'yes', '', no ? 0 : AUTOPLAY_ETA_MS / 60_000);
    } else if (task.status === 'accepted' && !task.arrivedAt && task.eta && at >= new Date(task.eta)) {
      say("I'm here now.");
      this.arrived(space, task, actor);
    } else if (task.status === 'accepted' && (task.arrivedAt || !task.eta) && waited > AUTOPLAY_DONE_MS) {
      this.finish(space, task, actor);
    }
  }

  // ── Calls ──────────────────────────────────────────────────

  /** Who is calling from this number, in every live space they are in. */
  callers(phone: string): Match[] {
    const matches: Match[] = [];
    for (const space of this.spaces.values()) {
      if (!space.info.live || !phone) continue;
      for (const member of space.members.values()) {
        if (member.phone === phone && member.status !== 'declined') matches.push({ space, member });
      }
    }
    return matches;
  }

  /** Someone is on the phone with Huddle. Call the result when they hang up. */
  startCall(space: Space, member: Member, tell: (text: string) => void): () => void {
    this.onCall.set(member.id, tell);
    this.log(space, 'info', `${member.name} is talking with Huddle`, null, member.id);
    return () => {
      if (this.onCall.get(member.id) !== tell) return;
      this.onCall.delete(member.id);
      this.changed(space);
    };
  }

  /** Kept so the page can show the call as it happens. Only the owner and the caller can read it. */
  saidOnCall(space: Space, member: Member, from: 'huddle' | 'member', text: string): void {
    this.store.addMessage(space.info.id, { memberId: member.id, at: this.now().toISOString(), from, channel: 'call', text });
    this.changed(space);
  }

  // ── Messages ───────────────────────────────────────────────

  /** Saves the message, and really sends it when the space is live. */
  text(space: Space, member: Member, text: string, onFail?: () => void): void {
    const channel = member.phone ? 'text' : 'app';
    this.store.addMessage(space.info.id, { memberId: member.id, at: this.now().toISOString(), from: 'huddle', channel, text });
    this.changed(space);
    if (!space.info.live || !member.phone) return;
    this.phone.text(member.phone, text).catch((err: unknown) => {
      if (!space.members.has(member.id)) return;
      member.problem = `The last text didn’t go out: ${messageOf(err)}`;
      this.saveMember(space, member);
      onFail?.();
    });
  }

  /** A text from someone's phone. */
  incoming(phone: string, body: string): TextResult {
    const matches: Match[] = [];
    for (const space of this.spaces.values()) {
      if (!space.info.live) continue;
      for (const member of space.members.values()) if (phone && member.phone === phone) matches.push({ space, member });
    }
    return this.handleText(matches, body, 'text');
  }

  /** The owner plays this person's phone in a practice space. */
  practiceText(space: Space, member: Member, body: string): TextResult {
    if (space.info.live) throw new SpaceError('Real people answer for themselves in a live space.');
    const result = this.handleText([{ space, member }], body, 'practice');
    if ('reply' in result && result.reply) this.text(space, member, result.reply);
    return result;
  }

  private handleText(matches: Match[], body: string, via: 'text' | 'practice'): TextResult {
    const text = body.trim().slice(0, 1000);
    if (matches.length === 0) return { reply: 'This number is not in a Huddle space yet. Ask someone to invite you.' };
    for (const { space, member } of matches) {
      this.store.addMessage(space.info.id, { memberId: member.id, at: this.now().toISOString(), from: 'member', channel: 'text', text });
      this.changed(space);
    }

    const allowCalls = (allow: boolean): void => {
      for (const { space, member } of matches) {
        member.allowCalls = allow;
        this.saveMember(space, member);
      }
    };
    if (/^(stop|stopall|unsubscribe|end|quit)$/i.test(text)) {
      allowCalls(false); // Twilio stops the texts itself.
      return { reply: '' };
    }
    if (/^calls$/i.test(text)) {
      allowCalls(true);
      return { reply: 'OK, Huddle can call you now.' };
    }

    const joined = matches.filter(({ member }) => member.status === 'joined');
    const command = /^(yes|y|ok|okay|sure|no|n|nope|done|finished|here|arrived|i'?m here)\b[\s#.,!]*(\d+)?[\s.!]*$/i.exec(text);
    if (!command) {
      const [from] = joined;
      return from ? { request: text, ...from } : { reply: 'Reply YES to join, or NO to say no.' };
    }
    const word = (command[1] ?? '').toLowerCase();
    const kind = word.startsWith('n') ? 'no' : word === 'done' || word === 'finished' ? 'done' : /here|arrived/.test(word) ? 'here' : 'yes';
    const code = command[2] ? Number(command[2]) : null;
    const isMeant = (task: Task, member: Member): boolean => {
      if (!isOpen(task)) return false;
      if (code !== null) return task.code === code;
      return kind === 'done' || kind === 'here' ? task.holder === member.id : pendingTry(task)?.member === member.id;
    };
    const theirs = joined.flatMap(({ space, member }) =>
      [...space.tasks.values()].filter((t) => isMeant(t, member)).map((task) => ({ space, member, task })),
    );

    const [only] = theirs;
    if (!only) return { reply: kind === 'here' ? "There's nothing open for you with Huddle right now." : this.answerInvite(matches, code === null ? kind : 'done', via) };
    if (theirs.length > 1) {
      const list = theirs.map(({ task }) => `${word.toUpperCase()} ${String(task.code)}: ${task.title}`).join('\n');
      return { reply: `Which one? Reply with its number:\n${list}` };
    }
    const { space, member, task } = only;
    try {
      if (kind === 'done') {
        if (!task.tries.some((t) => t.member === member.id)) throw new SpaceError('You were not asked to do this.');
        this.finish(space, task, member);
        return { reply: 'Great, thank you!' };
      }
      if (kind === 'here') {
        this.arrived(space, task, member);
        return { reply: `Thanks, I told ${this.asker(space, task)}. Reply DONE ${String(task.code)} when it's finished.` };
      }
      this.answer(space, task, member, kind);
      return { reply: kind === 'yes' ? `Thank you! Reply DONE ${String(task.code)} when it's finished.` : 'No problem, thanks for telling us.' };
    } catch (err) {
      if (err instanceof SpaceError) return { reply: err.message };
      throw err;
    }
  }

  private answerInvite(matches: Match[], kind: 'yes' | 'no' | 'done', via: 'text' | 'practice'): string {
    const invited = matches.find(({ member }) => member.status === 'invited');
    if (invited && kind === 'yes') {
      this.joined(invited.space, invited.member, via);
      return `Welcome to "${invited.space.info.name}"! When you need something, call or text this number.`;
    }
    if (invited && kind === 'no') {
      this.declineInvite(invited.space, invited.member);
      return "OK, you won't get any more texts about this.";
    }
    return "There's nothing open for you with Huddle right now.";
  }

  // ── What the page shows ────────────────────────────────────

  view(space: Space, me: Member): SpaceView {
    const at = this.now();
    const { ownerId, autoplaySince, ...info } = space.info;
    const isOwner = me.accountId === ownerId;
    const isShown = (t: Task): boolean =>
      isOpen(t) || (t.status === 'done' && at.getTime() - Date.parse(t.doneAt ?? t.updatedAt) < FINISHED_SHOWN_MS);
    const finished = [...space.tasks.values()].filter((t) => t.status === 'done' && at.getTime() - Date.parse(t.doneAt ?? t.updatedAt) < HELPED_MS);
    return {
      ...info,
      autoplay: autoplaySince !== null,
      number: info.live ? this.number : '',
      onCall: [...space.members.keys()].filter((id) => this.onCall.has(id)),
      me: me.id,
      isOwner,
      members: [...space.members.values()].map(({ phone, accountId, invite, ...m }) => {
        const available = m.status === 'joined' && isFree(m.hours, m.timeZone, at);
        return {
          ...m,
          problem: isOwner ? m.problem : null,
          phoneEnd: lastDigits(phone),
          hasLogin: accountId !== null,
          isOwner: accountId === ownerId,
          available,
          helped: finished.filter((t) => t.doneBy === m.id).length,
          availableFrom: available || m.status !== 'joined' ? null : (freeFrom(m.hours, m.timeZone, at)?.toISOString() ?? null),
          inviteToken: isOwner ? (invite?.token ?? null) : null,
        };
      }),
      tasks: [...space.tasks.values()].filter(isShown).map((t) => ({ ...t, late: isOpen(t) && t.due !== null && new Date(t.due) < at })),
      workflows: [...space.workflows.values()],
      events: this.store.events(info.id, 60),
      messages: this.store.messages(info.id, 300).filter((m) => isOwner || m.memberId === me.id),
    };
  }

  /** "6 PM", "tomorrow at 11 AM" or "Saturday at 9:30 AM", the way people say it. */
  spokenClock(space: Space, at: Date): string {
    const { timeZone } = space.info;
    const now = this.now();
    const time = new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit' }).format(at).replace(':00', '');
    const { date } = localNow(timeZone, at);
    if (date === localNow(timeZone, now).date) return time;
    if (date === localNow(timeZone, new Date(now.getTime() + 86_400_000)).date) return `tomorrow at ${time}`;
    if (date === localNow(timeZone, new Date(now.getTime() - 86_400_000)).date) return `yesterday at ${time}`;
    const isNear = Math.abs(at.getTime() - now.getTime()) < 6 * 86_400_000;
    const day = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'long', ...(isNear ? {} : { month: 'long', day: 'numeric' }) }).format(at);
    return `${day} at ${time}`;
  }

  private clock(space: Space, at: Date): string {
    const { timeZone } = space.info;
    const there = localNow(timeZone, at);
    if (there.date === localNow(timeZone, this.now()).date) return there.time;
    return `${new Intl.DateTimeFormat('en', { timeZone, weekday: 'short' }).format(at)} ${there.time}`;
  }

  log(space: Space, type: EventType, text: string, task: Task | null = null, memberId: string | null = null): void {
    this.store.addEvent(space.info.id, this.now().toISOString(), type, text, task?.id ?? null, memberId);
    this.changed(space);
  }

  private saveInfo(space: Space): void {
    this.store.saveInfo(space.info);
    this.changed(space);
  }

  private saveMember(space: Space, member: Member): void {
    space.members.set(member.id, member);
    this.store.saveItem(space.info.id, 'member', member);
    this.changed(space);
  }

  private saveTask(space: Space, task: Task): void {
    task.updatedAt = this.now().toISOString();
    space.tasks.set(task.id, task);
    this.store.saveItem(space.info.id, 'task', task);
    this.changed(space);
  }

  private saveWorkflowItem(space: Space, workflow: Workflow): void {
    space.workflows.set(workflow.id, workflow);
    this.store.saveItem(space.info.id, 'workflow', workflow);
    this.changed(space);
  }

  private changed(space: Space): void {
    for (const fn of this.listeners) fn(space.info.id);
  }
}

/** The person being asked right now, if any. */
export function pendingTry(task: Task): Try | undefined {
  const last = task.tries.at(-1);
  if (task.status !== 'asking') return undefined;
  return last?.answer === null ? last : undefined;
}

export const isOwner = (space: Space, member: Member): boolean => member.accountId === space.info.ownerId;

/** Dropping a task, or choosing someone else for it. */
export const mayManage = (space: Space, task: Task, member: Member): boolean => isOwner(space, member) || task.requestedBy === member.id;

export const mayFinish = (space: Space, task: Task, member: Member): boolean =>
  mayManage(space, task, member) || task.tries.some((t) => t.member === member.id);

function whyStuck(space: Space, task: Task): string {
  if (task.tries.length === 0) return 'Nobody in the plan can be asked';
  const words = { yes: 'stopped', no: 'said no', silence: "didn't answer", failed: "couldn't be reached" };
  return task.tries.map((t) => `${space.members.get(t.member)?.name ?? 'Someone'} ${words[t.answer ?? 'silence']}`).join(', ');
}

const lastDigits = (phone: string): string | null => (phone ? phone.slice(-4) : null);
const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));
