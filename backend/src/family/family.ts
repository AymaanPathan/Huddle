import { existsSync, readFileSync } from 'node:fs';
import { z } from 'zod';

// Phone numbers are private, so the real file (data/family.json) is never
// committed. Copy family.example.json to create it.

const Phone = z.union([z.literal(''), z.string().regex(/^\+[1-9]\d{7,14}$/, 'use +country format, e.g. +919876543210')]);
const TimeZone = z.string().refine((zone) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}, 'unknown time zone');

const ContactSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string().min(1),
  relation: z.string().min(1),
  city: z.string().min(1),
  timeZone: TimeZone,
  phone: Phone,
});

const FamilySchema = z.object({
  parent: z.object({
    name: z.string().min(1),
    /** How the AI addresses the parent, e.g. "Ramesh-ji". */
    address: z.string().min(1),
    city: z.string().min(1),
    timeZone: TimeZone,
    phone: Phone,
  }),
  contacts: z.array(ContactSchema).min(1),
});

export type Contact = z.infer<typeof ContactSchema>;
export type Family = z.infer<typeof FamilySchema>;

export function loadFamily(path = 'data/family.json'): Family {
  if (!existsSync(path)) {
    throw new Error(`${path} not found. Copy family.example.json to ${path} and fill in the phone numbers.`);
  }
  const parsed = FamilySchema.safeParse(JSON.parse(readFileSync(path, 'utf8')));
  if (!parsed.success) throw new Error(`${path} has mistakes:\n${z.prettifyError(parsed.error)}`);
  return parsed.data;
}

/** Setup problems worth showing at startup. */
export function familyWarnings(family: Family): string[] {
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

function normalise(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '').replace(/ji$/, '');
}

/** "Priya", "Priya and Rahul", "Priya, Rahul and Mehta-ji" */
export function nameList(contacts: readonly { name: string }[]): string {
  return new Intl.ListFormat('en-GB', { type: 'conjunction' }).format(contacts.map((c) => c.name));
}
