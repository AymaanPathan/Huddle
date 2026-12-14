import { useState } from 'react';
import type { Overview } from '../lib/types';
import { Orbit } from './Orbit';
import { ParentForm } from './ParentForm';
import { PersonForm } from './PersonForm';
import { NEW, PARENT } from './useCircle';
import type { Circle } from './useCircle';

function HuddleNumber({ number, parent }: { number: string; parent: string }) {
  const [copied, setCopied] = useState(false);
  const readable = number.replace(/^\+1(\d{3})(\d{3})(\d{4})$/, '+1 ($1) $2-$3');
  return (
    <section className="huddle-number">
      <div>
        <span>Huddle's number</span>
        <strong>{readable}</strong>
        <button
          type="button"
          className="button"
          onClick={() => {
            navigator.clipboard.writeText(number).then(
              () => {
                setCopied(true);
              },
              () => undefined,
            );
          }}
        >
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <p>
        Save it in {parent}'s phone as “HUDDLE”. A missed call is enough. Ask everyone in the circle to save it too, so they pick up when it
        rings.
      </p>
    </section>
  );
}

/** Setting up the family: the parent, who helps, and what Huddle needs to know. */
export function CirclePage({ overview, circle }: { overview: Overview; circle: Circle }) {
  const { parent, contacts } = overview;
  const isNew = !parent.name;
  const selected = isNew ? PARENT : circle.selected;
  const person = contacts.find((c) => c.id === selected);

  return (
    <div className="circle-page">
      <div className="circle-side">
        <h1>{isNew ? 'Who is Huddle looking after?' : `${parent.address}'s circle`}</h1>
        <p className="hint">
          {isNew ? 'Start with your parent. Then add the people who can help.' : 'Choose someone to see or change their details.'}
        </p>
        <Orbit overview={overview} circle={circle} />
        {!isNew && <HuddleNumber number={overview.huddleNumber} parent={parent.address} />}
      </div>
      {selected === PARENT ? (
        <ParentForm overview={overview} circle={circle} />
      ) : person || selected === NEW ? (
        <PersonForm key={selected} overview={overview} circle={circle} person={person ?? null} />
      ) : (
        <p className="panel empty">This person is no longer in the circle.</p>
      )}
    </div>
  );
}
