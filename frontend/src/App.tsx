import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { CirclePage } from './circle/CirclePage';
import { useCircle } from './circle/useCircle';
import { headline } from './lib/people';
import { useNow } from './lib/time';
import { useOverview } from './lib/useOverview';
import { ParentPage } from './parent/ParentPage';
import { Locked, Opening } from './shell/Gate';
import { Sidebar } from './shell/Sidebar';
import type { Section } from './shell/Sidebar';
import { usePlanDraft } from './workflows/usePlanDraft';
import { WorkflowsPage } from './workflows/WorkflowsPage';

const sectionFromAddress = (): Section => (location.hash === '#/workflows' ? 'workflows' : location.hash === '#/circle' ? 'circle' : 'parent');

export function App() {
  const { overview, connection, refresh } = useOverview();
  const now = useNow();
  const [wanted, setSection] = useState<Section>(sectionFromAddress);
  const [author, setAuthor] = useState(() => localStorage.getItem('huddle-me') ?? '');
  // Kept here so unsaved changes survive a look at the other section.
  const draft = usePlanDraft(overview, author);
  const circle = useCircle(author, refresh);
  // Until there is a parent, there is nothing to show anywhere else.
  const isNew = overview !== null && !overview.parent.name;
  const section = isNew ? 'circle' : wanted;

  useEffect(() => {
    const onMove = (): void => {
      setSection(sectionFromAddress());
    };
    addEventListener('hashchange', onMove);
    return () => {
      removeEventListener('hashchange', onMove);
    };
  }, []);

  // So that saving the parent leads on to adding helpers, not to an empty page.
  useEffect(() => {
    if (isNew) location.replace('#/circle');
  }, [isNew]);

  // Someone may have this open in a background tab during an emergency.
  const title = overview && !isNew ? headline(overview, now).title.replace(/\.$/, '') : '';
  const isEmergency = overview?.status.kind === 'emergency';
  useEffect(() => {
    document.title = title ? `${isEmergency ? '🚨 ' : ''}${title} · Huddle` : 'Huddle';
  }, [title, isEmergency]);

  if (connection === 'locked') return <Locked />;
  if (!overview) return <Opening failed={connection === 'lost'} />;

  const me = overview.contacts.find((c) => c.id === author) ?? null;
  const chooseMe = (id: string): void => {
    localStorage.setItem('huddle-me', id);
    setAuthor(id);
  };

  return (
    <div className="workspace">
      <Sidebar
        overview={overview}
        section={section}
        me={me}
        onChooseMe={chooseMe}
        isLive={connection === 'live'}
        hasUnsaved={draft.plan !== null}
        hasUnsavedPeople={circle.hasUnsaved}
      />
      <main className="main">
        {connection !== 'live' && (
          <p className="lost" role="alert">
            Connection lost. What you see may be out of date. Trying again…
          </p>
        )}
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={section}
            className="page"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, transition: { duration: 0.12 } }}
          >
            {section === 'parent' && <ParentPage overview={overview} now={now} me={me} />}
            {section === 'circle' && <CirclePage overview={overview} circle={circle} />}
            {section === 'workflows' && <WorkflowsPage overview={overview} draft={draft} me={me} onChooseMe={chooseMe} />}
          </motion.div>
        </AnimatePresence>
      </main>
    </div>
  );
}
