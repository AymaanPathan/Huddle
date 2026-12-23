# How to start Huddle

You need 4 terminal windows. Do these steps in order, every time.

## 1. Start the tunnel

```
cd D:\huddle\backend
npm run tunnel
```

Keep this window open. Look for the line that says:

```
Forwarding  https://something.ngrok-free.app -> http://localhost:3000
```

Copy the `https://...ngrok-free.app` part.

## 2. Paste the address

Open `backend\.env.paid` and replace the old address:

```
PUBLIC_URL=https://something.ngrok-free.app
```

Save the file.

## 3. Start the backend

In a new window:

```
cd D:\huddle\backend
npm run dev
```

Keep it open. If it was already running, press Ctrl+C and run it again, so it picks up the new address.

## 4. Point the Twilio number at it

In a new window:

```
cd D:\huddle\backend
npm run webhook:paid
```

You should see: `... now sends calls to https://.../voice/incoming`.

## 5. Start the web page

In a new window:

```
cd D:\huddle\frontend
npm run dev
```

Open http://localhost:5180 in your browser.

## 6. Try it

- To look around: click **Try the demo**. People there answer by themselves.
- To make a real call:
  1. Make your own space.
  2. Add your people with their real phone numbers.
  3. In **Settings**, turn on **Go live**.
  4. Call the Huddle number from the phone number you signed up with.

## Good to know

- Every time you restart the tunnel, the address changes. Do steps 1 to 4 again.
- The first time on a new computer, run `npm install` in both `backend` and `frontend` first.
