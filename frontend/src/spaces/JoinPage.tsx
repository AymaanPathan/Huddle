import { useEffect, useState } from 'react';
import { auth, messageOf } from '../lib/api';
import type { Me } from '../lib/api';
import { go } from '../lib/route';
import { AccountForm } from '../pages/SignIn';
import { Loading } from '../ui/bits';
import { Alert } from '../ui/fields';
import { HERE, spaces } from './data';
import type { InviteView } from './data';
import { detailsOf, DetailsForm, useAction } from './parts';
import './spaces.css';

/** Opened from an invitation: see who asks, log in, and fill in your own details. */
export function JoinPage({ token, me, onMe }: { token: string; me: Me | null; onMe: (me: Me | null) => void }) {
  const [invite, setInvite] = useState<InviteView | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [declined, setDeclined] = useState(false);
  const { busy, error, run } = useAction();

  useEffect(() => {
    let current = true;
    spaces
      .invite(token)
      .then((i) => {
        if (current) setInvite(i);
      })
      .catch((err: unknown) => {
        if (current) setProblem(messageOf(err));
      });
    return () => {
      current = false;
    };
  }, [token]);

  if (declined) {
    return (
      <main className="join">
        <h1>OK, you won’t be asked</h1>
        <p className="lede">Huddle won’t text you about this again. You can close this page.</p>
      </main>
    );
  }
  if (problem) {
    return (
      <main className="join">
        <h1>This invitation doesn’t work</h1>
        <Alert>{problem}</Alert>
        <a className="btn btn-ghost" href="#/">
          Go to Huddle
        </a>
      </main>
    );
  }
  if (!invite) return <Loading label="Opening your invitation" />;
  const isPerson = me !== null && !me.guest;

  return (
    <main className="join">
      <header>
        <span className="brand">
          <span className="brand-mark" aria-hidden="true" />
          huddle
        </span>
        <h1>
          {invite.inviter} invited you to <em>{invite.space}</em>
        </h1>
        <p className="lede">
          You help each other with everyday things. Huddle asks you when something fits you, and you say yes or no. Nothing about you is tracked, only your
          answers and what you mark as done.
        </p>
        {!invite.live && <p className="space-note">This space is in practice mode: Huddle doesn’t send real texts or calls yet.</p>}
      </header>

      <section className="join-card">
        {isPerson ? (
          <>
            <p className="join-who">
              Joining as {me.name} ({me.email}).{' '}
              <button
                type="button"
                className="link"
                onClick={() => {
                  void auth.logOut().finally(() => {
                    onMe(null);
                  });
                }}
              >
                Not you? Log out
              </button>
            </p>
            <DetailsForm
              self
              start={{ ...detailsOf(invite.member), timeZone: HERE }}
              phoneEnd={invite.member.phoneEnd}
              submit={`Join ${invite.space}`}
              busy={busy}
              error={error}
              onSubmit={({ phone, ...rest }) => {
                run(async () => {
                  const { id } = await spaces.join(token, phone.trim() ? { phone, ...rest } : rest);
                  go({ page: 'space', id, tab: 'world' });
                });
              }}
            />
          </>
        ) : (
          <AccountForm startName={invite.member.name} title="First, a login" onDone={onMe} />
        )}
        <button
          type="button"
          className="link"
          disabled={busy}
          onClick={() => {
            run(
              () => spaces.declineInvite(token),
              () => {
                setDeclined(true);
              },
            );
          }}
        >
          No thanks, don’t ask me
        </button>
      </section>
    </main>
  );
}
