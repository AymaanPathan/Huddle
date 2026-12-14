/**
 * Huddle speaks as a woman, but models slip into masculine Hindi now and then,
 * and sometimes glue a Hindi and an English word together. "हूँ" (am) is only
 * ever about herself, so the word before it can safely be corrected.
 *
 * Names are English in what it reads ("Ramesh-ji"). A name it only half turned
 * into Hindi ("रamesh-ji") is written back in full.
 */
export function fixHindi(text: string, names: readonly string[] = []): string {
  let fixed = text;
  for (const name of names) {
    const ending = name.slice(1).replace(/-ji$/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (!/^[a-z]{2,}/.test(ending)) continue;
    fixed = fixed.replace(new RegExp(`\\p{Script=Devanagari}+\\s?${ending}(-ji|-जी)?`, 'gu'), name);
  }
  return fixed
    .replace(/ा(\s+)(हूँ|हूं)/gu, 'ी$1$2')
    .replace(/(ूँ|ूं|ऊँ|ऊं)गा(?![\p{L}\p{M}])/gu, '$1गी')
    .replace(/(\p{Script=Devanagari})(?=[A-Za-z])/gu, '$1 ')
    .replace(/([A-Za-z])(?=\p{Script=Devanagari})/gu, '$1 ');
}

export interface SpeechFixer {
  push: (token: string) => void;
  /** Call when the reply is complete, to speak the last held word. */
  flush: () => void;
}

/** Fixes a reply while it streams. Holds back only words that may still change. */
export function speechFixer(say: (text: string) => void, names: readonly string[] = []): SpeechFixer {
  let held = '';
  return {
    push: (token) => {
      held += token;
      // Keep the unfinished word, and a word ending in "ा", which "हूँ" may follow.
      const unfinished = /(?:(?<!\S)\S*ा\s+)?\S*$/u.exec(held);
      const end = unfinished ? unfinished.index : held.length;
      if (end === 0) return;
      say(fixHindi(held.slice(0, end), names));
      held = held.slice(end);
    },
    flush: () => {
      if (held) say(fixHindi(held, names));
      held = '';
    },
  };
}
