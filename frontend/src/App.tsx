import { LogOut } from 'lucide-react';
import { lazy, Suspense, useEffect, useState } from 'react';
import { auth, onLocked } from './lib/api';
import type { Me } from './lib/api';
import { useConnected } from './lib/live';
import { go, href, useRoute } from './lib/route';
import type { Route } from './lib/route';
import { CirclePage } from './pages/CirclePage';
import { Circles } from './pages/Circles';
import { SignIn } from './pages/SignIn';
import { Avatar, Loading } from './ui/bits';

// The street is big, so it loads only when it is opened. It is a simulation, so it needs no account.
const StreetPage = lazy(() => import('./street/StreetPage').then((m) => ({ default: m.StreetPage })));

export function App() {
  const route = useRoute();
  if (route.page === 'street') {
    return (
      <Suspense fallback={<Loading label="Opening the street" />}>
        <StreetPage />
      </Suspense>
    );
  }
  return <Account route={route} />;
}

function Account({ route }: { route: Exclude<Route, { page: 'street' }> }) {
  const [me, setMe] = useState<Me | null | undefined>(undefined);

  useEffect(() => {
    const stop = onLocked(() => {
      setMe(null);
    });
    auth
      .me()
      .then(setMe)
      .catch(() => {
        setMe(null);
      });
    return stop;
  }, []);

  if (me === undefined) return <Loading label="Opening" />;
  if (me === null) {
    return (
      <SignIn
        onDone={(account) => {
          setMe(account);
          go({ page: 'circles' });
        }}
      />
    );
  }

  return (
    <div className="app">
      <TopBar
        me={me}
        crumb={route.page === 'circle'}
        onLogOut={() => {
          void auth.logOut().finally(() => {
            setMe(null);
          });
        }}
      />
      {route.page === 'circles' ? (
        <main className="main">
          <Circles />
        </main>
      ) : (
        <main className="main-world">
          <CirclePage key={route.id} route={route} />
        </main>
      )}
    </div>
  );
}

function TopBar({ me, crumb, onLogOut }: { me: Me; crumb: boolean; onLogOut: () => void }) {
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
      <span className="me" title={me.email}>
        <Avatar name={me.name} size={28} />
        <span>{me.name}</span>
      </span>
      <button type="button" className="icon-button" aria-label="Log out" title="Log out" onClick={onLogOut}>
        <LogOut size={16} />
      </button>
    </header>
  );
}
