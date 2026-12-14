import { Moon, PhoneOff, Plus } from 'lucide-react';
import { motion } from 'motion/react';
import type { CSSProperties } from 'react';
import type { DashboardContact, Overview } from '../lib/types';
import { SKILLS } from './skills';
import { NEW, PARENT } from './useCircle';
import type { Circle } from './useCircle';

const initial = (name: string): string => name.trim().charAt(0).toUpperCase() || '?';

function state(person: DashboardContact): { id: 'ready' | 'asleep' | 'missing'; label: string | null } {
  if (!person.phone) return { id: 'missing', label: 'No phone number' };
  return person.quietNow ? { id: 'asleep', label: 'Night there' } : { id: 'ready', label: null };
}

/** The parent in the middle, like a lamp, and everyone who can help around them. */
export function Orbit({ overview, circle }: { overview: Overview; circle: Circle }) {
  const { parent, contacts } = overview;
  const places = contacts.length + 1;
  const at = (i: number): CSSProperties => {
    const angle = (i / places) * 2 * Math.PI - Math.PI / 2;
    return { left: `${50 + 35 * Math.cos(angle)}%`, top: `${46 + 35 * Math.sin(angle)}%` };
  };

  return (
    <div className="orbit" data-crowded={places > 7 || undefined}>
      <div className="orbit-light" aria-hidden="true" />
      <div className="orbit-ring" aria-hidden="true" />
      <button
        type="button"
        className="orbit-parent"
        aria-pressed={circle.selected === PARENT}
        onClick={() => {
          circle.select(PARENT);
        }}
      >
        <span className="face">{initial(parent.address)}</span>
        <strong>{parent.address || 'Your parent'}</strong>
        {circle.parent && <em className="unsaved">Not saved</em>}
      </button>

      {contacts.map((person, i) => {
        const { id, label } = state(person);
        return (
          <motion.button
            key={person.id}
            type="button"
            className="orbit-person"
            style={at(i)}
            data-state={id}
            aria-pressed={circle.selected === person.id}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            onClick={() => {
              circle.select(person.id);
            }}
          >
            <span className="face">
              {initial(person.name)}
              {id !== 'ready' && <i aria-hidden="true">{id === 'asleep' ? <Moon size={12} /> : <PhoneOff size={12} />}</i>}
            </span>
            <strong>{person.name}</strong>
            <span className="orbit-who">{label ?? person.relation}</span>
            <span className="orbit-skills">
              {SKILLS.filter((s) => person.skills.includes(s.id)).map(({ id: skill, label: helpsWith, icon: Icon }) => (
                <Icon key={skill} size={14} strokeWidth={1.8} aria-label={helpsWith} />
              ))}
            </span>
            {circle.people[person.id] && <em className="unsaved">Not saved</em>}
          </motion.button>
        );
      })}

      {parent.name && (
        <button
          type="button"
          className="orbit-person orbit-new"
          style={at(contacts.length)}
          aria-pressed={circle.selected === NEW}
          onClick={() => {
            circle.select(NEW);
          }}
        >
          <span className="face">
            <Plus size={22} aria-hidden="true" />
          </span>
          <strong>Add someone</strong>
        </button>
      )}
    </div>
  );
}
