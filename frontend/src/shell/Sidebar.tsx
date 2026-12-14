import { HeartPulse, UsersRound, Workflow } from 'lucide-react';
import { motion } from 'motion/react';
import { playDemo } from '../lib/api';
import { mood } from '../lib/people';
import type { DashboardContact, Overview } from '../lib/types';
import { Lamp } from './Lamp';
import { WhoAmI } from './WhoAmI';

export type Section = 'parent' | 'circle' | 'workflows';

interface Props {
  overview: Overview;
  section: Section;
  me: DashboardContact | null;
  onChooseMe: (id: string) => void;
  isLive: boolean;
  hasUnsaved: boolean;
  hasUnsavedPeople: boolean;
}

export function Sidebar({ overview, section, me, onChooseMe, isLive, hasUnsaved, hasUnsavedPeople }: Props) {
  const items = [
    { id: 'parent', href: '#/', label: overview.parent.address || 'Home', icon: HeartPulse, dot: isLive ? mood(overview.status) : 'unknown' },
    { id: 'circle', href: '#/circle', label: 'Circle', icon: UsersRound, dot: hasUnsavedPeople ? 'warm' : null },
    { id: 'workflows', href: '#/workflows', label: 'Workflows', icon: Workflow, dot: hasUnsaved ? 'warm' : null },
  ] as const;

  return (
    <aside className="sidebar">
      <div className="brand">
        <Lamp />
        <span>Huddle</span>
      </div>

      <nav aria-label="Sections">
        {items.map(({ id, href, label, icon: Icon, dot }) => (
          <a key={id} href={href} className="nav-item" aria-current={section === id ? 'page' : undefined}>
            {section === id && <motion.span layoutId="nav" className="nav-active" />}
            <Icon size={18} strokeWidth={1.8} aria-hidden="true" />
            <span className="nav-label">{label}</span>
            {dot && <span className="dot" data-mood={dot} />}
          </a>
        ))}
      </nav>

      <div className="sidebar-foot">
        {overview.demo && (
          <div className="demo">
            <p>Demo family. No real calls.</p>
            <button
              type="button"
              className="button"
              disabled={overview.live !== null}
              onClick={() => {
                location.hash = '#/';
                playDemo().catch(() => undefined);
              }}
            >
              Play an emergency
            </button>
          </div>
        )}
        {overview.contacts.length > 0 && <WhoAmI label="You are" overview={overview} me={me} onChoose={onChooseMe} />}
      </div>
    </aside>
  );
}
