import { Mic, MicOff, Phone, PhoneOff, Send, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { SyntheticEvent } from 'react';
import { Avatar } from '../ui/bits';
import type { SpaceView } from './data';
import { canListen, isEcho, Listener, Speaker } from './voice';

/** The same messages Twilio sends and gets on a real call. */
type FromHuddle = { type: 'text'; token: string; last: boolean } | { type: 'end' };

interface Line {
  id: number;
  from: 'huddle' | 'member';
  text: string;
}

type Phase = 'ready' | 'connecting' | 'live' | 'ended';
/** Huddle's voice can still echo in the room for a moment. */
const ECHO_MS = 700;

interface Connection {
  say: (text: string) => void;
  listen: (on: boolean) => void;
  hangUp: () => void;
}

/** One call from the page. Huddle's side is exactly the one that answers the phone number. */
function useCall(spaceId: string) {
  const [phase, setPhase] = useState<Phase>('ready');
  const [lines, setLines] = useState<Line[]>([]);
  const [hearing, setHearing] = useState('');
  const [speaking, setSpeaking] = useState(false);
  const [mic, setMic] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const connection = useRef<Connection | null>(null);

  const start = useCallback(
    (as: string) => {
      connection.current?.hangUp();
      setPhase('connecting');
      setLines([]);
      setProblem(null);
      const at = `${location.origin.replace(/^http/, 'ws')}/api/spaces/${encodeURIComponent(spaceId)}/call?as=${encodeURIComponent(as)}`;
      const ws = new WebSocket(at);
      let nextId = 0;
      let opened = false;
      let ending = false;
      let closed = false;
      let quietAt = 0;
      let lastWords = '';
      /** The reply being written right now continues in the same bubble. */
      let replying = false;

      const add = (from: Line['from'], text: string) => {
        const id = nextId++;
        setLines((all) => [...all, { id, from, text }]);
      };
      const send = (message: object) => {
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
      };
      const finish = () => {
        if (closed) return;
        closed = true;
        speaker.stop();
        listener.stop();
        ws.close();
        connection.current = null;
        setPhase('ended');
        setSpeaking(false);
        setHearing('');
        setMic(false);
      };
      const speaker = new Speaker(() => {
        quietAt = Date.now();
        setSpeaking(false);
        if (ending) finish();
      });
      const interrupt = () => {
        if (!speaker.isSpeaking) return;
        const heard = speaker.stop();
        quietAt = 0;
        replying = false;
        setSpeaking(false);
        setLines((all) => {
          const last = all.at(-1);
          return last?.from === 'huddle' ? [...all.slice(0, -1), { ...last, text: heard ? `${heard} …` : '…' }] : all;
        });
        send({ type: 'interrupt', utteranceUntilInterrupt: heard, durationUntilInterruptMs: 0 });
      };
      const say = (text: string) => {
        interrupt();
        ending = false;
        replying = false;
        setHearing('');
        add('member', text);
        send({ type: 'prompt', voicePrompt: text, lang: 'en-US', last: true });
      };
      const isOwnVoice = (text: string) => (speaker.isSpeaking || Date.now() - quietAt < ECHO_MS) && isEcho(text, speaker.isSpeaking ? speaker.words : lastWords);
      const listener = new Listener({
        onWords: (text) => {
          if (isOwnVoice(text)) return;
          interrupt();
          setHearing(text);
        },
        onSaid: (text) => {
          if (!isOwnVoice(text)) say(text);
        },
        onBlocked: () => {
          setMic(false);
          setProblem('The microphone is off for this page. You can type instead.');
        },
      });

      ws.onopen = () => {
        opened = true;
        setPhase('live');
      };
      ws.onmessage = (event: MessageEvent<string>) => {
        const message = JSON.parse(event.data) as FromHuddle;
        if (message.type === 'end') {
          ending = true;
          if (!speaker.isSpeaking) finish();
          return;
        }
        if (message.token) {
          if (replying) {
            setLines((all) => {
              const last = all.at(-1);
              return last ? [...all.slice(0, -1), { ...last, text: last.text + message.token }] : all;
            });
          } else add('huddle', message.token);
          replying = true;
          speaker.push(message.token);
          setSpeaking(true);
        }
        if (message.last) {
          replying = false;
          lastWords = speaker.words;
          speaker.end();
        }
      };
      ws.onclose = () => {
        if (!opened) setProblem('The call didn’t connect. Try again in a moment.');
        // Let the goodbye finish.
        if (speaker.isSpeaking) ending = true;
        else finish();
      };

      const listen = (on: boolean) => {
        setMic(on);
        setHearing('');
        if (on) listener.start();
        else listener.stop();
      };
      connection.current = { say, listen, hangUp: finish };
      if (canListen()) listen(true);
    },
    [spaceId],
  );

  useEffect(
    () => () => {
      connection.current?.hangUp();
    },
    [],
  );

  return { phase, lines, hearing, speaking, mic, problem, start, connection };
}

interface CallPanelProps {
  view: SpaceView;
  onClose: () => void;
}

/** Talk to Huddle from the page, with the world still in view. */
export function CallPanel({ view, onClose }: CallPanelProps) {
  const { phase, lines, hearing, speaking, mic, problem, start, connection } = useCall(view.id);
  const people = view.isOwner && !view.live ? view.members.filter((m) => m.status !== 'declined') : view.members.filter((m) => m.id === view.me);
  // In the demo, someone other than you, because anyone in a space can ask for help.
  const [as, setAs] = useState((view.demo ? people.at(-1)?.id : undefined) ?? view.me);
  const [text, setText] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const caller = people.find((m) => m.id === as);
  const isLive = phase === 'live' || phase === 'connecting';

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [lines, hearing]);

  const submit = (e: SyntheticEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    connection.current?.say(text.trim());
    setText('');
  };

  let status = 'Call ended';
  if (phase === 'connecting') status = 'Calling…';
  else if (phase === 'live') status = speaking ? 'Huddle is talking. You can interrupt.' : mic ? 'Listening' : 'Type what you want to say';

  return (
    <section className="call-panel" aria-label="Call Huddle">
      <header>
        <span className={`call-dot${phase === 'live' ? (speaking ? ' talking' : ' on') : ''}`} aria-hidden="true" />
        <div>
          <h2>Call Huddle</h2>
          {phase !== 'ready' && (
            <small>
              {caller && caller.id !== view.me ? `As ${caller.name}. ` : ''}
              {status}
            </small>
          )}
        </div>
        <button type="button" className="icon-button small" aria-label={isLive ? 'Hang up and close' : 'Close'} onClick={onClose}>
          <X size={14} />
        </button>
      </header>

      {phase === 'ready' ? (
        <div className="call-ready">
          <p>Say what you need in your own words. Huddle finds people, reads the plan back to you, and asks them when you say yes.</p>
          {people.length > 1 && (
            <fieldset className="call-who">
              <legend>Who is calling?</legend>
              {people.map((m) => (
                <label key={m.id} className={m.id === as ? 'on' : ''}>
                  <input
                    type="radio"
                    name="caller"
                    checked={m.id === as}
                    onChange={() => {
                      setAs(m.id);
                    }}
                  />
                  <Avatar name={m.name} size={22} />
                  {m.id === view.me ? 'You' : m.name}
                </label>
              ))}
            </fieldset>
          )}
          <p className="call-hint">Try “I need someone to feed my cat this weekend”, or “Who is doing what today?”</p>
        </div>
      ) : (
        <div className="call-lines" aria-live="polite">
          {lines.map((l) => (
            <p key={l.id} className={l.from === 'member' ? 'msg from-member' : 'msg'}>
              {l.text}
            </p>
          ))}
          {hearing && <p className="msg from-member hearing">{hearing}</p>}
          <div ref={end} />
        </div>
      )}

      {problem && <p className="call-problem">{problem}</p>}

      {phase === 'live' && (
        <form className="reply" onSubmit={submit}>
          <input
            value={text}
            placeholder={mic ? 'Talk, or type here' : 'Type what you would say'}
            aria-label="Say something"
            onChange={(e) => {
              setText(e.target.value);
            }}
          />
          <button type="submit" className="icon-button" aria-label="Say it" disabled={!text.trim()}>
            <Send size={15} />
          </button>
        </form>
      )}

      <footer>
        {isLive ? (
          <>
            {canListen() && (
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  connection.current?.listen(!mic);
                }}
              >
                {mic ? <Mic size={15} /> : <MicOff size={15} />} {mic ? 'Mute' : 'Unmute'}
              </button>
            )}
            <button
              type="button"
              className="btn call-end"
              onClick={() => {
                connection.current?.hangUp();
              }}
            >
              <PhoneOff size={15} /> Hang up
            </button>
          </>
        ) : (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              start(as);
            }}
          >
            <Phone size={15} /> {phase === 'ended' ? 'Call again' : caller && caller.id !== view.me ? `Call as ${caller.name}` : 'Call from this page'}
          </button>
        )}
      </footer>
      {!isLive && (
        <small className="call-note">
          {view.number ? (
            <>
              Or call <a href={`tel:${view.number}`}>{view.number}</a> from the phone number in your profile.
            </>
          ) : (
            'Practice: the conversation is real, but nobody gets a text or a call.'
          )}
        </small>
      )}
    </section>
  );
}
