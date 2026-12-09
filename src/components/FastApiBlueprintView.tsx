import { useState } from 'react';
import { Check, Copy } from 'lucide-react';

const FOLDER_STRUCTURE = `counseliq-hackathon/
├── backend/                      # Python 3.11 + FastAPI
│   ├── app/
│   │   ├── main.py               # FastAPI app, CORS, REST + WebSocket routes
│   │   ├── schemas.py            # Pydantic v2 structured CRM & Live Assist schemas
│   │   ├── services/
│   │   │   ├── stt_stream.py     # Dual-channel streaming STT (Deepgram / Sarvam / Gemini)
│   │   │   ├── rag_kb.py         # ChromaDB brochure/fee vector retriever
│   │   │   └── call_analyzer.py  # Post-call JSON extraction & WhatsApp generator
│   │   └── db.py                 # SQLite / Supabase PostgreSQL models
│   └── requirements.txt
├── desktop-agent/                # Dual-channel audio capture bridge
│   ├── capture_loopback.py       # PyAudioWPatch (WASAPI Loopback + Mic -> WebSocket)
│   └── electron-shell/           # Optional Always-on-Top window wrapping React UI
└── frontend/                     # React + Vite + Tailwind CSS
    └── src/
        ├── components/LiveCopilot.tsx
        ├── components/StudentDossier.tsx
        └── components/SuccessRadar.tsx`;

const FASTAPI_WEBSOCKET_CODE = `from fastapi import FastAPI, WebSocket, UploadFile, File
from fastapi.middleware.cors import CORSMiddleware
from app.schemas import CallAnalysisOut, LiveAssistOut
from app.services.call_analyzer import run_live_assist, run_post_call_analysis
from app.services.rag_kb import retrieve_policy_cards

app = FastAPI(title="CounselIQ Admissions API")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

@app.websocket("/ws/call/{student_id}")
async def live_call_socket(ws: WebSocket, student_id: str):
    await ws.accept()
    rolling_turns = []
    try:
        while True:
            # Payload from desktop capture agent:
            # {"channel": "mic" | "loopback", "text": "..."}
            msg = await ws.receive_json()
            speaker = "Counselor" if msg["channel"] == "mic" else "Student/Parent"
            rolling_turns.append({"speaker": speaker, "text": msg["text"]})

            # Broadcast diarized turn back to React Co-Pilot UI
            await ws.send_json({"type": "transcript_turn", "speaker": speaker, "text": msg["text"]})

            # Trigger fast RAG cue cards + objection check every 2 turns
            if len(rolling_turns) % 2 == 0:
                kb_hits = retrieve_policy_cards(msg["text"], top_k=3)
                assist: LiveAssistOut = await run_live_assist(rolling_turns[-8:], kb_hits)
                await ws.send_json({"type": "live_assist", "data": assist.model_dump()})
    except Exception:
        await ws.close()

@app.post("/api/calls/analyze", response_model=CallAnalysisOut)
async def analyze_completed_call(student_id: str, transcript: str):
    return await run_post_call_analysis(student_id=student_id, transcript=transcript)`;

const PYDANTIC_SCHEMA_CODE = `from typing import Literal
from pydantic import BaseModel, Field

class ConcernItem(BaseModel):
    topic: str
    detail: str
    severity: Literal["high", "medium", "low"]

class CommitmentItem(BaseModel):
    owner: Literal["Counselor", "Student", "Parent"]
    promise: str
    deadline: str

class FollowupPlan(BaseModel):
    best_time_to_call: str
    opening_talking_points: list[str] = Field(min_length=2, max_length=3)
    avoid_mentioning: list[str]

class CallAnalysisOut(BaseModel):
    summary_bullets: list[str]
    student_interests: list[str]
    concerns_and_objections: list[ConcernItem]
    pending_queries: list[str]
    commitments_made: list[CommitmentItem]
    lead_temperature: Literal["Hot", "Warm", "Cold"]
    lead_rationale: str
    student_sentiment: Literal["Positive", "Neutral", "Hesitant", "Concerned"]
    parent_sentiment: Literal["Positive", "Neutral", "Hesitant", "Concerned", "Not Present"]
    detected_language: str
    talk_to_listen_ratio: int
    whatsapp_draft: str
    at_risk_flag: bool
    at_risk_reason: str = ""`;

const AUDIO_LOOPBACK_CODE = `# desktop-agent/capture_loopback.py (Windows WASAPI dual-channel capture)
import asyncio, json, websockets
import pyaudiowpatch as pyaudio

# Channel 1: Default Microphone -> always labeled "Counselor"
# Channel 2: Default Speakers Loopback (WASAPI) -> always labeled "Student/Parent"
async def stream_dual_channels(ws_url: str):
    p = pyaudio.PyAudio()
    wasapi_info = p.get_host_api_info_by_type(pyaudio.paWASAPI)
    default_speakers = p.get_device_info_by_index(wasapi_info["defaultOutputDevice"])
    loopback = p.get_wasapi_loopback_analogue_by_dict(default_speakers)

    async with websockets.connect(ws_url) as ws:
        print(f"Mic + WASAPI Loopback ({loopback['name']}) connected to {ws_url}")
        # Pipe 250ms PCM frames from mic & loopback to streaming STT,
        # then emit {"channel": "mic" | "loopback", "text": transcript_chunk}
        await ws.send(json.dumps({"channel": "system", "event": "stream_ready"}))`;

