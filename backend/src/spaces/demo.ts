import type { MemberInput, SpaceHub } from './hub.js';
import type { Space } from './store.js';
import type { Member, PlanStep } from './types.js';

// The ready-made space for trying Huddle: fixed people who all ask and all help, with tasks in every state.
// Nothing is ever sent.

const PEOPLE = [
  { name: 'Dad', relation: 'Father, lives alone', skills: ['cooking', 'gardening'], allowCalls: true, minutesAway: 0 },
  { name: 'Jack', relation: 'Brother', skills: ['driving', 'computers'], allowCalls: false, minutesAway: 25 },
  { name: 'Daniel', relation: 'Friend', skills: ['repairs', 'driving'], allowCalls: false, minutesAway: 12 },
  { name: 'Bob', relation: 'Uncle', skills: ['driving', 'shopping'], allowCalls: true, minutesAway: 15 },
  { name: 'Rosa', relation: 'Neighbour', skills: ['shopping', 'pets', 'has a spare key'], allowCalls: true, minutesAway: 2 },
] as const;

type Name = (typeof PEOPLE)[number]['name'];

const step = (title: string, people: string[], more: Partial<PlanStep> = {}): PlanStep => ({
  title,
  people,
  details: '',
  skill: '',
  due: null,
  after: [],
  ...more,
});

export function createDemo(hub: SpaceHub, owner: { id: string; name: string }, timeZone: string): Space {
  const space = hub.create(owner, { name: 'Demo family', timeZone, live: false, phone: '', demo: true });
  const me = hub.owner(space);
  const people = new Map<Name, Member>();
  PEOPLE.forEach((person, i) => {
    const input: MemberInput = { ...person, skills: [...person.skills], hours: null, timeZone, phone: `+1202555010${String(i + 1)}` };
    const member = hub.addPerson(space, input);
    hub.joined(space, member, 'practice');
    people.set(person.name, member);
  });
  const who = (name: Name): Member => {
    const member = people.get(name);
    if (!member) throw new Error(`no ${name} in the demo`);
    return member;
  };
  const id = (name: Name): string => who(name).id;
  const start = (title: string, steps: PlanStep[], by: Member = me): void => {
    hub.addPlan(space, { title, steps }, by, { start: true });
  };
  const task = (title: string) => {
    const found = [...space.tasks.values()].find((t) => t.title === title);
    if (!found) throw new Error(`no task "${title}" in the demo`);
    return found;
  };

  const finished: [title: string, by: Name, asked: Name][] = [
    ["Water Dad's plants", 'Rosa', 'Dad'],
    ["Feed Jack's cat", 'Rosa', 'Jack'],
    ["Collect Dad's prescription", 'Rosa', 'Dad'],
    ["Return Rosa's library books", 'Bob', 'Rosa'],
    ["Pick up Daniel's parcel", 'Bob', 'Daniel'],
    ["Change Rosa's hallway bulb", 'Daniel', 'Rosa'],
  ];
  for (const [title, name, asked] of finished) {
    start(title, [step(title, [id(name)])], who(asked));
    hub.answer(space, task(title), who(name), 'yes');
    hub.finish(space, task(title), who(name));
  }

  start('Dentist visit', [
    step('Drive Dad to the dentist', [id('Bob'), id('Jack')], { skill: 'driving', details: 'Riverside Dental, 12 Mill Road', due: { day: 1, time: '11:00' } }),
    step('Buy soft food for Dad', [id('Rosa'), id('Bob')], { skill: 'shopping', due: { day: 1, time: '18:00' }, after: [0] }),
  ]);
  hub.answer(space, task('Drive Dad to the dentist'), who('Bob'), 'yes');

  const tap = step("Fix Rosa's kitchen tap", [id('Daniel')], { skill: 'repairs', details: 'It drips all night. Tools are under the sink.' });
  start('Kitchen tap', [tap], who('Rosa'));

  start('Printer', [step("Set up Bob's new printer", [id('Jack')], { skill: 'computers' })], who('Bob'));
  hub.answer(space, task("Set up Bob's new printer"), who('Jack'), 'no');

  hub.saveWorkflow(space, null, {
    name: "Dad's weekly shop",
    prompt:
      'Every Saturday at 9:00 ask Dad to write a shopping list, or Rosa if he can’t. Then ask Bob to buy the groceries, or Rosa if he can’t, and at the same time ask Jack to collect the prescription, or Daniel. When both are done, ask Rosa to put everything away.',
    steps: [
      step('Write the shopping list', [id('Dad'), id('Rosa')], { due: { day: 0, time: '10:00' } }),
      step('Buy the groceries', [id('Bob'), id('Rosa')], { skill: 'shopping', due: { day: 0, time: '13:00' }, after: [0] }),
      step('Collect the prescription', [id('Jack'), id('Daniel')], { skill: 'driving', due: { day: 0, time: '13:00' }, after: [0] }),
      step('Put everything away', [id('Rosa'), id('Jack')], { skill: 'has a spare key', due: { day: 0, time: '16:00' }, after: [1, 2] }),
    ],
    repeat: { days: [6], time: '09:00' },
  });
  hub.saveWorkflow(space, null, {
    name: 'Bins out',
    prompt: 'Every Tuesday at 19:00 ask Rosa to put the bins out. If she can’t, ask Jack.',
    steps: [step("Put Dad's bins out", [id('Rosa'), id('Jack')], { due: { day: 0, time: '21:00' } })],
    repeat: { days: [2], time: '19:00' },
  });
  hub.setAutoplay(space, true);
  return space;
}
