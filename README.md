# CounselIQ — Admissions Call Intelligence & Live Co-Pilot

**CounselIQ** is an AI-powered admissions counseling workspace built for multi-campus higher-education counseling teams (**Pune**, **Bengaluru**, and **Delhi NCR**). It combines a real-time call co-pilot, bilingual (English / Hindi / Hinglish) audio diarization, structured post-call CRM extraction, follow-up intelligence, and Cloud Firestore workspace persistence powered by the **Google Gemini API**.

---

## Table of Contents

- [Key Features](#key-features)
- [Tech Stack](#tech-stack)
- [Architecture Overview](#architecture-overview)
- [API Endpoints](#api-endpoints)
- [Firestore Data Model & Security](#firestore-data-model--security)
- [Project Structure](#project-structure)
- [Getting Started](#getting-started)
- [Available Scripts](#available-scripts)
- [Firebase Configuration](#firebase-configuration)

---

## Key Features

### 1. Live Co-Pilot (`WORKSPACE → Live Co-Pilot`)
- **Dual Capture Modes**:
  - **Demo Scenario Replay**: Play, pause, or step through pre-seeded multi-turn counseling conversations across campuses and languages.
  - **Live Microphone Capture**: Record live microphone audio segments via the browser `MediaRecorder` API, transcribe them via `/api/transcribe`, and feed turns into the live transcript.
  - **Manual Turn Injection**: Inject custom `Counselor`, `Student`, or `Parent` turns on the fly to test RAG responses and objection handling.
- **Real-Time RAG Cue Cards**: Queries `/api/live-assist` against the active institutional **Knowledge Base** to surface 0–3 verified policy answers with source references (`KB-XX`).
- **Live Objection Alerts**: Detects price sensitivity, placement skepticism, hostel/safety concerns, or competitor comparisons with severity and suggested counters.
- **Mandatory Counseling Checklist**: Tracks completion of the 5 core admissions checklist items (`fees`, `scholarship`, `entrance`, `placements`, `next_step`) as the call progresses.
- **One-Click Post-Call Analysis**: Converts the live session transcript into a structured CRM analysis (`AnalysisReviewCard`) and saves remarks directly onto the linked student profile.

### 2. Recording Analyzer (`WORKSPACE → Analyze Recording`)
- **Audio Upload & Bilingual Diarization**: Upload recorded call audio (`.mp3`, `.wav`, `.m4a`, `.mp4`, `.webm`, `.ogg`, etc. up to 25 MB JSON payload) for speaker-diarized transcription (`Counselor`, `Student`, `Parent`) via `/api/transcribe`.
- **Caller Context Detection**: Identifies call direction, context summary, and speaker confidence/evidence, with optional user-provided caller hints and a one-click **Counselor ↔ Student** speaker swapper.
- **Pause / Resume / Cancel Controls**: Abort-controller support for interrupting transcription or analysis jobs cleanly.
- **Structured CRM Extraction**: Generates executive summary bullets, student interests, severity-tagged concerns/objections, pending queries, owner/deadline commitments, lead temperature (`Hot` / `Warm` / `Cold`), student & parent sentiment, talk-to-listen ratio, empathy score, at-risk flag, and tailored **WhatsApp** and **Email** follow-up drafts.

### 3. Student Profiles & Queue (`STUDENT MANAGEMENT → Student Profiles`)
- **Multi-Campus Lead Directory**: Search by student, parent, course, or counselor, and filter by **Lead Temperature** (`Hot`, `Warm`, `Cold`) or **Campus** (`Pune`, `Bengaluru`, `Delhi NCR`).
- **Add Student / New Lead**: Create new existing-student or enquiry/lead profiles directly from the directory.
- **AI 30-Second Pre-Call Brief**: Synthesizes a student's multi-call history via `/api/followup-plan` into a concise pre-call brief, priority talking points, unresolved blockers, "do not pitch" guardrails, and recommended follow-up window.
- **Full Call Dossier & Commitment Tracking**: Inspect past call transcripts, toggle commitment statuses (`Pending` ↔ `Completed`), copy follow-up drafts, or jump directly into a Live Co-Pilot call for that student.

### 4. Student Success Radar (`STUDENT MANAGEMENT → Success Radar`)
- **Commitment Accountability**: Surfaces all `Overdue` and `Pending` commitments across counselors and campuses with one-click completion toggles and sidebar badge counts.
- **At-Risk Escalation Feed**: Highlights students flagged with `atRiskFlag: true` alongside the underlying risk rationale for immediate intervention.
- **Counselor Coaching Metrics**: Aggregates per-counselor call volume, average talk-to-listen ratio, empathy score, mandatory checklist compliance percentage, and overdue commitment counts.

### 5. Centre Intelligence & Knowledge Base (`INTELLIGENCE → Centre Intelligence`)
- **Top Objections Across Centres**: Dynamically ranks objection topics and high-severity counts across all analyzed call records.
- **Multi-Campus Pipeline Breakdown**: Compares student counts, call volume, lead temperature distribution (`Hot` / `Warm` / `Cold`), at-risk students, and Hinglish call share across Pune, Bengaluru, and Delhi NCR.
- **Live Knowledge Base Manager**: Filter policy cards by campus and add new verified institutional facts (`Fees`, `Hostel`, `Scholarships`, `Placements`, `Admissions`, `Campus Life`) that immediately ground Live Co-Pilot RAG cue cards.

### 6. FastAPI Blueprint (`INTELLIGENCE → FastAPI Blueprint`)
- In-app architectural blueprint with copyable reference code for migrating or extending the backend into a standalone Python 3.11 + FastAPI WebSocket service, Pydantic v2 schemas, and a `PyAudioWPatch` WASAPI dual-channel desktop loopback agent.

### 7. Additional Workspace Utilities
- **Authentication & Local Demo Fallback** (`AuthScreen`): Supports Firebase Email/Password sign-in, account creation, password reset, and Google Sign-In (`signInWithPopup`). When Firebase environment variables are not configured, users can launch directly into **Local Demo Mode** backed by `localStorage` and multi-campus seed data.
- **Floating Draggable Notepad** (`FloatingNotepad`): Persistent scratchpad synced to Cloud Firestore (`users/{userId}/meta/notepad`) when signed in, or `localStorage` in local mode.
- **Light / Dark Theme Toggle** (`ThemeToggle`): Persists theme preference in `localStorage` (`counseliq_theme_v1`) with system-preference detection on initial load.

---

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite 8, Tailwind CSS v4 (`@tailwindcss/vite`), Lucide React (`lucide-react`), GSAP, Motion (`motion/react`)
- **Backend Server**: Node.js + Express (`server.ts`) running Vite in middleware mode during development and serving `dist/` in production
- **AI / LLM**: `@google/genai` SDK (server-side only) with automatic model failover across `MODEL_CHAIN`:
  1. `GEMINI_MODEL` (optional env override)
  2. `gemini-4-hydrogen`
  3. `gemini-3.5-flash-lite`
  4. `gemini-3.8-flash`
  5. `gemini-3.7-flash`
  6. `gemini-3.5-flash`
- **Auth & Database**: Firebase Authentication + Cloud Firestore (`firebase` v13) with strict per-user security rules (`firestore.rules`) and composite indexes (`firestore.indexes.json`)

---

## Architecture Overview

```text
┌──────────────────────────────────────────────────────────────────────┐
│ React + Vite SPA (src/App.tsx)                                       │
│  ├── AuthScreen (Firebase Auth: Email/Password + Google / Demo Mode) │
│  ├── LiveCopilotView / RecordingAnalyzerView / StudentDirectoryView  │
│  ├── SuccessRadarView / AnalyticsKnowledgeView / FastApiBlueprintView│
│  └── FloatingNotepad + ThemeToggle                                   │
└───────────────┬──────────────────────────────────┬───────────────────┘
                │ HTTP JSON (/api/*)               │ Firebase SDK
                ▼                                  ▼
┌────────────────────────────────────┐   ┌─────────────────────────────┐
│ Express Server (server.ts)         │   │ Firebase Auth & Firestore   │
│  ├── POST /api/live-assist         │   │  /users/{uid}               │
│  ├── POST /api/analyze-call        │   │   ├── /students/{studentId} │
│  ├── POST /api/transcribe          │   │   ├── /calls/{callId}       │
│  └── POST /api/followup-plan       │   │   ├── /knowledgeBase/{kbId} │
│       │                            │   │   └── /meta/notepad         │
│       ▼                            │   └─────────────────────────────┘
│ Google Gemini API (@google/genai)  │
│  (with transient error failover)   │
└────────────────────────────────────┘
```

---

## API Endpoints

All AI endpoints are served by `server.ts` and keep `GEMINI_API_KEY` strictly on the server:

| Method | Endpoint | Purpose |
| :--- | :--- | :--- |
| `POST` | `/api/live-assist` | Generates 0–3 KB-grounded `cueCards`, `objectionAlert`, `coveredChecklistIds`, and `detectedLanguage` from live transcript lines. |
| `POST` | `/api/analyze-call` | Produces structured post-call CRM JSON (`summaryBullets`, `concernsAndObjections`, `commitmentsMade`, `leadTemperature`, sentiment scores, `whatsappDraft`, `emailDraft`, `atRiskFlag`, etc.) anchored to the linked student profile. |
| `POST` | `/api/transcribe` | Transcribes and diarizes uploaded audio or live microphone segments (`Counselor`, `Student`, `Parent`) with `callerContext` metadata and verbatim fallback. |
| `POST` | `/api/followup-plan` | Synthesizes a student's chronological call history into a 30-second pre-call brief, priority talking points, unresolved blockers, and `doNotPitch` items. |

---

## Firestore Data Model & Security

User workspaces are isolated under `/users/{userId}` and enforced by `firestore.rules` (default-deny everywhere else, strict field allowlists, type/length validation, and immutable `uid`/`id`/`studentId` checks):

- `users/{userId}` — User profile metadata (`uid`, `email`, `displayName`, `photoURL`, `lastLoginAt`, `initializedAt`, `schemaVersion`)
- `users/{userId}/students/{studentId}` — Student/lead CRM profiles (`campus`, `leadStatus`, `studentSentiment`, `parentSentiment`, `doNotPitch`, `atRiskFlag`, etc.)
- `users/{userId}/calls/{callId}` — Structured call records, transcripts, commitments, and follow-up drafts
- `users/{userId}/knowledgeBase/{kbId}` — Campus-specific or shared institutional policy cards
- `users/{userId}/meta/notepad` — Synced counselor scratchpad (`content`, `updatedAt`)

On first sign-in, `initializeUserDatabase` in `src/services/firestoreDb.ts` automatically seeds starter students, call records, and knowledge base items if the user's `students` subcollection is empty. Users can also reset their workspace back to initial seed records from the sidebar (`Reset Seed`).

---

## Project Structure

```text
CounselIQ/
├── server.ts                          # Express server, Vite middleware, & Gemini API routes
├── index.html                         # HTML entry point & pre-hydration theme script
├── package.json                       # Scripts & dependencies
├── vite.config.ts                     # Vite + React + Tailwind v4 configuration
├── tsconfig.json                      # TypeScript compiler configuration
├── firebase.json                      # Firestore rules/indexes & Auth provider config
├── .firebaserc                        # Default Firebase project alias
├── firestore.rules                    # Per-user Firestore security & schema validation rules
├── firestore.indexes.json             # Firestore index definitions
├── metadata.json                      # App metadata & microphone permission declaration
├── .env.example                       # Environment variable template
└── src/
    ├── main.tsx                       # React root mount
    ├── App.tsx                        # App shell, navigation, auth/workspace state
    ├── index.css                      # Global styles & theme CSS variables
    ├── types.ts                       # Shared TypeScript domain interfaces
    ├── lib/
    │   └── firebase.ts                # Conditional Firebase App/Auth/Firestore initialization
    ├── services/
    │   ├── api.ts                     # Frontend API client for /api/* routes
    │   └── firestoreDb.ts             # Firestore seeding, subscriptions, and mutations
    ├── data/
    │   └── seedData.ts                # Multi-campus counselors, checklist, KB, students, calls, scenarios
    ├── utils/
    │   └── analysisNameAdapter.ts     # Helper to adapt analysis drafts to linked student names
    └── components/
        ├── AuthScreen.tsx             # Sign-in / Sign-up / Password reset & neural background
        ├── NeuralNetworkBackground.tsx# Animated canvas background on AuthScreen
        ├── LiveCopilotView.tsx        # Real-time co-pilot (demo replay, live mic, RAG cue cards)
        ├── RecordingAnalyzerView.tsx  # Recorded call upload, diarization, & post-call analysis
        ├── AnalysisReviewCard.tsx     # Interactive structured CRM review & WhatsApp/Email drafts
        ├── StudentDirectoryView.tsx   # Multi-campus student queue, pre-call brief, & call history
        ├── SuccessRadarView.tsx       # Commitments tracker, at-risk alerts, & counselor metrics
        ├── AnalyticsKnowledgeView.tsx # Cross-centre objection analytics & Knowledge Base editor
        ├── FastApiBlueprintView.tsx   # Reference Python FastAPI + desktop agent blueprint
        ├── FloatingNotepad.tsx        # Draggable persistent counselor notepad
        └── ThemeToggle.tsx            # Light/Dark mode switcher
```

---

## Getting Started

### Prerequisites

- **Node.js** (v20+ recommended; `@types/node` v22 is configured)
- **npm** (or `bun` — `bun.lock` is present)
- A **Google Gemini API key**
- *(Optional)* A **Firebase** project with **Authentication** (Email/Password and/or Google Sign-In) and **Cloud Firestore** enabled. Without Firebase env vars, the app runs in Local Demo Mode using `localStorage`.

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Environment Variables

Create a `.env` file in the project root (see `.env.example`):

```env
# Required for server-side Gemini API calls
GEMINI_API_KEY="your_gemini_api_key_here"

# Optional: Override primary Gemini model (prepended to MODEL_CHAIN)
# GEMINI_MODEL="gemini-4-hydrogen"

# Optional: Server port (defaults to 3000)
# PORT=3000

# Optional: Application URL
APP_URL="http://localhost:3000"

# Optional: Firebase Web App Config (enables Auth + Cloud Firestore sync)
VITE_FIREBASE_API_KEY=""
VITE_FIREBASE_AUTH_DOMAIN=""
VITE_FIREBASE_PROJECT_ID=""
VITE_FIREBASE_STORAGE_BUCKET=""
VITE_FIREBASE_MESSAGING_SENDER_ID=""
VITE_FIREBASE_APP_ID=""
```

> **Note:** Never commit `.env` or API keys to version control. `.gitignore` already excludes `.env*`.

### 3. Run in Development

```bash
npm run dev
```

This starts `server.ts` via `tsx` with Vite middleware on `http://localhost:3000` (binds `0.0.0.0`).

### 4. Build & Run in Production

```bash
npm run build
NODE_ENV=production npm start
```

(`npm run build` outputs the frontend bundle to `dist/`, and `server.ts` serves `dist/` when `NODE_ENV=production`.)

---

## Available Scripts

| Script | Command | Description |
| :--- | :--- | :--- |
| `dev` | `tsx server.ts` | Starts Express + Vite dev server on port `3000` (or `PORT`). |
| `start` | `node server.ts` | Runs `server.ts` directly (serves `dist/` when `NODE_ENV=production`). |
| `build` | `vite build` | Builds the React SPA into `dist/`. |
| `preview` | `vite preview` | Previews the built Vite bundle locally. |
| `lint` | `tsc --noEmit` | Runs TypeScript type-checking across the project. |
| `clean` | `rm -rf dist server.js` | Removes build output artifacts. |

---

## Firebase Configuration

If you are connecting your own Firebase project:

1. Enable **Email/Password** and **Google** sign-in providers in the **Firebase Authentication** console.
2. Add your local/deployed domains (e.g., `localhost`) to **Authorized domains** in Firebase Authentication.
3. Create a **Cloud Firestore** database and deploy the provided rules and indexes:
   ```bash
   npx firebase-tools deploy --only firestore
   ```
4. Update `.firebaserc` if deploying to a different Firebase project ID than `counseliq-20261208`.
