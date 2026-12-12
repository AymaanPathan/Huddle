# Phone Care Assistant: Product Overview and Workflows

December 9, 2026 · @aymaan

## What it is

A phone number for parents who live alone, and a care plan for the family that lives far away.

The parent calls one number and talks normally, in Hindi, English or a mix. No app, no smartphone needed. It works on a keypad phone or a landline.

The family uses a web dashboard to write the care plan in plain words and see everything that happens.

## Who it is for

- **The parent:** an older person living alone who can make a phone call but can't use apps.
- **The family:** children and relatives who live in another city or country and worry about what happens if something goes wrong.

## How it works

There are three parts:

1. **Phone AI:** talks with the parent and understands what they need.
2. **Care plan engine:** decides who to call, in what order, and what to do if nobody answers.
3. **Family dashboard:** where the family writes the plan and watches what happens live.

The family writes the plan once. The phone call runs the plan whenever it's needed.

## What makes it different

1. **First to answer takes charge.** In an emergency, it rings several family members at once. The first person to press 1 handles it. Everyone else gets an SMS saying who is with Dad.
2. **A short briefing before connecting.** The person who answers hears what happened before they're joined to the call: "Your father fell in the kitchen two minutes ago. He's awake and talking. Connecting you."
3. **Knows everyone's time zone.** It won't wake up the son in California at 3 AM first if someone nearby is awake.
4. **Hindi and Hinglish on any phone.** The parent speaks naturally. No menus, no English required.
5. **Silence counts as a warning.** If the daily check-in call isn't answered, the emergency plan starts on its own, because someone who has fallen may not reach the phone.

## Example workflows

Each workflow starts with what the family types in plain words. The system turns it into steps, shows them for confirmation, and saves them.

### 1. Dad falls

**The family types:** "If Dad says he's fallen or is hurt, call me, my brother and the neighbour Sharma-ji at the same time. Whoever answers first handles it. Text the others."

**What happens:**

1. Dad calls and says "मैं गिर गया, उठ नहीं पा रहा."
2. The AI keeps him calm: "I'm getting help now. Stay where you are."
3. Three phones ring at once.
4. Priya presses 1 first. She hears the briefing and is connected to Dad.
5. Rahul and Sharma-ji get an SMS: "Priya is with Dad now."
6. The dashboard shows every step with the time.

### 2. Night-time emergency, family abroad

**The family types:** "If it's night in the US, call Sharma-ji first, then Priya in Bangalore. Only call Rahul if neither answers."

**What happens:**

1. Dad calls for help at 2 PM in Pune. It's 12:30 AM in California.
2. The system skips Rahul for now and calls Sharma-ji.
3. Sharma-ji doesn't answer in 30 seconds, so it calls Priya.
4. Priya answers, hears the briefing and connects.
5. Rahul gets an SMS he'll see when he wakes up.

### 3. Missed daily check-in

**The family types:** "Call Dad every morning at 9. If he doesn't pick up twice, treat it like an emergency."

**What happens:**

1. At 9:00 the AI calls: "Good morning! How are you feeling today?"
2. No answer. It tries again at 9:10.
3. Still no answer. The emergency plan from workflow 1 starts.
4. The briefing says: "Your father didn't answer his morning check-in twice. Please check on him."

### 4. Says he feels very unwell

**The family types:** "If Dad mentions chest pain, breathing trouble or feels very sick, tell him to call 112 and alert all of us right away."

**What happens:**

1. Dad says "सीने में दर्द हो रहा है."
2. The AI tells him clearly: "Please call 112 now for an ambulance. I'm also telling your family."
3. All family members get a call and an SMS at the same time.
4. The dashboard marks it as urgent.

### 5. Medicine reminder

**The family types:** "Remind Mom about her BP tablet at 8 PM. If she doesn't confirm after 3 tries, text me."

**What happens:**

1. At 8 PM the AI calls: "It's time for your BP tablet. Have you taken it?"
2. Mom says "हाँ, ले ली." The dashboard records it.
3. If she doesn't answer after 3 tries, Priya gets a text.

### 6. Wants to talk to someone

