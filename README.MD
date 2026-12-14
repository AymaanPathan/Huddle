# Huddle

**A phone number for parents who live alone, and a care plan for the family that lives far away.**

The parent calls one number and talks normally in Hindi, English or a mix of both, on any phone, including a keypad phone or a landline. In an emergency, Huddle rings several family members at once. The first to press 1 takes charge, hears a short briefing and is connected to the parent. Everyone else gets an SMS.

Built for the [Twilio Voice AI Hackathon](https://twilio.devpost.com/) (Track 1: The Voice AI Agent).

> 🚧 Work in progress. See [docs/project.md](docs/project.md) for the full product.

## Repository layout

| Folder | What's in it |
|---|---|
| `backend/` | Node.js + Express server that handles Twilio voice webhooks |
| `frontend/` | Family page: how the parent is doing, live, and the care workflows (React, TypeScript) |
| `docs/` | Product overview |

## Run the backend locally

You need Node.js 22.13 or newer, a paid (upgraded) Twilio account with a phone number, an API key for at least one AI ([NVIDIA](https://build.nvidia.com), [Groq](https://console.groq.com/keys) or Claude), and [ngrok](https://ngrok.com/download).

```bash
cd backend
npm install
cp .env.example .env.paid      # then fill in your Twilio and AI keys
```

1. Start a tunnel in one terminal and copy the `https://…ngrok-free.app` URL:
   ```bash
   ngrok http 3000
   ```
2. Put that URL in `.env.paid` as `PUBLIC_URL`.
3. Start the server in a second terminal:
   ```bash
   npm run dev:paid
   ```
4. Point your Twilio number at the server (run again whenever the ngrok URL changes):
   ```bash
   npm run webhook:paid
   ```
5. Build the family page once, then restart the server. It prints a private link for the family:
   ```bash
   cd ../frontend && npm install && npm run build
   ```
   Open the link. The **Circle** page asks for the parent first, then for everyone who can help: phone, language, city and what each is good at.
   On **Workflows**, write what should happen in plain English, check the drawing and save it.
6. Call your Twilio number from the parent's phone. The call is rejected (so it's free) and Huddle calls back within a few seconds.

### Test without spending Twilio credit

1. `npm run demo`, then open http://localhost:3100. The family and the phone are pretend, the AI is real. Choose **Call Huddle**, type as the parent, and press 1 for the helpers.
2. For real calls without texts, set `SEND_SMS=false` in `.env.paid`. The family page still shows each text.
3. `MAX_CALLS_PER_HOUR`, `MAX_TEXTS_PER_HOUR` and `MAX_CALL_MINUTES` cap what a mistake can cost.

### Choosing the AI

`AI_PROVIDER` is a list, tried in order. With `nemotron-lightning,groq`, Groq answers when NVIDIA fails or says nothing for 6 seconds, and NVIDIA is left alone for 2 minutes.
Each AI has its own file in `backend/src/ai/providers/`: `nemotron-lightning`, `nemotron-bolt`, `glm-flash`, `groq` and `claude`.

### Useful scripts

| Command | What it does |
|---|---|
| `npm run dev:paid` | Start the server with auto-reload (TypeScript via tsx) |
| `npm run plan` | Write or change the care plan in plain English |
| `npm run demo` | Open the family page with a pretend family and a pretend phone (no Twilio cost) |
| `npm run chat` | Talk to the phone AI by typing (no phone call, no Twilio cost) |
| `npm run simulate` | Pretend to be Twilio and drive a full call through the local server |
| `npm run call:paid -- +91…` | Have Twilio call your phone |
| `npm test` | Run the tests (no real calls or messages) |
| `npm run check` | Type-check, lint and test |
| `npm run lint:fix` | Auto-fix lint issues |
| `npm run build` / `npm start` | Compile to `dist/` and run the compiled server |

### What happens in an emergency

1. The AI understands that the parent has fallen or is unwell, and keeps talking with them.
2. The care plan engine rings the family in the planned order. Anyone asleep in their time zone is texted instead, or called last.
3. The first person to press 1 takes charge and hears a short briefing. The other phones stop ringing and get an SMS.
4. The helper and the parent are joined in a Twilio Conference. If the helper leaves first, the AI comes back.
5. If nobody answers, everyone is texted and the parent is told what to do.

### Everyday needs

"BP ki dawai khatam ho gayi" becomes a saved huddle: what is needed, how urgent it is and who to ask. The best person gets one SMS with the medicine's name, the pharmacy, the address and who pays. Who is asked first comes from the family's workflow, then skills, then who lives nearby; anyone asleep comes last. It stays on the family page until someone marks it done.

The AI only understands the situation. What the parent is told about calls, texts and 112 is fixed wording. Who gets called, and when, is decided by ordinary tested code in `backend/src/care/`.

## Built with

- Twilio Programmable Voice and **ConversationRelay** (real-time speech-to-text and text-to-speech over WebSocket), with Deepgram transcription and ElevenLabs voices
- A switchable AI for the conversation: NVIDIA Nemotron and GLM, Groq or Claude (set `AI_PROVIDER`), with a backup if one fails, streamed token by token so speech starts quickly
- Twilio **Conference**, `<Gather>` and **SMS** for reaching and connecting the family
- Node.js, Express, SQLite, TypeScript, ESLint
- React, React Flow and Motion for the family page, with live updates over server-sent events

## License

[MIT](LICENSE)
