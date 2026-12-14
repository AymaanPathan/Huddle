import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import type { CareEngine } from '../care/engine.js';
import { planProblems, withoutContact } from '../care/plan.js';
import type { PlanStore } from '../care/planStore.js';
import { findContact } from '../family/family.js';
import type { Contact, Family } from '../family/family.js';
import { ContactInputSchema, FamilyError, ParentInputSchema } from '../family/familyStore.js';
import type { FamilyStore } from '../family/familyStore.js';
import type { Timeline } from '../timeline.js';

interface Dependencies {
  family: Family;
  familyStore: FamilyStore;
  engine: CareEngine;
  plans: PlanStore;
  timeline: Timeline;
}

/** The parent's details and everyone who helps: added and changed on the web page. */
export function createCircleRouter({ family, familyStore, engine, plans, timeline }: Dependencies): Router {
  const router = Router();

  /** Runs a change. Mistakes the family can fix come back as a message. */
  const change = (res: Response, run: () => object): void => {
    try {
      res.json(run());
    } catch (err) {
      if (err instanceof z.ZodError) res.status(400).json({ error: err.issues[0]?.message ?? 'Please check the details.' });
      else if (err instanceof FamilyError) res.status(409).json({ error: err.message });
      else {
        console.error('Could not save the family:', err);
        res.status(500).json({ error: "Huddle couldn't save this. Please try again." });
      }
    }
  };
  const note = (req: Request, what: string, about?: Contact): void => {
    const { author } = z.object({ author: z.string().catch('') }).catch({ author: '' }).parse(req.body);
    const who = findContact(family, author)?.name ?? 'Someone';
    timeline.record('family', `${who} ${what}`, null, about ? { contacts: [about.id] } : {});
  };
  const body = (req: Request): unknown => (req.body as { details?: unknown } | undefined)?.details;

  router.put('/parent', (req, res) => {
    change(res, () => {
      const isNew = !family.parent.name;
      familyStore.saveParent(ParentInputSchema.parse(body(req)));
      note(req, isNew ? `set up Huddle for ${family.parent.address}` : `changed ${family.parent.address}'s details`);
      return { ok: true };
    });
  });

  router.post('/people', (req, res) => {
    change(res, () => {
      if (!family.parent.name) throw new FamilyError('Add your parent first.');
      const contact = familyStore.addContact(ContactInputSchema.parse(body(req)));
      note(req, `added ${contact.name} to the circle`, contact);
      return { id: contact.id };
    });
  });

  router.put('/people/:id', (req, res) => {
    change(res, () => {
      const contact = familyStore.updateContact(req.params.id, ContactInputSchema.parse(body(req)));
      note(req, `changed ${contact.name}'s details`, contact);
      return { id: contact.id };
    });
  });

  router.delete('/people/:id', (req, res) => {
    change(res, () => {
      const contact = family.contacts.find((c) => c.id === req.params.id);
      if (!contact) throw new FamilyError('This person is no longer in the circle.');
      if (engine.live()) throw new FamilyError('Huddle is calling the family right now. Try again when that is over.');
      if (family.contacts.length === 1) throw new FamilyError(`${contact.name} is the only one who can help. Add someone else first.`);

      // A plan that still mentioned them would stop working as a whole, so it changes first.
      const saved = plans.latest();
      if (saved) {
        const plan = withoutContact(saved.plan, contact.id);
        if (planProblems(plan, family).length > 0) {
          throw new FamilyError(`In an emergency, Huddle only calls ${contact.name}. Add someone else to that workflow first.`);
        }
        if (JSON.stringify(plan) !== JSON.stringify(saved.plan)) plans.save(plan, saved.author, `(${contact.name} left the circle)`);
      }
      note(req, `removed ${contact.name} from the circle`);
      familyStore.removeContact(contact.id);
      return { ok: true };
    });
  });

  return router;
}