**The family types:** "If Dad asks for me and I don't pick up, text me to call him back."

**What happens:**

1. Dad says "Rahul से बात करनी है."
2. The AI calls Rahul and connects them.
3. If Rahul doesn't answer, he gets an SMS: "Dad wants to talk to you. Please call him back."
4. The AI tells Dad: "Rahul is busy right now. I've asked him to call you back."

### 7. Just home from hospital

**The family types:** "Dad just came home from hospital. For the next 14 days, check on him twice a day, at 9 AM and 7 PM. Text me a short update after each call."

**What happens:**

1. The AI calls twice a day and asks simple questions: "How are you feeling? Did you eat? Any pain?"
2. After each call Priya gets a one-line update: "Dad says he's fine, ate lunch, mild knee pain."
3. A missed call or a worrying answer starts the emergency plan.
4. After 14 days the extra check-ins stop on their own.

## Rules every workflow follows

1. **Nothing is saved without confirmation.** The family always sees the steps before they're saved.
2. **It keeps trying.** It moves down the list until someone answers or the list ends, and it tells the family if nobody was reached.
3. **The parent is never left in silence.** The AI keeps talking to them while help is arranged.
4. **Everything is recorded.** Every call, answer and SMS shows up on the dashboard with the time.
5. **It does not replace emergency services.** For serious medical emergencies, it always tells the parent to call 112.

## One line to remember

**A phone number for parents who live alone, and a care plan for the family that lives far away.**

Here's one complete example, from setup to the end of an emergency.

### The family

- **Ramesh-ji, 74:** lives alone in Vadodara, has an old keypad phone, speaks Gujarati-Hindi.
- **Rahul, his son:** lives in California.
- **Priya, his daughter:** lives in Ahmedabad, about 2 hours away.
- **Mehta-ji, the neighbour:** lives next door.

### Part 1: Setup (Rahul does this once, 5 minutes)

Rahul opens the dashboard on his laptop and adds his father's phone number and the three contacts. Then he types:

> "If Papa falls or needs help, call Priya and Mehta-ji together. Whoever answers first handles it. Don't call me if it's night in California, just text me. Call Papa every morning at 9."
> 

The system turns this into steps and shows them:

> ✅ **Emergency:** ring Priya and Mehta-ji at the same time
> 
> 
> ✅ **First to press 1** takes charge
> 
> ✅ **Others** get an SMS
> 
> ✅ **Rahul:** call if it's daytime in California, text if it's night
> 
> ✅ **Daily check-in:** 9:00 AM. If he doesn't answer twice, start the emergency plan
> 

Rahul clicks **Confirm**. The care plan is saved.

**Behind the scenes:** the AI model turned his sentence into a structured plan and saved it in the database.

### Part 2: The emergency (a Tuesday, 3:40 PM in Vadodara)

**3:40:00 PM** Ramesh-ji slips in the bathroom. He can reach his phone, so he gives a missed call to the saved number.

> *Behind the scenes:* Twilio receives the call. Your code rejects it without answering, so he isn't charged, and notes his number.
> 

**3:40:05** His phone rings. He answers.

> **AI:** "Namaste Ramesh-ji, main aapki madad ke liye hoon. Bataiye kya hua?"
> 
> 
> **Ramesh-ji:** "Bathroom mein gir gaya hoon… uth nahi pa raha."
> 
> **AI:** "Main abhi Priya ji aur Mehta ji ko bula rahi hoon. Aap hilna mat, main aapke saath hoon."
> 

> *Behind the scenes:* speech to text turns his words into text, the AI model decides "fall = emergency", and text to speech speaks the reply in Hindi.
> 

**3:40:15** The system checks the care plan: it's 2:10 AM in California, so it texts Rahul instead of calling. **Priya's and Mehta-ji's phones ring at the same time.**

**3:40:25** Priya answers and hears:

> "Ramesh-ji ke liye emergency hai. Press 1 to take charge."
> 

She presses 1. Mehta-ji's phone stops ringing.

**3:40:28** Priya hears the briefing:

> "Aapke papa bathroom mein gir gaye hain, 1 minute pehle. Woh hosh mein hain aur baat kar rahe hain. Connecting you now."
> 

