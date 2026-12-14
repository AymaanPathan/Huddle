import { useState } from 'react';
import { addPerson, removePerson, saveParent, savePerson } from '../lib/api';
import type { ContactInput, ParentInput } from '../lib/types';

// Not valid ids, so they can never clash with a person's.
export const PARENT = '+parent';
export const NEW = '+new';

/** Details that are typed in but not saved, and who is open. Survives a look at another section. */
export interface Circle {
  selected: string;
  select: (key: string) => void;
  parent: ParentInput | null;
  people: Partial<Record<string, ContactInput>>;
  editParent: (details: ParentInput | null) => void;
  editPerson: (key: string, details: ContactInput | null) => void;
  saveParent: (details: ParentInput) => Promise<boolean>;
  savePerson: (key: string, details: ContactInput) => Promise<boolean>;
  remove: (id: string) => Promise<boolean>;
  hasUnsaved: boolean;
  isSaving: boolean;
  error: string | null;
}

export function useCircle(author: string, refresh: () => Promise<void>): Circle {
  const [selected, setSelected] = useState(PARENT);
  const [parent, setParent] = useState<ParentInput | null>(null);
  const [people, setPeople] = useState<Circle['people']>({});
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const editPerson = (key: string, details: ContactInput | null): void => {
    setError(null);
    setPeople((drafts) => {
      const others = Object.fromEntries(Object.entries(drafts).filter(([other]) => other !== key));
      return details ? { ...others, [key]: details } : others;
    });
  };

  const run = async (change: () => Promise<void>): Promise<boolean> => {
    setIsSaving(true);
    setError(null);
    try {
      await change();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  return {
    selected,
    select: (key) => {
      setError(null);
      setSelected(key);
    },
    parent,
    people,
    editParent: (details) => {
      setError(null);
      setParent(details);
    },
    editPerson,
    saveParent: (details) =>
      run(async () => {
        await saveParent(author, details);
        await refresh();
        setParent(null);
      }),
    savePerson: (key, details) =>
      run(async () => {
        const { id } = key === NEW ? await addPerson(author, details) : await savePerson(author, key, details);
        await refresh();
        editPerson(key, null);
        // Unless they opened someone else while it was saving.
        setSelected((now) => (now === key ? id : now));
      }),
    remove: (id) =>
      run(async () => {
        await removePerson(author, id);
        setSelected(PARENT);
        await refresh();
        editPerson(id, null);
      }),
    hasUnsaved: parent !== null || Object.keys(people).length > 0,
    isSaving,
    error,
  };
}
