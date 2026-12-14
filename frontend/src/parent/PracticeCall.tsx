import { ArrowUp, Phone, PhoneOff } from 'lucide-react';
import { useState } from 'react';
import { practise } from '../lib/api';
import type { Overview, PracticeState } from '../lib/types';

const EXAMPLES = ['BP ki dawai khatam ho gayi hai', 'Kal 11 baje doctor ke paas jaana hai', 'Bijli ka bill bharna hai', 'Bathroom mein gir gaya hoon'];

/** Demo only: talk to Huddle by typing, instead of calling. */
export function PracticeCall({ overview, practice }: { overview: Overview; practice: PracticeState }) {
  const [text, setText] = useState('');
  const who = overview.parent.address;
  const say = (words: string): void => {
    if (!words.trim()) return;
    setText('');
    practise({ do: 'say', text: words }).catch(() => undefined);
  };

  if (!practice.onCall) {
    return (
      <div className="practice">
        <button
          type="button"
          className="button button-main practice-call"
          disabled={overview.live !== null}
          onClick={() => {
            practise({ do: 'call' }).catch(() => undefined);
          }}
        >
          <Phone size={16} aria-hidden="true" /> Call Huddle as {who}
        </button>
        <p className="hint">The AI is real. The phones are not, so this costs no calls or texts.</p>
      </div>
    );
  }
  return (
    <div className="practice">
      {!practice.thinking && (
        <div className="practice-examples" role="group" aria-label="Examples">
          {EXAMPLES.map((example) => (
            <button
              key={example}
              type="button"
              onClick={() => {
                say(example);
              }}
            >
              {example}
            </button>
          ))}
        </div>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          say(text);
        }}
      >
        <input
          aria-label={`Speak as ${who}`}
          value={text}
          autoComplete="off"
          placeholder={practice.thinking ? 'Huddle is answering…' : `Speak as ${who}…`}
          onChange={(e) => {
            setText(e.target.value);
          }}
        />
        <button type="submit" className="send" aria-label="Say it" disabled={practice.thinking || !text.trim()}>
          <ArrowUp size={18} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label="Hang up"
          onClick={() => {
            practise({ do: 'hang_up' }).catch(() => undefined);
          }}
        >
          <PhoneOff size={18} aria-hidden="true" />
        </button>
      </form>
    </div>
  );
}

/** Demo only: what a helper hears on their phone, and the keys they can press. */
export function PracticePhone({ contactId, name, practice }: { contactId: string; name: string; practice: PracticeState }) {
  const call = practice.calls.find((c) => c.contactId === contactId);
  if (!call) return null;
  return (
    <div className="practice-phone">
      {call.hears && <q>{call.hears}</q>}
      <div>
        {call.state === 'ringing' && (
          <button
            type="button"
            className="button button-main"
            aria-label={`Press 1 as ${name}`}
            onClick={() => {
              practise({ do: 'press_1', contact: contactId }).catch(() => undefined);
            }}
          >
            Press 1
          </button>
        )}
        <button
          type="button"
          className="button"
          onClick={() => {
            practise({ do: 'helper_hang_up', contact: contactId }).catch(() => undefined);
          }}
        >
          {call.state === 'ringing' ? "Don't answer" : 'Hang up'}
        </button>
      </div>
    </div>
  );
}
