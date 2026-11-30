# BoliQC: voice-first quality inspection for Indian machine shops

[![Check](https://github.com/Chaitanya-go/BoliQC/actions/workflows/check.yml/badge.svg)](https://github.com/Chaitanya-go/BoliQC/actions/workflows/check.yml)

**Scaler × Wispr Flow: India Runs on Voice Hackathon 2026 · Theme: Livelihoods and small business**

**Live demo: https://boli-qc.vercel.app** (open in Chrome or Edge; no sign-in, no keys)

A QC patrol inspector holds a micrometer in oily hands beside a running CNC machine and says, in Hinglish:

> "Machine teen, batch 409, part number six, bore diameter 42 point 08 — **nahi ruko**, 42 point 03, pass hai"

BoliQC drops the retracted 42.08, records the inspector's own "pass", cross-checks 42.03 against the drawing spec, and types a clean English row into the inspection sheet at the cursor: `CNC-03 | B409 | 6 | Bore Ø | 42.00 ±0.05 mm | 42.03 | +0.03 | PASS`. It plays a short chime and logs a timestamp plus a SHA-256 hash of the spoken audio. No typing, no new app, and no readings faked from memory at 5:30 PM.

## Run it

```bash
git clone https://github.com/Chaitanya-go/BoliQC.git
cd BoliQC
docker compose up
```

Open **http://localhost:3000** in **Chrome or Edge**. No API keys and no `.env` file are needed. The first build takes 1–3 minutes, and the tests run during the build.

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

## How it works

```
Mic ─► Web Speech API (en-IN / hi-IN) ─┐
Demo buttons ──────────────────────────┤ transcript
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

**Why no AI model in the number path?** An LLM adds 1–3 s of latency, costs money per reading, can round or invent decimals, and adds conversational filler. Inspection numbers need to be exact and repeatable, so the parser is deterministic and covered by 132 unit tests (in `src/engine/`, `src/voice/` and `src/sheet/`), including adversarial inputs such as "-42.03", "42..03" and chatter like "machine chal rahi hai, 5 minute me". A benchmark of 62 realistic Chrome transcripts of one reading (`src/engine/mishear.benchmark.test.ts`) logs 58 correctly in one go, up from 30 before the mishearing repair. Every push runs those tests plus `docker compose up` on GitHub (badge above).

**Feedback is silent by default.** A soft chime means logged, a double beep means out of tolerance, silence means chatter was ignored. The app speaks only one short question, and only when a reading can't be trusted. The mic is muted while it speaks so it never logs its own voice.

## Project layout

```
src/engine/      parser (normalizer, mishear, slotFiller, validator, templates, vocabulary) + tests
src/voice/       speech recognition wrapper, audio recorder + hashing, earcons / spoken prompt
src/sheet/       .xlsx and TSV export + tests
src/components/  TopBar, Grid, DimensionsEditor, SidePanel, PatrolView, VoicePill (drag-to-lock), DemoBar
src/controller.ts  one handler for every utterance (mic and demo buttons use the same path)
src/sheetsLink.ts  hands each logged row to the optional Chrome extension
chrome-extension/  proof of concept: sends voice-logged rows into an open Google Sheet (see its README)
src/store.ts       shared state, auto-saved to browser storage
```

## What it depends on (and what happens if it fails)

| Dependency | Used for | If it is unavailable |
|---|---|---|
| Browser Web Speech API (Chrome/Edge) | Live speech-to-text, free, no key | Needs internet (Chrome sends audio to Google's speech service). Demo phrases and manual typing still work. Roadmap: on-device Whisper / IndicConformer |
| Browser storage | Auto-save | Falls back to in-memory storage; export to .xlsx anytime |
| `exceljs` | .xlsx export | Copy-for-Sheets (TSV) still works |
| Web Audio, speechSynthesis | Earcons and the one spoken question | The on-screen colours and messages carry the same information |

Optional keys are listed in `.env.example`. The core flow uses none of them, and the footer shows *"key not set · running local deterministic engine"*.

## Known limits (prototype)

- Data is saved per browser. A production version would add a sync server so supervisors see every inspector's sheet, with the audit log stored server-side where it can't be edited.
- Live recognition quality for Hinglish numbers depends on the browser's recogniser. Saying decimals as "point" with English digits works best.
- The WhatsApp shift-lead alert is shown in the app (mock), not sent.
