import type { Model } from '../street/Actor.tsx';
import type { MemberView } from './data';

// Picks one of the five real bodies for each person, from what their relation and name say.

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

/** Picks a body for each person once, with as few repeats as possible. Keeps earlier choices in `taken`. */
export function chooseModels(members: MemberView[], taken: Map<string, Model>): void {
  const women: Model[] = ['mia', 'pharmacist'];
  const men: Model[] = ['marcus', 'kenji', 'dad'];
  const used = new Map<Model, number>();
  for (const model of taken.values()) used.set(model, (used.get(model) ?? 0) + 1);
  const least = (pool: Model[]) => [...pool].sort((a, b) => (used.get(a) ?? 0) - (used.get(b) ?? 0))[0] ?? 'marcus';
  members.forEach((member, i) => {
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