interface SprintTask {
  id: string;
  window: string;
  title: string;
  deliverable: string;
}

const SPRINT_PLAN: SprintTask[] = [
  {
    id: 'h1',
    window: 'Hours 00 – 04',
    title: 'Database, Pydantic Schemas & Core Post-Call LLM Pipeline',
    deliverable:
      'Set up FastAPI + SQLite/Supabase tables (Students, Calls, Commitments) and verify /api/calls/analyze returns valid JSON on 1 sample Hinglish audio file.',
  },
  {
    id: 'h2',
    window: 'Hours 04 – 10',
    title: 'React Web Dashboard & Audio Recording Upload Fallback',
    deliverable:
      'Build Student Profiles, 30-Second Pre-Call Brief, Call Timeline, WhatsApp 1-click draft, and Drag-and-Drop MP3/WAV upload connected to FastAPI.',
  },
  {
    id: 'h3',
    window: 'Hours 10 – 16',
    title: 'FastAPI WebSocket + Dual-Channel Live Co-Pilot + RAG Cue Cards',
    deliverable:
      'Connect Mic + WASAPI Loopback (or Electron desktop wrapper) via WebSocket; index campus brochures in ChromaDB so verified fee/hostel answers pop up in <2s.',
  },
  {
    id: 'h4',
    window: 'Hours 16 – 21',
    title: 'Student Success Radar, Commitment SLA & Multi-Centre Analytics',
    deliverable:
      'Add Overdue Commitment Alerts, At-Risk Escalation Radar, Counselor Talk-to-Listen QA table, and Top Objections bar chart.',
  },
  {
    id: 'h5',
    window: 'Hours 21 – 24',
    title: 'Live Demo Rehearsal & Backup Recording Prep',
    deliverable:
      'Seed 6 realistic student profiles, rehearse 2-minute live call + instant dossier sync, and verify offline/backup recording upload flow.',
  },
];

