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
import { spaces } from './spaces/data';
import { JoinPage } from './spaces/JoinPage';
import { SpacePage } from './spaces/SpacePage';
import { SpacesHome } from './spaces/SpacesHome';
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
  if (route.page === 'join') return <JoinPage key={route.token} token={route.token} me={me} onMe={setMe} />;
  if (me === null) {
    return (
      <SignIn
        onDone={setMe}
        onDemo={async () => {
          const guest = await auth.guest();
          const { id } = await spaces.demo();
          go({ page: 'space', id, tab: 'world' });
          setMe(guest);
        }}
      />
    );
  }

  return (
    <div className="app">
      <TopBar
        me={me}
        route={route}
        onLogOut={() => {
          void auth.logOut().finally(() => {
            go({ page: 'spaces' });
            setMe(null);
          });
        }}
      />
      {route.page === 'spaces' && (
        <main className="main">
          <SpacesHome guest={me.guest} />
        </main>
      )}
      {route.page === 'space' && (
        <main className="main-space">
          <SpacePage key={route.id} id={route.id} tab={route.tab} />
        </main>
      )}
      {route.page === 'circles' && (
        <main className="main">
          <Circles />
        </main>
      )}
      {route.page === 'circle' && (
        <main className="main-world">
          <CirclePage key={route.id} route={route} />
        </main>
      )}
    </div>
  );
}

function TopBar({ me, route, onLogOut }: { me: Me; route: Route; onLogOut: () => void }) {
  return (
    <header className="topbar">
      <a className="brand" href={href({ page: 'spaces' })}>
        <span className="brand-mark" aria-hidden="true" />
        huddle
      </a>
      {route.page === 'space' && (
        <a className="crumb" href={href({ page: 'spaces' })}>
          All spaces
        </a>
      )}
      {route.page === 'circle' && (
        <a className="crumb" href={href({ page: 'circles' })}>
          All circles
        </a>
      )}
      {route.page === 'circle' || route.page === 'circles' ? <CircleStatus /> : <span className="push-right" />}
      {me.guest ? (
        <button type="button" className="btn btn-primary btn-small" onClick={onLogOut}>
          Create an account
        </button>
      ) : (
        <>
          <span className="me" title={me.email}>
            <Avatar name={me.name} size={28} />
            <span>{me.name}</span>
          </span>
          <button type="button" className="icon-button" aria-label="Log out" title="Log out" onClick={onLogOut}>
            <LogOut size={16} />
          </button>
        </>
      )}
    </header>
  );
}

function CircleStatus() {
  const connected = useConnected();
  return (
    <span className={connected ? 'status status-on' : 'status'} title={connected ? 'Updates live' : 'Reconnecting to Huddle'}>
      <span className="status-dot" />
      {connected ? 'Live' : 'Offline'}
    </span>
  );
}
