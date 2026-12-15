import { existsSync, readFileSync } from 'node:fs';
import { z } from 'zod';

// The person a circle looks after, and everyone who helps them. These details
// are private: they live in the database, never in the repository.

const Phone = z.union([z.literal(''), z.string().regex(/^\+[1-9]\d{7,14}$/, 'use +country format, e.g. +919876543210')]);
const TimeZone = z.string().refine((zone) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}, 'unknown time zone');

const required = (message: string) => z.string().trim().min(1, message).max(80, 'That is too long.');
const optional = z.string().trim().max(300, 'That is too long.').default('');
const Language = z.enum(['hi', 'en']);

/** What a helper is good for. */
export const SKILLS = ['health', 'money', 'urgent', 'rides', 'errands'] as const;
export type Skill = (typeof SKILLS)[number];

export const ContactSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  name: required('Add their name.'),
  relation: required('Say who they are, e.g. daughter or neighbour.'),
  city: required('Say where they live.'),
  timeZone: TimeZone,
  phone: Phone,
  language: Language.default('en'),
  skills: z.array(z.enum(SKILLS)).default([]),
  /** Their job in the circle, in their family's words, e.g. "Brings medicines, drives to the doctor". */
  job: z.string().trim().max(200, 'That is too long.').default(''),
});

export const ParentSchema = z.object({
  name: required("Add your parent's name."),
  /** How the AI addresses the parent, e.g. "Ramesh-ji". */
  address: required('Say what Huddle should call them, e.g. Ramesh-ji.'),
  city: required('Say which city they live in.'),
  timeZone: TimeZone,
  phone: Phone,
  /** The language a call starts in. */
  language: Language.default('hi'),
  /** Street address, for sending someone there. */
  home: optional,
  spareKey: optional,
  medicines: z
    .array(z.object({ name: required('Every medicine needs a name.'), usedFor: z.string().trim().max(80, 'That is too long.') }))
    .max(30, 'That is too many medicines.')
    .default([]),
  pharmacy: optional,
  payment: optional,
});

export const FamilySchema = z.object({ parent: ParentSchema, contacts: z.array(ContactSchema) });

export type Contact = z.infer<typeof ContactSchema>;
export type Family = z.infer<typeof FamilySchema>;

/** A family file from before circles existed. */
export function loadFamily(path: string): Family {
  if (!existsSync(path)) throw new Error(`${path} not found.`);
  const parsed = FamilySchema.safeParse(JSON.parse(readFileSync(path, 'utf8')));
  if (!parsed.success) throw new Error(`${path} has mistakes:\n${z.prettifyError(parsed.error)}`);
  return parsed.data;
}

/** Before the family has filled anything in. An empty name means "not set up yet". */
export function emptyFamily(): Family {
  return {
    parent: {
      name: '',
      address: '',
      city: '',
      timeZone: 'Asia/Kolkata',
      phone: '',
      language: 'hi',
      home: '',
      spareKey: '',
      medicines: [],
      pharmacy: '',
      payment: '',
    },
    contacts: [],
  };
}

/** Setup problems worth showing at startup. */
export function familyWarnings(family: Family): string[] {
  if (!family.parent.name) return ['Nobody to look after yet. Add them on the family page.'];
  const people = [{ name: `${family.parent.address} (parent)`, phone: family.parent.phone }, ...family.contacts];
  const warnings = people.filter((p) => !p.phone).map((p) => `${p.name} has no phone number, so Huddle can't call them.`);
  const seen = new Map<string, string>();
  for (const { name, phone } of people) {
    const other = phone ? seen.get(phone) : undefined;
    if (other) warnings.push(`${name} and ${other} have the same phone number. One phone can't be on both calls.`);
    if (phone) seen.set(phone, name);
  }
  return warnings;
}

export function findContact(family: Family, idOrName: string): Contact | undefined {
  const wanted = normalise(idOrName);
  if (!wanted) return undefined;
  return (
    family.contacts.find((c) => normalise(c.id) === wanted || normalise(c.name) === wanted) ??
    family.contacts.find((c) => normalise(c.relation) === wanted)
  );
}

export function normalise(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '').replace(/ji$/, '');
}

/** "Priya", "Priya and Rahul", "Priya, Rahul and Mehta-ji" */
export function nameList(contacts: readonly { name: string }[]): string {
  return new Intl.ListFormat('en-GB', { type: 'conjunction' }).format(contacts.map((c) => c.name));
}
