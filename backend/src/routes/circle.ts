import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { planProblems, withoutContact } from '../care/plan.js';
import type { Circle } from '../circles/hub.js';
import { findContact } from '../family/family.js';
import type { Contact } from '../family/family.js';
import { ContactInputSchema, FamilyError, ParentInputSchema } from '../family/familyStore.js';
import { WorkflowError } from '../care/workflows.js';
import { accountOf } from '../accounts/auth.js';

/** Runs a change. Mistakes the family can fix come back as a message. */
export function change(res: Response, run: () => object): void {
  try {
    res.json(run());
  } catch (err) {
    if (err instanceof z.ZodError) res.status(400).json({ error: err.issues[0]?.message ?? 'Please check the details.' });
    else if (err instanceof FamilyError || err instanceof WorkflowError) res.status(409).json({ error: err.message });
    else {
      console.error('Could not save:', err);
      res.status(500).json({ error: "Huddle couldn't save this. Please try again." });
    }
  }
}

/** The signed-in person, if they are also in the circle (so "me" in a workflow means them). */
export function authorOf(circle: Circle, res: Response): Contact | null {
  return findContact(circle.family, accountOf(res).name) ?? null;
}

/** The person a circle looks after, and everyone who helps. */
export function createPeopleRouter(circleOf: (req: Request) => Circle): Router {
  const router = Router({ mergeParams: true });

  const note = (circle: Circle, res: Response, what: string, about?: Contact): void => {
    const who = accountOf(res).name;
    circle.timeline.record('family', `${who} ${what}`, null, about ? { contacts: [about.id] } : {});
  };
  const details = (req: Request): unknown => (req.body as { details?: unknown } | undefined)?.details;

  router.put('/parent', (req, res) => {
    const circle = circleOf(req);
    change(res, () => {
      const isNew = !circle.family.parent.name;
      circle.familyStore.saveParent(ParentInputSchema.parse(details(req)));
      note(circle, res, isNew ? `started looking after ${circle.family.parent.address}` : `changed ${circle.family.parent.address}'s details`);
      return { ok: true };
    });
  });

  router.post('/people', (req, res) => {
    const circle = circleOf(req);
    change(res, () => {
      if (!circle.family.parent.name) throw new FamilyError('Fill in who this circle looks after first.');
      const contact = circle.familyStore.addContact(ContactInputSchema.parse(details(req)));
      note(circle, res, `added ${contact.name}`, contact);
      return { id: contact.id };
    });
  });

  router.put('/people/:id', (req: Request<{ id: string }>, res) => {
    const circle = circleOf(req);
    change(res, () => {
      const contact = circle.familyStore.updateContact(req.params.id, ContactInputSchema.parse(details(req)));
      note(circle, res, `changed ${contact.name}'s details`, contact);
      return { id: contact.id };
    });
  });

  router.delete('/people/:id', (req: Request<{ id: string }>, res) => {
    const circle = circleOf(req);
    change(res, () => {
      const contact = circle.family.contacts.find((c) => c.id === req.params.id);
      if (!contact) throw new FamilyError('This person is no longer in the circle.');
      if (circle.engine.live()) throw new FamilyError('Huddle is calling the family right now. Try again when that is over.');
      // A workflow that would ring nobody in an emergency must be changed first.
      for (const workflow of circle.workflows.list()) {
        if (planProblems(withoutContact(workflow.plan, contact.id), circle.family).length > 0) {
          throw new FamilyError(`In “${workflow.name}”, only ${contact.name} is called. Add someone else to that workflow first.`);
        }
      }
      circle.workflows.removeContact(contact.id);
      note(circle, res, `removed ${contact.name}`);
      circle.familyStore.removeContact(contact.id);
      return { ok: true };
    });
  });

  return router;
}
