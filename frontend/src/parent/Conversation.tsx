import { motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { clock, dayName } from '../lib/time';
import type { Overview } from '../lib/types';
import { PracticeCall } from './PracticeCall';

/** What the parent and Huddle said to each other, live during a call. */
export function Conversation({ overview, now }: { overview: Overview; now: Date }) {
  const { conversation, parent, status, live } = overview;
  const [showAll, setShowAll] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);

  const lastCall = conversation.at(-1)?.callSid;
  const hasEarlier = conversation.some((l) => l.callSid !== lastCall);
  const lines = showAll ? conversation : conversation.filter((l) => l.callSid === lastCall);
  const isLive = status.kind === 'on_call' || (status.kind === 'emergency' && live?.status !== 'connected');

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: 'smooth' });
  }, [lines.length]);

  return (
    <section className="panel conversation">
      <header>
        <h2>Conversation</h2>
        {isLive && <span className="badge badge-live">Live</span>}
        {hasEarlier && (
          <button
            type="button"
            className="link"
            onClick={() => {
              setShowAll(!showAll);
            }}
          >
            {showAll ? 'Only the last call' : 'Show earlier calls'}
          </button>
        )}
      </header>
      {lines.length === 0 ? (
        <p className="empty">What {parent.address} and Huddle say to each other will appear here, word for word.</p>
      ) : (
        <div className="lines" ref={scroller} tabIndex={0} role="log" aria-label="Conversation">
          {lines.map((line, i) => (
            <motion.div key={line.id} className="line" data-speaker={line.speaker} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
              {lines[i - 1]?.callSid !== line.callSid && (
                <p className="line-call">
                  {dayName(line.at, parent.timeZone, now)}, {clock(line.at, parent.timeZone)}
                </p>
              )}
              <span className="line-who">{line.speaker === 'parent' ? parent.address : 'Huddle'}</span>
              <p className="line-text">{line.text}</p>
            </motion.div>
          ))}
        </div>
      )}
      {overview.practice && <PracticeCall overview={overview} practice={overview.practice} />}
    </section>
  );
}