**3:40:35** Priya and her father are on the same call.

> **Priya:** "Papa, main hoon. Mehta uncle aa rahe hain."
> 

**3:40:36** Two SMS messages go out:

> To **Mehta-ji:** "Priya is handling Ramesh-ji's emergency. Please go check on him, he's in the bathroom."
> 
> 
> To **Rahul:** "Papa fell at 3:40 PM IST. Priya is with him on the phone. Mehta-ji notified."
> 

**3:44** Mehta-ji reaches the flat and helps Ramesh-ji up.

### Part 3: What Rahul sees when he wakes up

The dashboard shows every step with the time:

| Time | What happened |
| --- | --- |
| 3:40:00 | Missed call from Papa |
| 3:40:05 | AI called back, Papa said he'd fallen |
| 3:40:15 | Rang Priya and Mehta-ji. Texted Rahul (night in California) |
| 3:40:25 | Priya pressed 1 and took charge |
| 3:40:35 | Priya connected to Papa |
| 3:40:36 | SMS sent to Mehta-ji and Rahul |

Rahul calls Priya in the morning, and he already knows everything.

### The bonus case: what if he couldn't reach the phone?

Say he fell at night and couldn't reach the phone at all.

- **9:00 AM:** the daily check-in call. No answer.
- **9:10 AM:** a retry. No answer.
- **9:10:30:** the emergency plan starts on its own. Priya and Mehta-ji are called, and the briefing says: *"Ramesh-ji didn't answer his morning check-in twice. Please check on him."*

He gets help even though he never asked for it.

### The whole product in one picture

**Rahul writes the plan once** → **Papa gives a missed call or misses a check-in** → **the AI understands** → **the right people are called at the same time** → **the first to answer takes charge, hears the briefing and connects** → **everyone else is told** → **everything is recorded on the dashboard.**

It took **35 seconds** from the missed call to Priya talking to her father, and Ramesh-ji never had to touch a smartphone.

Every workflow is built from **three parts**: **when** it starts, **what to check**, and **what to do**. A family can combine them however they like, just by typing.

### The 3 building blocks

**1. When (the trigger)**

- Dad says something ("I've fallen", "I feel sick", "call Priya")
- Dad gives a missed call
- A set time arrives (9 AM check-in, 8 PM medicine)
- Dad doesn't answer a scheduled call
- Nobody answered an emergency call

**2. Check (the condition)**

- What time is it where each person lives? (day or night)
- Is it a weekday or the weekend?
- Who answered and who didn't?
- How many tries so far?
- How serious does it sound? (fall, pain, just lonely)

**3. Do (the action)**

- Call one person, or several at once
- Call people one after another
- Play a briefing and connect them to Dad
- Send an SMS
- Tell Dad to call 112
- Call Dad back later
- Record it on the dashboard

### Types of workflows families can create

**1. Emergency**

> "If Dad falls, call Priya and Mehta-ji together. First to answer handles it."
> 

**2. Time-zone aware**

> "Don't call Rahul between 11 PM and 7 AM California time. Text him instead."
> 

**3. Daily check-in**

> "Call Mom at 9 AM every day. If she doesn't answer twice, treat it as an emergency."
> 

**4. Medicine reminder**

> "Remind Dad about his BP tablet at 8 PM. If he doesn't confirm after 3 tries, text me."
> 

**5. Feeling unwell**

> "If Dad mentions chest pain or breathing trouble, tell him to call 112 and alert everyone."
> 

**6. Wants to talk to someone**

> "If Mom asks for me and I don't answer, text me to call her back."
> 

**7. Short-term care plan**

> "For 14 days after hospital, check on Dad at 9 AM and 7 PM and text me an update."
> 

**8. Weekend or special-day rules**

> "On weekends, call my brother first because I'm travelling."
> 

**9. Escalation chain**

> "Call me. If I don't answer in 30 seconds, call my brother. If he doesn't answer, call Mehta-ji."
> 

**10. Daily summary**

> "Text me every night at 9 PM: did Dad take his medicine, and how was he today?"
>