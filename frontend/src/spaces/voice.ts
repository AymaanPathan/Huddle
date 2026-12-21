// The browser's own voice and ears, for calls on the page. Free, and no phone is involved.

const LANGUAGE = 'en-US';

/** Finished sentences, so speaking starts before the whole reply has arrived. */
const SENTENCE = /^[\s\S]*?[.!?](?=\s)/;
/** Some browsers never start or finish a sentence. The call goes on without it. */
const START_WITHIN_MS = 2500;
const MS_PER_CHARACTER = 110;

function naturalVoice(): SpeechSynthesisVoice | null {
  const english = speechSynthesis.getVoices().filter((v) => v.lang.startsWith('en'));
  return english.find((v) => /natural/i.test(v.name)) ?? english.find((v) => /google us|samantha|ava|zira/i.test(v.name)) ?? english[0] ?? null;
}

/** Speaks a reply while it is still being written, and knows how much of it was heard. */
export class Speaker {
  private waiting = '';
  private queue: string[] = [];
  private current: { text: string; at: number } | null = null;
  private heard = '';
  private timer: number | undefined;
  /** Each stop starts a new round, so late events of old sentences are ignored. */
  private round = 0;

  /** `onQuiet` is called each time everything has been said. */
  constructor(private readonly onQuiet: () => void) {}

  get isSpeaking(): boolean {
    return this.current !== null || this.queue.length > 0;
  }

  /** Everything in this reply: said, being said, and still to say. */
  get words(): string {
    return [this.heard, this.current?.text ?? '', ...this.queue, this.waiting].join(' ');
  }

  push(token: string): void {
    if (!this.isSpeaking && !this.waiting) this.heard = '';
    this.waiting += token;
    for (let match = SENTENCE.exec(this.waiting); match; match = SENTENCE.exec(this.waiting)) {
      this.add(match[0]);
      this.waiting = this.waiting.slice(match[0].length);
    }
  }

  /** The reply is complete. */
  end(): void {
    this.add(this.waiting);
    this.waiting = '';
    if (!this.isSpeaking) this.onQuiet();
  }

  /** Stops at once. Returns what was heard. */
  stop(): string {
    const { current } = this;
    const heard = `${this.heard} ${current ? current.text.slice(0, current.at) : ''}`.trim();
    this.round++;
    this.waiting = '';
    this.queue = [];
    this.current = null;
    this.heard = '';
    window.clearTimeout(this.timer);
    speechSynthesis.cancel();
    return heard;
  }

  private add(text: string): void {
    if (text.trim()) this.queue.push(text.trim());
    this.next();
  }

  private next(): void {
    if (this.current) return;
    const text = this.queue.shift();
    if (text === undefined) return;
    const sentence = { text, at: 0 };
    this.current = sentence;
    const { round } = this;
    const done = () => {
      if (round !== this.round || this.current !== sentence) return;
      window.clearTimeout(this.timer);
      this.heard = `${this.heard} ${text}`.trim();
      this.current = null;
      if (this.queue.length > 0) this.next();
      else if (!this.waiting) this.onQuiet();
    };

    const voice = naturalVoice();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = LANGUAGE;
    if (voice) utterance.voice = voice;
    utterance.onstart = () => {
      if (round !== this.round) return;
      window.clearTimeout(this.timer);
      this.timer = window.setTimeout(done, 2000 + text.length * MS_PER_CHARACTER);
    };
    utterance.onboundary = (e) => {
      sentence.at = e.charIndex;
    };
    utterance.onend = done;
    utterance.onerror = done;
    this.timer = window.setTimeout(done, START_WITHIN_MS);
    speechSynthesis.speak(utterance);
  }
}

// TypeScript has no types for this yet.
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: { resultIndex: number; results: SpeechRecognitionResultList }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  abort: () => void;
}
type RecognitionClass = new () => Recognition;

function recognitionClass(): RecognitionClass | undefined {
  const w = window as { SpeechRecognition?: RecognitionClass; webkitSpeechRecognition?: RecognitionClass };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}

export const canListen = (): boolean => recognitionClass() !== undefined;

/** Pauses shorter than this are part of the same sentence. */
const PAUSE_MS = 600;

interface ListenerEvents {
  /** They are talking. Called again with more words. */
  onWords: (text: string) => void;
  /** They finished. */
  onSaid: (text: string) => void;
  /** The microphone can't be used, e.g. because they said no to it. */
  onBlocked: () => void;
}

/** Listens until it is stopped. */
export class Listener {
  private recognition: Recognition | null = null;
  private said = '';
  private timer: number | undefined;

  constructor(private readonly events: ListenerEvents) {}

  start(): void {
    const Class = recognitionClass();
    if (this.recognition || !Class) return;
    const recognition = new Class();
    this.recognition = recognition;
    Object.assign(recognition, { lang: LANGUAGE, continuous: true, interimResults: true });
    recognition.onresult = ({ resultIndex, results }) => {
      if (this.recognition !== recognition) return;
      let unfinished = '';
      for (let i = resultIndex; i < results.length; i++) {
        const result = results[i];
        const words = result?.[0]?.transcript ?? '';
        if (result?.isFinal) this.said = `${this.said} ${words}`.trim();
        else unfinished += words;
      }
      window.clearTimeout(this.timer);
      const all = `${this.said} ${unfinished}`.trim();
      if (all) this.events.onWords(all);
      if (this.said && !unfinished.trim()) this.timer = window.setTimeout(() => { this.finish(); }, PAUSE_MS);
    };
    recognition.onerror = ({ error }) => {
      if (error !== 'not-allowed' && error !== 'service-not-allowed' && error !== 'audio-capture') return;
      this.stop();
      this.events.onBlocked();
    };
    // Browsers stop listening after a silence, so start again.
    recognition.onend = () => {
      if (this.recognition !== recognition) return;
      window.setTimeout(() => {
        if (this.recognition === recognition) recognition.start();
      }, 150);
    };
    recognition.start();
  }

  /** Forgets what was heard so far, e.g. because it was Huddle's own voice. */
  clear(): void {
    window.clearTimeout(this.timer);
    this.said = '';
  }

  stop(): void {
    const { recognition } = this;
    this.recognition = null;
    this.clear();
    recognition?.abort();
  }

  private finish(): void {
    const { said } = this;
    this.clear();
    if (said) this.events.onSaid(said);
  }
}

const wordsOf = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];

/** Without headphones, the microphone also hears Huddle. Those words are mostly Huddle's own. */
export function isEcho(heard: string, spoken: string): boolean {
  const words = wordsOf(heard);
  const own = new Set(wordsOf(spoken));
  return words.length === 0 || words.filter((w) => own.has(w)).length / words.length > 0.6;
}
