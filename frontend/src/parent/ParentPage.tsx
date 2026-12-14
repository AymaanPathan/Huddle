import { AnimatePresence, motion } from 'motion/react';
import { headline, mood } from '../lib/people';
import { clock } from '../lib/time';
import type { DashboardContact, Overview } from '../lib/types';
import { Conversation } from './Conversation';
import { Family } from './Family';
import { LiveHelp } from './LiveHelp';
import { Needs } from './Needs';
import { SkyStrip } from './SkyStrip';
import { Timeline } from './Timeline';

interface Props {
  overview: Overview;
  now: Date;
  me: DashboardContact | null;
}

/** How the parent is doing, and everything that has happened. */
export function ParentPage({ overview, now, me }: Props) {
  const { parent, status, live } = overview;
  const { title, detail } = headline(overview, now);
  const isAway = me && me.timeZone !== parent.timeZone;

  return (
    <div className="parent-page" data-mood={mood(status)}>
      <header className="hero">
        <div className="glow" aria-hidden="true" />
        <p className="hero-time">
          {clock(now, parent.timeZone)} in {parent.city}
          {isAway && `, ${clock(now, me.timeZone)} for you`}
        </p>
        <div aria-live="polite">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={title}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6, transition: { duration: 0.15 } }}
            >
              <h1>{title}</h1>
              <p className="hero-detail">{detail}</p>
            </motion.div>
          </AnimatePresence>
        </div>
      </header>

      {live && <LiveHelp overview={overview} live={live} />}
      <Needs overview={overview} now={now} me={me} />
      <SkyStrip overview={overview} now={now} />

      <div className="columns">
        <Timeline overview={overview} now={now} />
        <div className="side">
          <Conversation overview={overview} now={now} />
          <Family overview={overview} now={now} />
        </div>
      </div>
    </div>
  );
}