export default function FastApiBlueprintView() {
  const [activeTab, setActiveTab] = useState<'schedule' | 'fastapi' | 'schemas' | 'audio'>('schedule');
  const [completedTasks, setCompletedTasks] = useState<string[]>(['h1', 'h2']);
  const [copiedBlock, setCopiedBlock] = useState<string | null>(null);

  const toggleTask = (id: string) => {
    setCompletedTasks((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const copyCode = (text: string, key: string) => {
    navigator.clipboard.writeText(text).catch(() => {});
    setCopiedBlock(key);
    setTimeout(() => setCopiedBlock(null), 1600);
  };

  return (
    <div className="space-y-6">
      {/* Header & Segmented Code Tabs */}
      <div className="ciq-card overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-[var(--border-primary)] flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
          <div className="min-w-0">
            <h2 className="font-mono text-[16px] font-bold text-[var(--text-primary)]">
              24-Hour Python FastAPI + React Build Blueprint
            </h2>
            <p className="text-[13px] text-[var(--text-secondary)] mt-0.5">
              Production architecture, dual-channel WASAPI/CoreAudio capture pattern, and Pydantic schemas matching this live prototype.
            </p>
          </div>

          <div className="ciq-segment w-full sm:w-auto grid grid-cols-2 sm:inline-flex">
            {(
              [
                ['schedule', '24h Sprint & Repo'],
                ['fastapi', 'FastAPI WebSocket'],
                ['schemas', 'Pydantic Schemas'],
                ['audio', 'Dual-Channel Audio'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                data-active={activeTab === key}
                onClick={() => setActiveTab(key)}
                className="ciq-segment-btn"
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {activeTab === 'schedule' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-primary)]">
            <div className="lg:col-span-7 p-4 sm:p-6 space-y-4 min-w-0">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-mono text-[14px] font-bold text-[var(--text-primary)]">
                  24-Hour Execution Checklist
                </h3>
                <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                  {completedTasks.length} / {SPRINT_PLAN.length} milestones complete
                </span>
              </div>
              <div className="divide-y divide-[var(--border-primary)] border border-[var(--border-primary)] rounded-[8px]">
                {SPRINT_PLAN.map((task) => {
                  const done = completedTasks.includes(task.id);
                  return (
                    <button
                      key={task.id}
                      type="button"
                      onClick={() => toggleTask(task.id)}
                      className="w-full px-4 py-3.5 text-left flex items-start gap-3 hover:bg-[var(--bg-elevated)] transition-colors"
                    >
                      <span
                        className="mt-0.5 w-4 h-4 rounded-[4px] border flex items-center justify-center shrink-0"
                        style={
                          done
                            ? {
                                backgroundColor: 'var(--btn-primary-bg)',
                                borderColor: 'var(--btn-primary-bg)',
                                color: 'var(--btn-primary-text)',
                              }
                            : {
                                borderColor: 'var(--border-input)',
                                backgroundColor: 'var(--bg-card)',
                              }
                        }
                      >
                        {done && <Check className="w-3 h-3" />}
                      </span>
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-baseline gap-2">
                          <span className="font-mono text-[12px] tabular-nums font-bold text-[var(--text-secondary)]">
                            {task.window}
                          </span>
                          <span
                            className={`text-[14px] font-semibold ${
                              done
                                ? 'text-[var(--text-muted)] line-through'
                                : 'text-[var(--text-primary)]'
                            }`}
                          >
                            {task.title}
                          </span>
                        </div>
                        <p className="text-[13px] text-[var(--text-secondary)] leading-relaxed">
                          {task.deliverable}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-5 p-4 sm:p-6 space-y-3 bg-[var(--bg-elevated)] min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-mono text-[14px] font-bold text-[var(--text-primary)]">
                  Monorepo Folder Structure
                </h3>
                <button
                  type="button"
                  onClick={() => copyCode(FOLDER_STRUCTURE, 'folder')}
                  className="ciq-btn-ghost !min-h-[30px] !px-2 !text-[11px]"
                >
                  {copiedBlock === 'folder' ? (
                    <Check className="w-3.5 h-3.5" style={{ color: 'var(--status-success-text)' }} />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  {copiedBlock === 'folder' ? 'Copied' : 'Copy'}
                </button>
              </div>
              <pre className="text-[12px] font-mono text-[var(--text-primary)] bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-[8px] p-4 overflow-x-auto leading-relaxed">
                {FOLDER_STRUCTURE}
              </pre>
            </div>
          </div>
        )}

        {activeTab === 'fastapi' && (
          <div className="p-4 sm:p-6 space-y-3 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-mono text-[13px] font-bold text-[var(--text-primary)]">
                backend/app/main.py
              </div>
              <button
                type="button"
                onClick={() => copyCode(FASTAPI_WEBSOCKET_CODE, 'fastapi')}
                className="ciq-btn-secondary !min-h-[34px] !px-3"
              >
                {copiedBlock === 'fastapi' ? (
                  <Check className="w-3.5 h-3.5" style={{ color: 'var(--status-success-text)' }} />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                {copiedBlock === 'fastapi' ? 'Copied' : 'Copy Python Code'}
              </button>
            </div>
            <pre className="text-[12px] font-mono text-[#F5F4F0] bg-[#1C1C1A] border border-[var(--border-primary)] rounded-[8px] p-5 overflow-x-auto leading-relaxed">
              {FASTAPI_WEBSOCKET_CODE}
            </pre>
          </div>
        )}

        {activeTab === 'schemas' && (
          <div className="p-4 sm:p-6 space-y-3 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-mono text-[13px] font-bold text-[var(--text-primary)]">
                backend/app/schemas.py (Pydantic v2)
              </div>
              <button
                type="button"
                onClick={() => copyCode(PYDANTIC_SCHEMA_CODE, 'schemas')}
                className="ciq-btn-secondary !min-h-[34px] !px-3"
              >
                {copiedBlock === 'schemas' ? (
                  <Check className="w-3.5 h-3.5" style={{ color: 'var(--status-success-text)' }} />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                {copiedBlock === 'schemas' ? 'Copied' : 'Copy Pydantic Schema'}
              </button>
            </div>
            <pre className="text-[12px] font-mono text-[#F5F4F0] bg-[#1C1C1A] border border-[var(--border-primary)] rounded-[8px] p-5 overflow-x-auto leading-relaxed">
              {PYDANTIC_SCHEMA_CODE}
            </pre>
          </div>
        )}

        {activeTab === 'audio' && (
          <div className="p-4 sm:p-6 space-y-3 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-mono text-[13px] font-bold text-[var(--text-primary)]">
                desktop-agent/capture_loopback.py (Zero-Cost Speaker Diarization)
              </div>
              <button
                type="button"
                onClick={() => copyCode(AUDIO_LOOPBACK_CODE, 'audio')}
                className="ciq-btn-secondary !min-h-[34px] !px-3"
              >
                {copiedBlock === 'audio' ? (
                  <Check className="w-3.5 h-3.5" style={{ color: 'var(--status-success-text)' }} />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                {copiedBlock === 'audio' ? 'Copied' : 'Copy Audio Agent'}
              </button>
            </div>
            <pre className="text-[12px] font-mono text-[#F5F4F0] bg-[#1C1C1A] border border-[var(--border-primary)] rounded-[8px] p-5 overflow-x-auto leading-relaxed">
              {AUDIO_LOOPBACK_CODE}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
}
