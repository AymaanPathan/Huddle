# Huddle

**A phone number for parents who live alone, and a care plan for the family that lives far away.**

The parent calls one number and talks normally in Hindi, English or a mix of both, on any phone, including a keypad phone or a landline. In an emergency, Huddle rings several family members at once. The first to press 1 takes charge, hears a short briefing and is connected to the parent. Everyone else gets an SMS.

Built for the [Twilio Voice AI Hackathon](https://twilio.devpost.com/) (Track 1: The Voice AI Agent).

> 🚧 Work in progress. See [docs/project.md](docs/project.md) for the full product.

## Repository layout

| Folder | What's in it |
|---|---|
| `backend/` | Node.js + Express server that handles Twilio voice webhooks |
| `frontend/` | Family page: circles, their people, their workflows and what happened (React, TypeScript) |
| `docs/` | Product overview |

## How it works

Any family can use Huddle. Each family **creates an account** (name, email and password) and sees only its own circles.

Everything is organised in **circles**. A circle is one person you look after (a parent, say) and the people who help them. An account can have as many circles as it needs. Each circle is set up in four steps on the family page:

1. **Info**: who the circle is for. Name, what Huddle calls them, phone, language, home, spare key, medicines, pharmacy and who pays.
2. **People**: everyone who helps. Each person has an identity (name, relation, phone, language, city) and a job in the circle ("lives next door, has the spare key").
3. **Workflows**: what Huddle should do, written in plain English. Huddle turns each one into steps, shows them to you, and runs them on real calls and texts. Make as many as you need, and turn each one on or off.
4. **Activity**: every run of every workflow. Who was called, who said yes, what was said on the call, and how it ended.

Huddle tells circles apart by the phone number of the person they look after, so that number can be in only one circle. When that phone calls the Huddle number, that circle's workflows run.

## How to start

There are two separate programs. Start each in its own terminal. You need Node.js 22.13 or newer, a paid (upgraded) Twilio account with a phone number, [ngrok](https://ngrok.com/download), and an API key for at least one AI ([NVIDIA](https://build.nvidia.com), [Groq](https://console.groq.com/keys) or Claude).

| | Folder | Command | Port |
|---|---|---|---|
| **Backend**: phone calls, AI, data | `backend/` | `npm run dev` | 3000 |
| **Frontend**: the family page | `frontend/` | `npm run dev` | 5180, open in the browser |

1. Copy `backend/.env.example` to `backend/.env.paid`, and fill in the Twilio keys and at least one AI key.
2. Start a tunnel and copy the `https://…ngrok-free.app` URL into `.env.paid` as `PUBLIC_URL`:
   ```bash
   ngrok http 3000
   ```
3. Start the backend:
   ```bash
   cd backend && npm install && npm run dev
   ```
4. Point your Twilio number at the backend (again whenever the ngrok URL changes):
   ```bash
   npm run webhook:paid
   ```
5. Start the family page, and open http://localhost:5180:
   ```bash
   cd frontend && npm install && npm run dev
   ```
6. Create an account, make a circle and go through the four steps.
7. Call your Twilio number from the phone you entered in step 1. The call is rejected (so it's free) and Huddle calls back within a few seconds.

To test cheaply, set `SEND_SMS=false` in `.env.paid`: the Activity page still shows each text. `MAX_CALLS_PER_HOUR`, `MAX_TEXTS_PER_HOUR` and `MAX_CALL_MINUTES` cap what a mistake can cost.

### Choosing the AI

`AI_PROVIDER` is a list, tried in order. With `nemotron-lightning,groq`, Groq answers when NVIDIA fails or says nothing for 6 seconds, and NVIDIA is left alone for 2 minutes.
Each AI has its own file in `backend/src/ai/providers/`: `nemotron-lightning`, `nemotron-bolt`, `glm-flash`, `groq` and `claude`.

### Useful scripts (in `backend/`)

| Command | What it does |
|---|---|
| `npm run dev` | Start the backend with auto-reload |
| `npm run tunnel` | Start ngrok on port 3000 |
| `npm run webhook:paid` | Point the Twilio number at the backend |
| `npm test` | Run the tests (no real calls or messages) |
| `npm run check` | Type-check, lint and test |
| `npm run lint:fix` | Auto-fix lint issues |
| `npm run build` / `npm start` | Compile the backend to `dist/` and run it |

### What happens in an emergency

1. The AI understands that the parent has fallen or is unwell, and keeps talking with them.
2. Huddle rings the circle in the order the workflow says. Anyone asleep in their time zone is texted instead, or called last.
3. The first person to press 1 takes charge and hears a short briefing. The other phones stop ringing and get an SMS.
4. The helper and the parent are joined in a Twilio Conference. If the helper leaves first, the AI comes back.
5. If nobody answers, everyone is texted and the parent is told what to do.

### Everyday needs

"BP ki dawai khatam ho gayi" becomes a saved huddle: what is needed, how urgent it is and who to ask. The best person gets one SMS with the medicine's name, the pharmacy, the address and who pays. Who is asked first comes from the circle's workflows, then skills, then who lives nearby; anyone asleep comes last. It stays open on the Activity page until someone marks it done.

The AI only understands the situation. What the parent is told about calls, texts and 112 is fixed wording. Who gets called, and when, is decided by ordinary tested code in `backend/src/care/`.

## Built with

- Twilio Programmable Voice and **ConversationRelay** (real-time speech-to-text and text-to-speech over WebSocket), with Deepgram transcription and ElevenLabs voices
- A switchable AI for the conversation: NVIDIA Nemotron and GLM, Groq or Claude (set `AI_PROVIDER`), with a backup if one fails, streamed token by token so speech starts quickly
- Twilio **Conference**, `<Gather>` and **SMS** for reaching and connecting the family
- Node.js, Express, SQLite, TypeScript, ESLint
- React, React Flow and Motion for the family page, with live updates over server-sent events

## License

[MIT](LICENSE)
