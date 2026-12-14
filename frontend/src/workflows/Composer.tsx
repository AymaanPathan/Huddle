import { ArrowUp, Square } from 'lucide-react';
import { useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import type { DashboardContact, Overview } from '../lib/types';
import { WhoAmI } from '../shell/WhoAmI';
import type { PlanDraft } from './usePlanDraft';

interface Props {
  overview: Overview;
  draft: PlanDraft;
  me: DashboardContact | null;
  onChooseMe: (id: string) => void;
}

/** Where the family writes what should happen, in their own words. */
export function Composer({ overview, draft, me, onChooseMe }: Props) {
  const [text, setText] = useState('');
  const field = useRef<HTMLTextAreaElement>(null);
  const { address } = overview.parent;
  const other = overview.contacts.find((c) => c.id !== me?.id)?.name ?? 'a neighbour';

  const ideas = [
    `Call ${address} every day at 9 am. If there's no answer after two tries, treat it as an emergency.`,
    `If ${address} falls, ring ${other} first, then me.`,
    'Money things come to me, but not at night.',
    "If it's night for me, don't call, just text.",
    `Remind ${address} about the BP tablet at 8 pm.`,
  ];

  const submit = async (): Promise<void> => {
    const request = text.trim();
    if (!request || !me || draft.isThinking) return;
    if (await draft.ask(request)) setText('');
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void submit();
    }
  };

  return (
    <div className="composer">
      {draft.error && (
        <p className="note note-alert" role="alert">
          {draft.error}
        </p>
      )}
      {draft.notSupported.length > 0 && !draft.isThinking && (
        <p className="note note-warm" role="status">
          Huddle can't do this yet: {draft.notSupported.join('; ')}
        </p>
      )}

      {!text && !draft.isThinking && !draft.plan && (
        <div className="ideas" role="group" aria-label="Examples">
          {ideas.map((idea) => (
            <button
              key={idea}
              type="button"
              onClick={() => {
                setText(idea);
                field.current?.focus();
              }}
            >
              {idea}
            </button>
          ))}
        </div>
      )}

      <form
        data-thinking={draft.isThinking}
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <textarea
          ref={field}
          value={text}
          rows={2}
          maxLength={2000}
          aria-label="What should happen?"
          placeholder={draft.plan ? 'Anything to change? Just say it.' : `What should Huddle do for ${address}?`}
          readOnly={draft.isThinking}
          onChange={(e) => {
            setText(e.target.value);
          }}
          onKeyDown={onKeyDown}
        />
        <div className="composer-foot">
          {draft.isThinking ? (
            <span className="thinking" role="status">
              Drawing your workflow. This can take up to 20 seconds.
            </span>
          ) : me ? (
            <span className="hint">
              Writing as {me.name}, so “me” means {me.name}.
            </span>
          ) : (
            <WhoAmI label="First, who are you?" overview={overview} me={me} onChoose={onChooseMe} />
          )}
          {draft.isThinking ? (
            <button type="button" className="send" aria-label="Stop" onClick={draft.cancel}>
              <Square size={13} fill="currentColor" />
            </button>
          ) : (
            <button type="submit" className="send" aria-label="Draw the workflow" disabled={!text.trim() || !me}>
              <ArrowUp size={18} strokeWidth={2.4} />
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
