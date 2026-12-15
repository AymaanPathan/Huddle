import { Lock } from 'lucide-react';
import { useEffect, useState } from 'react';
import { messageOf, onLocked, signInFromLink } from './lib/api';
import { useConnected } from './lib/live';
import { href, useRoute } from './lib/route';
import { CirclePage } from './pages/CirclePage';
import { Circles } from './pages/Circles';
import { Loading } from './ui/bits';

export function App() {
  const [state, setState] = useState<'opening' | 'open' | 'locked'>('opening');
  const [error, setError] = useState<string | null>(null);
  const route = useRoute();

  useEffect(() => {
    const stop = onLocked(() => {
      setState('locked');
    });
    signInFromLink()
      .then(() => {
        setState((s) => (s === 'locked' ? s : 'open'));
      })
      .catch((err: unknown) => {
        setError(messageOf(err));
        setState('open');
      });
    return stop;
  }, []);

  if (state === 'locked') return <Locked />;
  if (state === 'opening') return <Loading label="Opening" />;

  return (
    <div className="app">
      <TopBar crumb={route.page === 'circle'} />
      <main className="main">
        {error && <p className="alert alert-danger">{error}</p>}
        {route.page === 'circles' ? <Circles /> : <CirclePage key={route.id} route={route} />}
      </main>
    </div>
  );
}

function TopBar({ crumb }: { crumb: boolean }) {
  const connected = useConnected();
  return (
    <header className="topbar">
      <a className="brand" href={href({ page: 'circles' })}>
        <span className="brand-mark" aria-hidden="true" />
        huddle
      </a>
      {crumb && (
        <a className="crumb" href={href({ page: 'circles' })}>
          All circles
        </a>
      )}
      <span className={connected ? 'status status-on' : 'status'} title={connected ? 'Updates live' : 'Reconnecting to Huddle'}>
        <span className="status-dot" />
        {connected ? 'Live' : 'Offline'}
      </span>
    </header>
  );
}

function Locked() {
  return (
    <div className="gate">
      <div className="gate-icon">
        <Lock size={22} />
      </div>
      <h1>
        This page is <em>just for the family.</em>
      </h1>
      <p>Open it with your private family link. The backend prints the link when it starts.</p>
    </div>
  );
}
