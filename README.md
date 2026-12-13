# BoliQC: voice-first quality inspection for Indian machine shops

[![Check](https://github.com/Chaitanya-go/BoliQC/actions/workflows/check.yml/badge.svg)](https://github.com/Chaitanya-go/BoliQC/actions/workflows/check.yml)

**Scaler × Wispr Flow: India Runs on Voice Hackathon 2026 · Theme: Livelihoods and small business**

**Live demo: https://boli-qc.vercel.app** (open in Chrome or Edge; no sign-in, no keys)

**Demo video (2:53): https://youtu.be/ctDocAF6nz8**

A QC patrol inspector holds a micrometer in oily hands beside a running CNC machine and says, in Hinglish:

> "Machine teen, batch 409, part number six, bore diameter 42 point 08 — **nahi ruko**, 42 point 03, pass hai"

BoliQC drops the retracted 42.08, records the inspector's own "pass", cross-checks 42.03 against the drawing spec, and types a clean English row into the inspection sheet at the cursor: `CNC-03 | B409 | 6 | Bore Ø | 42.00 ±0.05 mm | 42.03 | +0.03 | PASS`. It plays a short chime and logs a timestamp plus a SHA-256 hash of the spoken audio. No typing, no new app, and no readings faked from memory at 5:30 PM.

## Run it

```bash
git clone https://github.com/Chaitanya-go/BoliQC.git
cd BoliQC
docker compose up
```

Open **http://localhost:3000** in **Chrome or Edge**. No API keys and no `.env` file are needed: speech then uses Chrome's recogniser. For Sarvam's Indian speech recognition, put `SARVAM_API_KEY=...` in `.env.local` (see `.env.example`); the key is read by the server only. The first build takes 1–3 minutes, and the tests run during the build.

Without Docker: `npm install` then `npm run dev` (Node 20+). Run the tests with `npm test`.

## Try it

| Action | How |
|---|---|
| Speak one reading | **Hold** the mic button (or the **spacebar**), speak, release |
| Hands-free patrol | Hold the mic and **slide up to lock** (or press **L** while holding the spacebar). Tap ■ to stop |
| No microphone? | Click the **demo phrases** at the bottom. They go through exactly the same engine |
| Your factory's own checks | **Dimensions** (above the sheet): add what your shop measures, the words inspectors say for it ("chabi" for keyway), and optionally nominal ± tolerance. Anything not listed still logs under the name said before the number: "PCD 80.1 ok" → PCD |
| Big-glance view | **Patrol mode**: last reading in huge digits, colour = verdict, drift trend |
| Get the data out | **.xlsx** (a real Excel file with colours and an audit sheet) or **Copy for Sheets** (paste into Google Sheets) |

The demo phrases cover: a normal reading · a self-correction · out of spec (rework + shift-lead alert) · an impossible reading of 420.3 (blocked, with *"Reading confirm karo — 42.03 hai kya?"*; answer "haan") · coworker chatter (ignored) · Devanagari input · a visual defect (PDI/IQC templates).

## Features

Everything below works today in the live demo.

**Capture**
- Hold to talk (mic button or spacebar); slide up, or press **L**, to lock the mic for a hands-free patrol
- Speech in Hinglish, Indian English or Hindi (en-IN / hi-IN recognition), and Devanagari text
- A sentence split by a short pause is joined back together; the pill shows live what the mic is hearing
- The same engine takes demo phrases and typed text ("Or type what you'd say")
- The mic is muted while the app speaks, so it never logs its own voice

**Understand**
- Numbers in Hindi and English words, digit by digit, or as digits: "char sau nau" → 409, "bayalis point zero teen" → 42.03
- Self-correction: "nahi / ruko / galat / sorry" drops the last value and takes the next one
- Mishearing repair for what Chrome gets wrong on a shop floor ("board" → bore, "fell" → fail, "batch 4 0 9" → 409), and it checks the recogniser's other guesses for the one that makes a valid reading
- Chatter is ignored: "chai peene chalein kya", "5 minute", "100 rupaye" are never taken as readings
- Patrol memory: machine, lot and part carry over between sentences; moving to a different machine asks for its lot instead of reusing the old one

**Decide and check**
- Status is what the inspector said (PASS / REWORK / FAIL); the drawing spec only cross-checks it, and a disagreement is flagged, never silently overruled
- No result said → the spec fills it in, marked "(auto)"; no spec → left blank for the inspector
- Oversize and undersize are judged per feature: an undersize bore can be reworked, an oversize bore is scrap (and the other way round for an OD)
- Impossible values (420.3 on a 42 mm bore) are held back with one short question and a suggested value; "haan" accepts it, saying the right number replaces it, "nahi" discards it
- Only what is missing is asked for, in one short Hinglish question (for example the lot number, or the machine number when "machine" was heard but its number was not); readings said in the same breath wait for the answer

**Your factory's own checks**
- **Dimensions editor**: each shop adds what it measures, the words its inspectors use ("chabi" for keyway) and the nominal ± tolerance, once; it is kept for every later shift
- Any name works, even an unlisted one: whatever is said right before the number becomes the dimension ("PCD 80.1 ok" → PCD). A word that isn't a machining term ("Japan 0.10", chhappan misheard) is asked about once instead of logged
- Factory words match however Chrome spells them ("chaabi" typed in the editor, "chabi" heard)
- Three templates: In-process CNC patrol (hourly checks beside running machines), Final visual PDI (visual defects and key dimensions) and Incoming IQC (raw-material bar checks)

**Records and proof**
- An editable sheet: edit any cell, add, delete and rename rows and columns, drag a column by its ⋮⋮ grip (or Alt + ← / →) to reorder it; it is auto-saved in the browser and the exports follow the new order
- Correct a logged row by voice: "arre nahi, length 119.08" fixes the last Length row of this part ("nahi, 15.02" alone fixes the last row); the old value stays in the note and the audit trail
- A **How to use** card (top bar; opens by itself on a first visit): what BoliQC does, how to speak to it, and phrases with a Try button that run through the same engine as the mic. A test checks every phrase does what the card says
- Drawing check, like check digits in warehouse voice picking: a reading with more decimals than the gauge shows, or far outside the tolerance, is read back instead of logged
- Say "inspector Chaitanya" (or "inspector ka naam … hai", or in Devanagari) to fill the Inspector column of every row from then on; a reading can follow in the same breath
- Voice undo: "peeche karo" or "undo karo" deletes the last voice row (again for the one before); rows typed by hand are never touched, and the deletion is kept in the audit trail
- Custom columns are filled by voice too: a column named "Operator" picks up "operator Suresh", and every row after that carries it (like Inspector)
- Every reading gets a timestamp and a SHA-256 hash of the spoken audio (audit sidecar)
- A speech log of the last 10 minutes shows what was heard and what happened to it
- Export to a real **.xlsx** (colours plus an audit sheet) or **Copy for Sheets**; a proof-of-concept Chrome extension types rows into an open Google Sheet

**Alerts and views**
- Shift-lead alerts for out-of-tolerance readings ("Tool offset check karo"), with **Copy for WhatsApp**
- Tool-wear (drift) warning when three readings on the same machine and dimension creep the same way past half the tolerance ("+0.01 → +0.02 → +0.04, insert check karo")
- **Patrol mode**: the last reading in huge digits, colour = verdict, with the trend for that machine
- Silent by default: a soft chime = logged, a double beep = out of tolerance, silence = ignored; the one spoken question uses an Indian voice (Hindi prompts in Devanagari) or stays silent, never a US/UK voice
- Light, dark and auto themes

**Works on the devices shops have**
- Chrome and Edge on laptops, desktops and Android phones
- Fixes for "mic shows active but hears nothing": the audio recorder starts only after speech recognition has the mic, never on phones, and the mic restarts itself after silence
- Clear messages for browsers that can't do live speech: the WhatsApp in-app browser, Brave, Opera, Firefox

## How it works

```
Mic ─► Silero line cutter ─► /api/stt ─► Sarvam ─┐  (main engine, when the server has a key)
Mic ─► Web Speech API (en-IN / hi-IN) ────┤  (fallback, automatic)
Demo buttons / typed box ─────────────────┤ transcript
                                       ▼
            ┌──────── src/engine (pure TypeScript, no AI model, ~0.2 ms) ────────┐
            │ normalizer   Hinglish + Devanagari numbers → digits                  │
            │              "char sau nau" → 409, "bayalis point zero teen" → 42.03 │
            │ mishear      fixes what Chrome mishears: board→bore, fell→fail,      │
            │              "batch 4 0 9"→409; picks the best of Chrome's guesses   │
            │ slotFiller   machine · lot · part · dimension · value · tolerance    │
            │              retraction stack: "nahi / ruko / galat / sorry" pops    │
            │              the last value and re-opens that slot                   │
            │ validator    Status = what the INSPECTOR said (PASS/FAIL/REWORK).    │
            │              Drawing spec only cross-checks it: a mismatch adds a    │
            │              note + alert, never overrules. No result said → spec    │
            │              fills it, marked "(auto)"; no spec → left blank.        │
            │              impossible values blocked with a suggested fix,         │
            │              missing lot → one short Hinglish question               │
            └──────────────────────────────────────────────────────────────────────┘
                                       ▼
   Sheet (editable, auto-saved) · earcons · patrol view · drift and out-of-spec alerts
   · audit log (timestamp + SHA-256 of the audio clip) · .xlsx / TSV export
```

**Why no AI model in the number path?** An LLM adds 1–3 s of latency, costs money per reading, can round or invent decimals, and adds conversational filler. Inspection numbers need to be exact and repeatable, so the parser is deterministic and covered by 238 unit tests (in `src/engine/`, `src/voice/`, `src/sheet/` and `src/controller.test.ts`), including adversarial inputs such as "-42.03", "42..03" and chatter like "machine chal rahi hai, 5 minute me". A benchmark of 62 realistic Chrome transcripts of one reading (`src/engine/mishear.benchmark.test.ts`) logs 58 correctly in one go, up from 30 before the mishearing repair. Every push runs those tests plus `docker compose up` on GitHub (badge above).

**Feedback is silent by default.** A soft chime means logged, a double beep means out of tolerance, silence means chatter was ignored. The app speaks only one short question, and only when a reading can't be trusted. The mic is muted while it speaks so it never logs its own voice.

## Tests

238 automated tests run with `npm test` (Vitest), on every push (GitHub Actions) and inside every Docker build.

| File | Tests | What it checks |
|---|---|---|
| `src/engine/engine.test.ts` | 75 | **Parser unit tests.** Spoken numbers (English, Hindi, Devanagari, digit by digit, "42 point 03", "four o nine"), real Sarvam transcripts (translit spellings, the Hindi full stop "।"), where a number ends ("four forty two" is 4 and 42; a Hindi-to-English switch or a 4th decimal starts a new number), slot filling, self-correction, chatter, the validator's PASS / REWORK / FAIL logic and spec cross-check, impossible values, missing-lot questions, patrol memory, and a speed check (well under 1 ms per sentence) |
| `src/engine/mishear.test.ts` | 28 | **Mishearing repair.** Common Chrome mishearings still log the right row; the repairs stay narrow (everyday words are never changed); the recogniser's alternative guesses are tried in order |
| `src/engine/factory.test.ts` | 14 | **Factory dimensions.** Any dimension name works; a shop's own words and specs from the Dimensions editor are used; a new machine never reuses the old lot |
| `src/engine/recording.test.ts` | 7 | **Regression tests from a real recording.** Sentences Chrome actually misheard during a demo recording, each pinned so it can't come back |
| `src/engine/mishear.benchmark.test.ts` | 1 | **Benchmark.** 62 realistic Chrome transcripts of one reading: 58 are logged correctly in one go (30 before the mishearing repair); the 4 that aren't are listed with the reason |
| `src/voice/feedback.test.ts` | 8 | **Spoken question.** Picks an Indian voice (Google Hindi first, then Windows Hindi, then Indian English), never a US/UK one, and words the prompts in Devanagari for a Hindi voice |
| `src/voice/silero.test.ts` | 8 | **Sarvam engine: Silero line cutter.** A line keeps 1 s before it (so Sarvam hears the first word) and 0.5 s after; noise Silero scores as non-speech is never a line; a short pause inside a line keeps it together and a 1.3 s pause ends it; a lone short word ("lot") is kept, a 0.05 s blip dropped; non-stop speech is cut at 15 s; the quiet after a line becomes the next line's lead-in |
| `src/voice/vad.test.ts` | 7 | **Sarvam engine: cutting the mic into lines.** Two lines over steady machine noise become two clips of the right length; a cough is not a line; a short pause inside a line keeps it together; non-stop talk is cut at the maximum length; noise that gets louder raises the bar instead of becoming a line; 48 kHz → 16 kHz; WAV header |
| `src/voice/usage.test.ts` | 2 | **Sarvam usage counter.** Seconds and lines sent today add up and start again the next day; the estimate is ₹30 per hour plus 18% GST |
| `src/voice/sarvam.test.ts` | 3 | **Sarvam engine: one clip to text.** Text comes back trimmed; no key / server down / offline switches to Chrome; a rate limit asks for the line again but stays on Sarvam |
| `server/stt.test.ts` | 5 | **The /api/stt route.** Says whether the server has a key without revealing it; no key → 503; the clip goes to Sarvam with the key in the header, translit mode and the shop's keyterms; errors come back short with no key in them; missing or huge clips are refused before calling Sarvam |
| `src/voice/speech.test.ts` | 9 | **Device support and hands-free in noise.** Desktop Chrome, Android, iPhone, the WhatsApp in-app browser, Brave / Opera and Firefox each get the right behaviour or message. In noise, words Chrome shows but never finishes are sent after 2 s and listening restarts (no Stop/Lock needed); while the app asks a question, its own words are dropped but the inspector's are kept |
| `src/sheet/export.test.ts` | 2 | **Export.** TSV follows the edited columns; the .xlsx is read back to check numbers and colours survive |
| `src/controller.test.ts` | 64 | **Confirmation question and hands-free pieces.** Chatter while "confirm karo" is open keeps the held reading; "haan" then logs it, "nahi" or a new reading drops it; "four 42.01" asks "Bore 42.01 hai kya?". Lock-mode clips from real recordings: a reading cut after "point" waits for its decimals, "Lot." waits for the number, a new machine asks for its lot, chatter that mentions the machine is ignored (also in Devanagari), several readings in one clip each get a row, a correction is never split, and a half-finished reading expires after 20 s. From the lock-mode test of 6 Dec: "machine paanch" heard as "machine part" asks "Machine number?" and holds the rest of the breath until the answer (never the old machine); "119 98" asks "119.98 hai kya?" instead of logging 119; an unfamiliar name ("Japan 0.10") is confirmed once; "part do" and a defect start a new reading; "chappann", "kharch" and "kharo che" are understood. From the retest the same afternoon: "lot 4 or 9" is lot 409; a new reading never answers a confirm question; "dep" waits for its number and a scratch said with a reading keeps its own "reject"; talk that says "lot 2" doesn't change the lot; readings said while "Machine number?" is open wait for the answer (60 s), and a bare number is read back ("Machine 2 hai kya?") before it's used. From the noisy test of 10 Dec: "machine parts / pass / part lot" is machine 5 (how Chrome writes "machine paanch"); "machine 3 not 409" is lot 409; talk with a number in it doesn't answer a confirm question; "depth 115.02" suggests 15.02. From the first complete test of 11 Dec: a whole number on a tight spec ("length 120", Chrome dropped "point zero paanch") is held until the decimals come; "1205" and "115.2" suggest 120.05 and 15.02 (the lost zero); "bore 420" asks for the full reading instead of guessing 42.00; "nahi 420.8" during a question asks about 42.08 for the same reading; "machine 3409" is machine 3, lot 409; "lot 49" then "409" corrects the lot; "arre nahi, length 119.08" after logging corrects that row. Voice undo: "peeche hato" / "undo" (Chrome spellings and Devanagari) deletes the last voice row, never a typed row or a word inside talk, withdraws its alert and is kept in the audit trail. Drawing check: more decimals than the gauge shows (Sarvam's "point zero teen paanch" for "…teen pass" = 42.035) asks "42.03?"; a reading more than 10 tolerances off is read back once; a trailing zero and a real out-of-spec reading log straight away |

The GitHub Actions workflow (`.github/workflows/check.yml`) also type-checks and builds the app, then starts it with `docker compose up` (with no `.env` file) and checks that the page and its assets are served.

## Project layout

```
src/engine/      parser (normalizer, mishear, slotFiller, validator, templates, vocabulary) + tests
src/voice/       speech engines (Chrome wrapper, Sarvam client + live line cutter), audio recorder + hashing, earcons / spoken prompt
server/stt.ts    /api/stt: adds the Sarvam key and forwards one clip (dev server and Vercel)
api/stt.ts       Vercel function wrapper for server/stt.ts
src/sheet/       .xlsx and TSV export + tests
src/components/  TopBar, ContextBar, Grid, DimensionsEditor, SidePanel, PatrolView, VoicePill (drag-to-lock), DemoBar, ErrorBoundary
src/controller.ts  one handler for every utterance (mic and demo buttons use the same path)
src/sheetsLink.ts  hands each logged row to the optional Chrome extension
chrome-extension/  proof of concept: sends voice-logged rows into an open Google Sheet (see its README)
src/store.ts       shared state, auto-saved to browser storage
```

## What it depends on (and what happens if it fails)

| Dependency | Used for | If it is unavailable |
|---|---|---|
| Sarvam saaras:v4 (via our `/api/stt`) | Main speech engine when `SARVAM_API_KEY` is set: Hindi, English and mixed, biased towards the shop's words (keyterms). The app cuts the mic into one clip per line with the Silero speech detector (speech vs machine noise, runs in the browser; the loudness rule if it can't load), the server adds the key | About ₹30 per hour of speech; needs internet. Falls back to Chrome by itself if Sarvam can't be reached |
| Browser Web Speech API (Chrome/Edge) | Fallback speech-to-text, free, no key | Needs internet (Chrome sends audio to Google's speech service). Demo phrases and manual typing still work. Roadmap: on-device Whisper / IndicConformer |
| Browser storage | Auto-save | Falls back to in-memory storage; export to .xlsx anytime |
| `exceljs` | .xlsx export | Copy-for-Sheets (TSV) still works |
| Web Audio, speechSynthesis | Earcons and the one spoken question | The on-screen colours and messages carry the same information |

Optional keys are listed in `.env.example`. Without them the app runs on Chrome speech, and the footer says which engine is in use, and how much audio Sarvam was sent today with an estimated cost (*"Speech: Sarvam · Chrome as fallback"* or *"Speech: Chrome · Sarvam key not set on this server"*). On Vercel, set `SARVAM_API_KEY` in the project's environment variables; `api/stt.ts` reads it. The Docker image is static (nginx), so it uses Chrome speech.

## Known limits (prototype)

- Data is saved per browser. A production version would add a sync server so supervisors see every inspector's sheet, with the audit log stored server-side where it can't be edited.
- Live recognition quality for Hinglish numbers depends on the browser's recogniser. Saying decimals as "point" with English digits works best.
- The WhatsApp shift-lead alert is shown in the app (mock), not sent.
