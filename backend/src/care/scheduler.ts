import type { Contact, Family } from '../family/family.js';
import type { Timeline } from '../timeline.js';
import type { CareEngine } from './engine.js';
import type { HuddleStore } from './huddles.js';
import type { Rule } from './plan.js';
import { localTime } from './time.js';
import type { WorkflowStore } from './workflows.js';

/** A call to the parent that Huddle starts. Twilio reports how it ended. */
export interface ParentCall {
  attempt: number;
  /** The timed run this call belongs to, if any. */
  run?: string;
}

export interface SchedulerPhone {
  callParent(call: ParentCall): Promise<string>;
  sms(contact: Contact, text: string): Promise<void>;
}

interface Dependencies {
  family: Family;
  workflows: WorkflowStore;
  engine: CareEngine;
  timeline: Timeline;
  huddles: HuddleStore;
  phone: SchedulerPhone;
}

interface Run {
  id: string;
  rule: Rule;
  attempt: number;
  startedAt: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Runs the timed workflows: check-in calls and medicine reminders, at the
 * times the family chose, in the parent's time zone.
 */
export class Scheduler {
  /** Runs already started, so one minute never starts the same call twice. */
  private readonly started = new Set<string>();
  private readonly runs = new Map<string, Run>();
  private readonly retries = new Set<NodeJS.Timeout>();

  constructor(
    private readonly s: Dependencies,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Call often (every few seconds is fine). Starts whatever is due this minute. */
  tick(): void {
    const { family, workflows } = this.s;
    if (!family.parent.phone) return;
    const at = this.now();
    const local = localTime(family.parent.timeZone, at);
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: family.parent.timeZone }).format(at);

    for (const workflow of workflows.list()) {
      if (!workflow.enabled) continue;
      for (const [index, rule] of workflow.plan.rules.entries()) {
        const { trigger, times, forDays } = rule.when;
        if (trigger !== 'check_in' && trigger !== 'medicine_reminder') continue;
        if (!times.includes(local.text)) continue;
        if (rule.check.days === 'weekdays' && local.isWeekend) continue;
        if (rule.check.days === 'weekends' && !local.isWeekend) continue;
        if (forDays !== null && at.getTime() - Date.parse(workflow.createdAt) > forDays * DAY_MS) continue;
        const key = `${workflow.id}/${String(index)}/${today}/${local.text}`;
        if (this.started.has(key)) continue;
        this.started.add(key);
        this.start(workflow, rule);
      }
    }
  }

  /** What the parent hears first when they pick up a timed call. */
  greeting(runId: string, language: 'hi' | 'en'): string | null {
    const run = this.runs.get(runId);
    if (!run) return null;
    const name = this.s.family.parent.address;
    const what = run.rule.do.say ?? '';
    if (run.rule.when.trigger === 'medicine_reminder') {
      return language === 'hi'
        ? `नमस्ते ${name}, मैं Huddle हूँ। आपकी ${what} लेने का समय हो गया है। क्या आपने ले ली?`
        : `Hello ${name}, this is Huddle. It's time for your ${what}. Have you taken it?`;
    }
    return language === 'hi'
      ? `नमस्ते ${name}, मैं Huddle हूँ। आपका हाल पूछने के लिए call किया। आप कैसे हैं?`
      : `Hello ${name}, this is Huddle, calling to see how you are. How are you today?`;
  }

  /** Twilio says how a timed call ended. "completed" means he picked up. */
  ended(runId: string, callStatus: string): void {
    const run = this.runs.get(runId);
    if (!run) return;
    const { family, timeline } = this.s;
    const name = family.parent.address;

    if (callStatus === 'completed') {
      this.runs.delete(runId);
      this.s.huddles.update(runId, { status: 'done' });
      timeline.record('resolved', `${name} answered`, runId);
      this.sendUpdate(run);
      return;
    }

    timeline.record('unanswered', `${name} didn't answer (try ${String(run.attempt)} of ${String(run.rule.check.tries)})`, runId);
    if (run.attempt < run.rule.check.tries) {
      run.attempt++;
      const retry = setTimeout(() => {
        this.retries.delete(retry);
        this.call(run);
      }, run.rule.check.minutesBetweenTries * 60_000);
      this.retries.add(retry);
      return;
    }
    this.runs.delete(runId);
    this.nobodyAnswered(run);
  }

