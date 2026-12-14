import type { Incident } from './engine.js';

// What helpers hear when Huddle calls them, in their own language.

export type Language = 'hi' | 'en';

export const VOICE = {
  hi: { voice: 'Polly.Aditi', language: 'hi-IN' },
  en: { voice: 'Polly.Aditi', language: 'en-IN' },
} as const;

/** What the parent hears when Huddle acts. Fixed, so no AI can get the facts wrong. */
export interface Line {
  hi: string;
  en: string;
}

const listHindi = (names: string[]): string =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} और ${names.at(-1) ?? ''}`;
const listEnglish = (names: string[]): string =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1) ?? ''}`;

export const toParent = {
  emergency: (isMedical: boolean, ringing: string[]): Line => {
    const calling =
      ringing.length > 0
        ? { hi: `मैं ${listHindi(ringing)} को फ़ोन कर रही हूँ।`, en: `I'm calling ${listEnglish(ringing)} now.` }
        : { hi: 'अभी परिवार में किसी को फ़ोन नहीं लग सकता। 112 पर call कीजिए, या पड़ोसी को आवाज़ दीजिए।', en: "I can't reach anyone in the family right now. Call 112, or call out to a neighbour." };
    const advice = isMedical
      ? toParent.call112
      : {
          hi: 'जहाँ हैं वहीं रहिए, उठने की कोशिश मत कीजिए। क्या कहीं से खून आ रहा है?',
          en: "Stay where you are and don't try to get up. Are you bleeding anywhere?",
        };
    return {
      hi: `घबराइए मत, मैं आपके साथ हूँ। ${calling.hi} ${advice.hi}`,
      en: `Don't worry, I'm here with you. ${calling.en} ${advice.en}`,
    };
  },
  call112: {
    hi: 'आप अभी 112 पर भी call कीजिए, ambulance के लिए। क्या आपको साँस लेने में तकलीफ़ है?',
    en: 'Please also call 112 right now for an ambulance. Are you having trouble breathing?',
  },
  asked: (name: string): Line => ({
    hi: `ठीक है। मैं ${name} को message भेज रही हूँ, और आपका परिवार भी इसे देख सकता है।`,
    en: `All right. I'm sending ${name} a message, and your family can see it too.`,
  }),
  whichMedicine: {
    hi: 'ठीक है। कौन सी दवाई चाहिए? पत्ते पर लिखा नाम बता दीजिए।',
    en: 'All right. Which medicine do you need? Please tell me the name on the strip.',
  },
  whichOf: (medicines: string[]): Line => ({
    hi: `ठीक है। कौन सी दवाई चाहिए, ${medicines.join(' या ')}?`,
    en: `All right. Which one do you need, ${medicines.join(' or ')}?`,
  }),
  callingTo: (name: string): Line => ({
    hi: `ठीक है, मैं ${name} को फ़ोन लगा रही हूँ। एक पल रुकिए।`,
    en: `All right, I'm calling ${name}. One moment.`,
  }),
};

type About = Pick<Incident, 'kind' | 'summary' | 'summaryHindi' | 'startedAt'>;

export const phrases = {
  question: ({ kind }: Pick<Incident, 'kind'>, parent: string, language: Language): string => {
    if (language === 'hi') {
      return kind === 'emergency'
        ? `मैं Huddle बोल रही हूँ। ${parent} को तुरंत मदद चाहिए। मदद करने के लिए 1 दबाइए।`
        : `मैं Huddle बोल रही हूँ। ${parent} आपसे बात करना चाहते हैं। बात करने के लिए 1 दबाइए।`;
    }
    return kind === 'emergency'
      ? `This is Huddle. There is an emergency with ${parent}. Press 1 to take charge.`
      : `This is Huddle. ${parent} wants to talk to you. Press 1 to connect.`;
  },

  noKey: { hi: 'कोई बटन नहीं दबाया गया। नमस्ते।', en: 'No key was pressed. Goodbye.' },

  briefing: (incident: About, language: Language): string => {
    const connecting = language === 'hi' ? 'अब मैं आपको जोड़ रही हूँ।' : 'Connecting you now.';
    if (incident.kind !== 'emergency') return connecting;
    const minutes = Math.round((Date.now() - incident.startedAt.getTime()) / 60_000);
    if (language === 'hi') {
      return `${incident.summaryHindi} यह ${minutes < 1 ? 'अभी-अभी' : `${String(minutes)} मिनट पहले`} हुआ। ${connecting}`;
    }
    const ago = minutes < 1 ? 'just now' : minutes === 1 ? '1 minute ago' : `${String(minutes)} minutes ago`;
    return `${incident.summary} This was ${ago}. ${connecting}`;
  },

  alreadyHandled: (helper: string | undefined, parent: string, language: Language): string => {
    if (language === 'hi') return helper ? `${helper} पहले से ${parent} की मदद कर रहे हैं। धन्यवाद।` : 'अब मदद की ज़रूरत नहीं है। धन्यवाद।';
    return helper ? `${helper} is already helping ${parent}. Thank you.` : 'This alert is no longer active. Thank you.';
  },

  parentNotAnswering: (parent: string, { home, spareKey }: { home: string; spareKey: string }, language: Language): string => {
    if (language === 'hi') {
      const where = `${home && ` पता है: ${home}.`}${spareKey && ` घर की दूसरी चाबी: ${spareKey}.`}`;
      return `${parent} फ़ोन नहीं उठा रहे हैं। कृपया तुरंत उनके पास जाइए, या किसी को भेजिए।${where} अगर उन तक न पहुँच पाएँ, तो 1 1 2 पर call कीजिए।`;
    }
    const where = `${home && ` The address is ${home}.`}${spareKey && ` The spare key: ${spareKey}.`}`;
    return `${parent} is not answering his phone. Please go to him, or send someone, right away.${where} If you can't reach him, call 1 1 2.`;
  },
};
