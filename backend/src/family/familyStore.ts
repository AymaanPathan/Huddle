import { z } from 'zod';
import { ContactSchema, FamilySchema, normalise, ParentSchema } from './family.js';
import type { Contact, Family } from './family.js';

/** Digits after the country code. A wrong number is only noticed in an emergency, so catch it here. */
const DIGITS: Record<string, number> = { '+91': 10, '+1': 10 };

/** A number as people type it. Blank keeps the one already saved, because the page never sees full numbers. */
const PhoneInput = z.string().transform((typed, ctx) => {
  const phone = typed.replace(/[\s().-]/g, '').replace(/^00/, '+');
  const country = Object.keys(DIGITS).find((code) => phone.startsWith(code));
  const isRightLength = !country || phone.length === country.length + (DIGITS[country] ?? 0);
  if (phone && !/^\+[1-9]\d{7,14}$/.test(phone)) {
    ctx.addIssue('Write the phone number with its country code, like +91 98765 43210.');
  } else if (!isRightLength) {
    ctx.addIssue(`A ${country} number has ${String(DIGITS[country])} digits after ${country}. Please check it.`);
  }
  return phone;
});

export const ParentInputSchema = ParentSchema.extend({ phone: PhoneInput });
export const ContactInputSchema = ContactSchema.omit({ id: true }).extend({ phone: PhoneInput });
export type ParentInput = z.infer<typeof ParentInputSchema>;
export type ContactInput = z.infer<typeof ContactInputSchema>;

/** A mistake the family can fix. The message is shown to them. */
export class FamilyError extends Error {}

/**
 * One circle's people, editable while Huddle runs. `family` is always the same
 * object, so a change here is used by the very next call.
 */
export class FamilyStore {
  constructor(
    readonly family: Family,
    /** Saves every change. Null keeps changes in memory (tests). */
    private readonly persist: ((family: Family) => void) | null,
    /** Phone numbers already used as the parent of another circle. Calls are matched to circles by them. */
    private readonly otherParents: () => string[] = () => [],
  ) {}

  saveParent(input: ParentInput): void {
    const phone = this.phoneFor(null, input.phone, this.family.parent.phone);
    if (phone && this.otherParents().includes(phone)) {
      throw new FamilyError('Another circle already looks after the person with this number. Huddle tells circles apart by it.');
    }
    this.save({ ...this.family, parent: { ...input, phone } });
  }

  addContact(input: ContactInput): Contact {
    this.checkName(null, input.name);
    const contact: Contact = { ...input, id: this.newId(input.name), phone: this.phoneFor('', input.phone, '') };
    this.save({ ...this.family, contacts: [...this.family.contacts, contact] });
    return contact;
  }

  updateContact(id: string, input: ContactInput): Contact {
    const before = this.family.contacts.find((c) => c.id === id);
    if (!before) throw new FamilyError('This person is no longer in the circle.');
    this.checkName(id, input.name);
    const contact: Contact = { ...input, id, phone: this.phoneFor(id, input.phone, before.phone) };
    this.save({ ...this.family, contacts: this.family.contacts.map((c) => (c.id === id ? contact : c)) });
    return contact;
  }

  removeContact(id: string): void {
    this.save({ ...this.family, contacts: this.family.contacts.filter((c) => c.id !== id) });
  }

  private save(next: Family): void {
    const family = FamilySchema.parse(next);
    this.persist?.(family);
    Object.assign(this.family, family);
  }

  /** `id` is null for the parent. One phone can't be on both sides of a call. */
  private phoneFor(id: string | null, typed: string, saved: string): string {
    if (!typed || typed === saved) return saved;
    const { parent, contacts } = this.family;
    const owner = id !== null && parent.phone === typed ? parent.address : contacts.find((c) => c.id !== id && c.phone === typed)?.name;
    if (owner) throw new FamilyError(`${owner} already has this phone number.`);
    return typed;
  }

  /** Huddle finds people by name on calls, so two people can't share one. */
  private checkName(id: string | null, name: string): void {
    const taken = this.family.contacts.some((c) => c.id !== id && normalise(c.name) === normalise(name));
    if (taken) throw new FamilyError(`There is already a ${name} in the circle. Add a surname or nickname to tell them apart.`);
  }

  private newId(name: string): string {
    const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'person';
    const taken = new Set(this.family.contacts.map((c) => c.id));
    let id = base;
    for (let n = 2; taken.has(id); n++) id = `${base}-${String(n)}`;
    return id;
  }
}