  stop(): void {
    for (const retry of this.retries) clearTimeout(retry);
    this.retries.clear();
  }

  private start(workflow: { id: string; name: string }, rule: Rule): void {
    const isReminder = rule.when.trigger === 'medicine_reminder';
    const name = this.s.family.parent.address;
    const summary = isReminder ? `Reminder call to ${name}: ${rule.do.say ?? 'medicine'}` : `Check-in call to ${name}`;
    const huddle = this.s.huddles.open({
      type: isReminder ? 'reminder' : 'check_in',
      urgency: 'today',
      summary,
      summaryHindi: summary,
      item: rule.do.say,
      due: null,
      status: 'finding',
      owner: null,
      helpers: [],
      callSid: null,
      workflow: { id: workflow.id, name: workflow.name },
    });
    const run: Run = { id: huddle.id, rule, attempt: 1, startedAt: huddle.createdAt };
    this.runs.set(run.id, run);
    this.call(run);
  }

  private call(run: Run): void {
    const { family, timeline, phone } = this.s;
    timeline.record('call', `Calling ${family.parent.address} (try ${String(run.attempt)} of ${String(run.rule.check.tries)})`, run.id);
    phone.callParent({ attempt: run.attempt, run: run.id }).catch((err: unknown) => {
      timeline.record('problem', `Couldn't call ${family.parent.address}: ${err instanceof Error ? err.message : String(err)}`, run.id);
      this.ended(run.id, 'failed');
    });
  }

  private nobodyAnswered(run: Run): void {
    const { family, timeline, huddles, engine } = this.s;
    const name = family.parent.address;
    const tries = run.rule.check.tries;
    const missed = `${name} didn't answer ${String(tries)} ${tries === 1 ? 'call' : 'calls'}.`;
    huddles.update(run.id, { status: 'done' });

    switch (run.rule.do.ifNoAnswer) {
      case 'start_emergency':
        timeline.record('unanswered', `${missed} Starting the emergency workflow`, run.id);
        engine.parentUnreachable(missed, `${name} ने Huddle के ${String(tries)} calls नहीं उठाए।`);
        return;
      case 'text': {
        const ids = run.rule.do.text;
        const people = ids.length > 0 ? family.contacts.filter((c) => ids.includes(c.id)) : family.contacts;
        timeline.record('unanswered', `${missed} Texting the family`, run.id);
        this.text(run.id, people, `Huddle: ${missed} Please call ${name} on ${family.parent.phone}.`);
        return;
      }
      case 'nothing':
        timeline.record('unanswered', missed, run.id);
    }
  }

  /** After he picks up: a short update for whoever asked for one. */
  private sendUpdate(run: Run): void {
    const ids = run.rule.do.textUpdateAfterCall;
    if (ids.length === 0) return;
    const { family, timeline } = this.s;
    const heard = timeline.situationsSince(run.startedAt)[0]?.data.summary;
    const text = `Huddle: ${family.parent.address} answered the ${run.rule.when.trigger === 'check_in' ? 'check-in' : 'reminder'} call.${heard ? ` ${heard}` : ''}`;
    this.text(run.id, family.contacts.filter((c) => ids.includes(c.id)), text);
  }

  private text(runId: string, people: Contact[], text: string): void {
    for (const person of people) {
      if (!person.phone) continue;
      this.s.phone.sms(person, text).then(
        () => {
          this.s.timeline.record('sms', `To ${person.name}: ${text}`, runId, { contacts: [person.id] });
        },
        (err: unknown) => {
          this.s.timeline.record('problem', `Couldn't text ${person.name}: ${err instanceof Error ? err.message : String(err)}`, runId);
        },
      );
    }
  }
}
