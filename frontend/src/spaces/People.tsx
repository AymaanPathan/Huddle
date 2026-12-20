import { Check, Copy, MessageSquare, Pencil, Phone, Plus, Send, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { SyntheticEvent } from 'react';
import { useNow } from '../lib/time';
import { Avatar, Sheet } from '../ui/bits';
import { Alert } from '../ui/fields';
import { clock, hoursText, moodOf, nameOf } from './data';
import type { Actions, Details, MemberView, SpaceView } from './data';
import { detailsOf, DetailsForm, emptyDetails, useAction } from './parts';
import { TaskCard } from './Tasks';

interface Props {
  view: SpaceView;
  actions: Actions;
}

export function People({ view, onPerson, onAdd }: { view: SpaceView; onPerson: (id: string) => void; onAdd: (() => void) | null }) {
  const most = Math.max(1, ...view.members.map((m) => m.helped));
  return (
    <div className="space-page">
      <header className="space-head">
        <div>
          <h1>People</h1>
          <p>Everyone Huddle can ask. Each person says what they can help with, and when.</p>
        </div>
        {onAdd && (
          <button type="button" className="btn btn-primary" onClick={onAdd}>
            <Plus size={15} /> Add a person
          </button>
        )}
      </header>
      <div className="member-table" role="table" aria-label="People">
        <div className="member-row head" role="row">
          <span role="columnheader">Name</span>
          <span role="columnheader">Now</span>
          <span role="columnheader">Can help with</span>
          <span role="columnheader">Can be asked</span>
          <span role="columnheader">Done in 30 days</span>
        </div>
        {view.members.map((m) => {
          const { mood, line } = moodOf(view, m);
          return (
            <div key={m.id} className="member-row" role="row">
              <span role="cell" className="member-name">
                <Avatar name={m.name} size={32} />
                <span>
                  <button
                    type="button"
                    onClick={() => {
                      onPerson(m.id);
                    }}
                  >
                    {m.name}
                    {m.id === view.me && ' (you)'}
                  </button>
                  <small>{m.relation || (m.isOwner ? 'Made this space' : 'No role yet')}</small>
                </span>
              </span>
              <span role="cell" className={`mood mood-${mood}`}>
                <i />
                {m.problem ?? line}
              </span>
              <span role="cell" className="member-skills">
                {m.skills.join(', ') || <small>Not said yet</small>}
              </span>
              <span role="cell" className="member-hours">
                {hoursText(m.hours)}
                <small>
                  {m.allowCalls ? <Phone size={11} /> : <MessageSquare size={11} />}{' '}
                  {m.phoneEnd ? (m.allowCalls ? 'Calls and texts' : 'Texts only') : 'Only on this page'}
                </small>
              </span>
              <span role="cell" className="member-helped">
                <b>{m.helped}</b>
                <i style={{ width: `${String((m.helped / most) * 100)}%` }} />
              </span>
            </div>
          );
        })}
      </div>
      {view.demo && <p className="space-note">These people are part of the demo, so they stay as they are. In your own space you add anyone you like.</p>}
    </div>
  );
}

export function AddPerson({ view, actions }: Props) {
  const { busy, error, run } = useAction();
  const [added, setAdded] = useState<{ id: string; name: string }[]>([]);
  return (
    <>
      <p className="space-note">
        {view.live
          ? 'They get a real text with an invitation. They can reply YES, or open the link and fill in their own details.'
          : 'This is practice mode, so no text is sent. You can accept the invitation for them, or open their link yourself.'}
      </p>
      {added.map(({ id, name }) => {
        const member = view.members.find((m) => m.id === id);
        return (
          <div key={id} className="added">
            <Check size={16} /> <span>{name} was invited</span>
            {member?.inviteToken && <CopyLink token={member.inviteToken} />}
          </div>
        );
      })}
      <DetailsForm
        key={added.length}
        start={emptyDetails()}
        submit="Send the invitation"
        busy={busy}
        error={error}
        onSubmit={(details: Details) => {
          run(async () => {
            const { id } = await actions.addMember(details);
            setAdded((list) => [...list, { id, name: details.name }]);
          });
        }}
      />
    </>
  );
}

function CopyLink({ token }: { token: string }) {
  const [copied, setCopied] = useState(false);
  const link = `${location.origin}/#/join/${token}`;
  return (
    <button
      type="button"
      className="btn btn-ghost btn-small"
      onClick={() => {
        navigator.clipboard.writeText(link).then(
          () => {
            setCopied(true);
          },
          () => {
            window.prompt('Copy this link', link);
          },
        );
      }}
    >
      <Copy size={14} /> {copied ? 'Copied' : 'Copy their link'}
    </button>
  );
}

/** One person: what they have, how to reach them, and in practice, their phone. */
export function PersonSheet({ view, actions, id, onClose }: Props & { id: string | null; onClose: () => void }) {
  const member = view.members.find((m) => m.id === id);
  return (
    <Sheet open={member !== undefined} title={member ? (member.id === view.me ? `${member.name} (you)` : member.name) : ''} onClose={onClose}>
      {member && <PersonBody key={member.id} view={view} actions={actions} member={member} onClose={onClose} />}
    </Sheet>
  );
}

function PersonBody({ view, actions, member, onClose }: Props & { member: MemberView; onClose: () => void }) {
  const now = useNow();
  const { busy, error, run } = useAction();
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const { line, tasks } = moodOf(view, member);
  const mayEdit = view.isOwner || member.id === view.me;
  const plays = view.isOwner && !view.live && !member.isOwner;

  if (editing) {
    return (
      <div className="sheet-body">
        <DetailsForm
          start={detailsOf(member)}
          phoneEnd={member.phoneEnd}
          self={member.id === view.me}
          submit="Save"
          busy={busy}
          error={error}
          onSubmit={({ phone, ...rest }) => {
            run(
              () => actions.saveMember(member.id, phone.trim() ? { phone, ...rest } : rest),
              () => {
                setEditing(false);
              },
            );
          }}
        >
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              setEditing(false);
            }}
          >
            Cancel
          </button>
        </DetailsForm>
      </div>
    );
  }

  return (
    <div className="sheet-body person-sheet">
      <p className="person-line">
        {member.relation && `${member.relation}. `}
        {line}. It is {clock(now.toISOString(), member.timeZone, now)} for them.
      </p>
      <dl className="facts">
        <dt>Can help with</dt>
        <dd>{member.skills.join(', ') || 'Not said yet'}</dd>
        <dt>Can be asked</dt>
        <dd>{hoursText(member.hours)}</dd>
        <dt>Huddle may</dt>
        <dd>{member.phoneEnd ? (member.allowCalls ? 'Call and text' : 'Text') : 'Show it on this page only'}</dd>
      </dl>
      {member.problem && <Alert>{member.problem}</Alert>}

      {member.status !== 'joined' && view.isOwner && (
        <div className="row">
          {plays && member.status === 'invited' && (
            <button
              type="button"
              className="btn btn-primary btn-small"
              disabled={busy}
              onClick={() => {
                run(() => actions.textAs(member.id, 'YES'));
              }}
            >
              Accept as {member.name}
            </button>
          )}
          {member.inviteToken && <CopyLink token={member.inviteToken} />}
          <button
            type="button"
            className="btn btn-ghost btn-small"
            disabled={busy}
            onClick={() => {
              run(() => actions.invite(member.id));
            }}
          >
            Invite again
          </button>
        </div>
      )}

      {tasks.length > 0 && (
        <section className="task-group">
          <h3>
            With {nameOf(view, member.id)} <span>{tasks.length}</span>
          </h3>
          {tasks.map((t) => (
            <TaskCard key={t.id} task={t} view={view} actions={actions} onPerson={() => undefined} />
          ))}
        </section>
      )}

      {plays && <PracticePhone view={view} actions={actions} member={member} />}
      {error && <Alert>{error}</Alert>}

      {mayEdit && (
        <div className="row person-tools">
          <button
            type="button"
            className="btn btn-ghost btn-small"
            onClick={() => {
              setEditing(true);
            }}
          >
            <Pencil size={14} /> Edit details
          </button>
          {!member.isOwner && !view.demo && (
            <button
              type="button"
              className="btn btn-danger-ghost btn-small"
              disabled={busy}
              onClick={() => {
                if (removing) run(() => actions.removeMember(member.id), onClose);
                else setRemoving(true);
              }}
            >
              <Trash2 size={14} /> {removing ? 'Yes, remove them' : member.id === view.me ? 'Leave this space' : 'Remove'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Practice: exactly what this person would get, and a way to answer as them. */
function PracticePhone({ view, actions, member }: Props & { member: MemberView }) {
  const { busy, error, run } = useAction();
  const [text, setText] = useState('');
  const messages = view.messages.filter((m) => m.memberId === member.id).slice(-12);
  const submit = (e: SyntheticEvent) => {
    e.preventDefault();
    run(
      () => actions.textAs(member.id, text),
      () => {
        setText('');
      },
    );
  };
  return (
    <section className="practice-phone">
      <h3>{member.name}’s phone</h3>
      <p>Practice only. This is what Huddle would send. Nothing leaves this page.</p>
      <div className="bubbles">
        {messages.map((m) => (
          <p key={m.id} className={m.from === 'member' ? 'msg from-member' : 'msg'}>
            {m.channel === 'call' && <em>Phone call</em>}
            {m.text}
          </p>
        ))}
      </div>
      {error && <Alert>{error}</Alert>}
      <form className="reply" onSubmit={submit}>
        <input
          value={text}
          placeholder={`Reply as ${member.name}: YES, NO, DONE…`}
          aria-label={`Reply as ${member.name}`}
          onChange={(e) => {
            setText(e.target.value);
          }}
        />
        <button type="submit" className="icon-button" aria-label="Send" disabled={busy || !text.trim()}>
          <Send size={16} />
        </button>
      </form>
    </section>
  );
}
