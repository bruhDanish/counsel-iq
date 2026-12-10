import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckSquare,
  Loader2,
  Mic,
  MicOff,
  Minimize2,
  Maximize2,
  Pause,
  PhoneCall,
  PhoneOff,
  Play,
  RefreshCw,
  Send,
  Square,
  X,
} from 'lucide-react';
import type {
  CallAnalysisResult,
  ChecklistItem,
  DemoScenario,
  KnowledgeBaseItem,
  LiveAssistResponse,
  StudentProfile,
  TranscriptTurn,
} from '../types';
import { analyzeCallTranscript, fetchLiveAssist, transcribeAudioFile } from '../services/api';
import { adaptAnalysisForStudent } from '../utils/analysisNameAdapter';
import AnalysisReviewCard from './AnalysisReviewCard';

interface LiveCopilotViewProps {
  students: StudentProfile[];
  selectedStudentId: string;
  onSelectStudent: (studentId: string) => void;
  counselorName: string;
  knowledgeBase: KnowledgeBaseItem[];
  checklist: ChecklistItem[];
  scenarios: DemoScenario[];
  onViewStudentProfile?: (studentId: string) => void;
  onSaveCallAnalysis: (params: {
    studentId: string;
    transcript: string;
    durationSec: number;
    source: 'Live Co-Pilot' | 'Uploaded Recording';
    analysis: CallAnalysisResult;
    checklistCoveredCount: number;
  }) => void;
}

function formatClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

export default function LiveCopilotView({
  students,
  selectedStudentId,
  onSelectStudent,
  counselorName,
  knowledgeBase,
  checklist,
  scenarios,
  onViewStudentProfile,
  onSaveCallAnalysis,
}: LiveCopilotViewProps) {
  const [captureMode, setCaptureMode] = useState<'demo' | 'mic'>('demo');
  const [compactPanel, setCompactPanel] = useState(false);
  const [mobilePaneTab, setMobilePaneTab] = useState<'both' | 'transcript' | 'assist'>('both');
  const [selectedScenarioId, setSelectedScenarioId] = useState(scenarios[0]?.id ?? '');

  // Call session state
  const [isCallActive, setIsCallActive] = useState(false);
  const [isDemoPaused, setIsDemoPaused] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [turns, setTurns] = useState<TranscriptTurn[]>([]);
  const [demoTurnIndex, setDemoTurnIndex] = useState(0);

  // Manual live turn injection (for testing any question live)
  const [manualSpeaker, setManualSpeaker] = useState<'Counselor' | 'Student' | 'Parent'>('Student');
  const [manualInput, setManualInput] = useState('');

  // Live microphone recorder state
  const [isMicRecording, setIsMicRecording] = useState(false);
  const [isTranscribingMic, setIsTranscribingMic] = useState(false);
  const [micLevels, setMicLevels] = useState<number[]>([8, 12, 16, 10, 14, 18, 12, 9, 15, 11]);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaChunksRef = useRef<Blob[]>([]);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const analyserIntervalRef = useRef<number | null>(null);

  // Live Gemini Co-Pilot state
  const [liveAssist, setLiveAssist] = useState<LiveAssistResponse | null>(null);
  const [isAssistLoading, setIsAssistLoading] = useState(false);
  const [manualCheckedIds, setManualCheckedIds] = useState<string[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Post-call analysis state
  const [isAnalyzingCall, setIsAnalyzingCall] = useState(false);
  const [isUpdatingForStudent, setIsUpdatingForStudent] = useState(false);
  const [isAnalysisPaused, setIsAnalysisPaused] = useState(false);
  const [postAnalysis, setPostAnalysis] = useState<CallAnalysisResult | null>(null);
  const [analysisSaved, setAnalysisSaved] = useState(false);
  const analyzeAbortRef = useRef<AbortController | null>(null);
  const analyzeActionRef = useRef<'pause' | 'cancel' | null>(null);

  const transcriptEndRef = useRef<HTMLDivElement | null>(null);
  const lastAssistedCountRef = useRef(0);
  const turnsRef = useRef<TranscriptTurn[]>(turns);
  const elapsedSecRef = useRef(elapsedSec);
  turnsRef.current = turns;
  elapsedSecRef.current = elapsedSec;

  const selectedStudent = students.find((s) => s.id === selectedStudentId) ?? students[0];
  const activeScenario = scenarios.find((sc) => sc.id === selectedScenarioId) ?? scenarios[0];

  // Auto-scroll live transcript
  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [turns.length]);

  // Call clock timer
  useEffect(() => {
    if (!isCallActive || isDemoPaused) return;
    const id = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [isCallActive, isDemoPaused]);

  // Stream demo scenario turns every 3.4s while active
  useEffect(() => {
    if (!isCallActive || captureMode !== 'demo' || isDemoPaused || !activeScenario) return;
    if (demoTurnIndex >= activeScenario.turns.length) return;

    const delay = demoTurnIndex === 0 ? 450 : 3400;
    const timer = window.setTimeout(() => {
      const next = activeScenario.turns[demoTurnIndex];
      const newTurn: TranscriptTurn = {
        id: `turn-${Date.now()}-${demoTurnIndex}`,
        speaker: next.speaker,
        channel: next.speaker === 'Counselor' ? 'Mic (Ch 1)' : 'Loopback (Ch 2)',
        timestamp: formatClock(elapsedSec),
        text: next.text,
      };
      setTurns((prev) => [...prev, newTurn]);
      setDemoTurnIndex((i) => i + 1);
    }, delay);

    return () => window.clearTimeout(timer);
  }, [isCallActive, captureMode, isDemoPaused, demoTurnIndex, activeScenario, elapsedSec]);

  // Trigger real Gemini /api/live-assist whenever turns reach 2, 4, 6, 8...
  const runLiveAssist = async (currentTurns: TranscriptTurn[]) => {
    if (currentTurns.length === 0) return;
    setIsAssistLoading(true);
    setErrorMsg(null);
    try {
      const result = await fetchLiveAssist({
        transcriptLines: currentTurns.map((t) => ({ speaker: t.speaker, text: t.text })),
        knowledgeBase,
        checklistItems: checklist,
        studentContext: selectedStudent,
      });
      setLiveAssist(result);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to run live co-pilot assist.');
    } finally {
      setIsAssistLoading(false);
    }
  };

  useEffect(() => {
    if (!isCallActive || turns.length === 0) return;
    const shouldTrigger =
      turns.length !== lastAssistedCountRef.current &&
      (turns.length === 2 || turns.length === 3 || turns.length % 2 === 0);

    if (shouldTrigger) {
      lastAssistedCountRef.current = turns.length;
      void runLiveAssist(turns);
    }
  }, [turns, isCallActive]);

  // Cleanup microphone streams on unmount
  useEffect(() => {
    return () => {
      if (analyserIntervalRef.current) window.clearInterval(analyserIntervalRef.current);
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const handleScenarioChange = (scenarioId: string) => {
    setSelectedScenarioId(scenarioId);
    const scen = scenarios.find((s) => s.id === scenarioId);
    if (scen) {
      onSelectStudent(scen.studentId);
    }
  };

  const handleStartCall = () => {
    setErrorMsg(null);
    setPostAnalysis(null);
    setAnalysisSaved(false);
    setLiveAssist(null);
    setManualCheckedIds([]);
    setTurns([]);
    setDemoTurnIndex(0);
    setElapsedSec(0);
    lastAssistedCountRef.current = 0;
    setIsDemoPaused(false);
    setIsCallActive(true);
  };

  const handleStartMicRecording = async () => {
    setErrorMsg(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const audioCtx = new AudioContext();
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 32;
      source.connect(analyser);
      const dataArr = new Uint8Array(analyser.frequencyBinCount);

      analyserIntervalRef.current = window.setInterval(() => {
        analyser.getByteFrequencyData(dataArr);
        const bars = Array.from({ length: 10 }, (_, idx) => {
          const val = dataArr[idx] ?? 0;
          return Math.max(6, Math.min(34, Math.round((val / 255) * 34)));
        });
        setMicLevels(bars);
      }, 110);

      const supportedMime =
        ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'].find((m) =>
          MediaRecorder.isTypeSupported(m)
        ) || '';
      const recorder = supportedMime
        ? new MediaRecorder(stream, { mimeType: supportedMime })
        : new MediaRecorder(stream);
      mediaChunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) mediaChunksRef.current.push(e.data);
      };
      recorder.onstop = async () => {
        if (analyserIntervalRef.current) {
          window.clearInterval(analyserIntervalRef.current);
          analyserIntervalRef.current = null;
        }
        stream.getTracks().forEach((t) => t.stop());
        void audioCtx.close().catch(() => {});
        setIsMicRecording(false);

        const rawMime = recorder.mimeType || supportedMime || 'audio/webm';
        const cleanMime = rawMime.split(';')[0].trim() || 'audio/webm';
        const blob = new Blob(mediaChunksRef.current, { type: rawMime || cleanMime });
        if (blob.size < 500) {
          setErrorMsg('Recorded audio segment was too short. Please speak for at least 1 second before stopping.');
          return;
        }

        setIsTranscribingMic(true);
        try {
          const base64Audio = await blobToBase64(blob);
          const { transcript } = await transcribeAudioFile({
            mimeType: cleanMime,
            base64Audio,
            studentContext: selectedStudent,
            counselorName,
            knowledgeBase,
            defaultSpeaker: manualSpeaker,
            isLiveSegment: true,
          });
          const parsedLines = transcript
            .split('\n')
            .map((l) => l.trim())
            .filter(Boolean);

          const stamp = formatClock(elapsedSecRef.current);
          const addedTurns: TranscriptTurn[] = parsedLines.map((line, i) => {
            const lower = line.toLowerCase();
            let speaker: 'Counselor' | 'Student' | 'Parent' = manualSpeaker;
            let cleaned = line;
            if (lower.startsWith('counselor:')) {
              speaker = 'Counselor';
              cleaned = line.slice('counselor:'.length).trim();
            } else if (lower.startsWith('student:')) {
              speaker = 'Student';
              cleaned = line.slice('student:'.length).trim();
            } else if (lower.startsWith('parent:')) {
              speaker = 'Parent';
              cleaned = line.slice('parent:'.length).trim();
            }
            return {
              id: `mic-${Date.now()}-${i}`,
              speaker,
              channel: speaker === 'Counselor' ? 'Mic (Ch 1)' : 'Loopback (Ch 2)',
              timestamp: stamp,
              text: cleaned,
            };
          });

          const updated = [...turnsRef.current, ...addedTurns];
          setTurns(updated);
          if (updated.length > 0) {
            void runLiveAssist(updated);
          }
        } catch (err) {
          setErrorMsg(err instanceof Error ? err.message : 'Microphone transcription failed.');
        } finally {
          setIsTranscribingMic(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      if (!isCallActive) {
        setIsCallActive(true);
        setElapsedSec(0);
      }
      setIsMicRecording(true);
    } catch {
      setErrorMsg(
        'Microphone access was blocked or unavailable. You can still type live utterances below or run a Live Demo Stream.'
      );
    }
  };

  const handleStopMicRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const handleInjectTurn = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = manualInput.trim();
    if (!trimmed) return;
    if (!isCallActive) setIsCallActive(true);

    const newTurn: TranscriptTurn = {
      id: `manual-${Date.now()}`,
      speaker: manualSpeaker,
      channel: manualSpeaker === 'Counselor' ? 'Mic (Ch 1)' : 'Loopback (Ch 2)',
      timestamp: formatClock(elapsedSec),
      text: trimmed,
    };
    const nextTurns = [...turns, newTurn];
    setTurns(nextTurns);
    setManualInput('');
    lastAssistedCountRef.current = nextTurns.length;
    void runLiveAssist(nextTurns);
  };

  const runPostCallAnalysis = async (
    targetStudent: StudentProfile,
    previousStudent?: StudentProfile,
    options?: { keepExistingAnalysis?: boolean }
  ) => {
    if (turns.length === 0) return;

    analyzeAbortRef.current?.abort();
    const controller = new AbortController();
    analyzeAbortRef.current = controller;
    analyzeActionRef.current = null;

    setIsAnalysisPaused(false);
    setIsAnalyzingCall(true);
    setIsUpdatingForStudent(Boolean(options?.keepExistingAnalysis));
    setErrorMsg(null);
    try {
      const fullTranscript = turns.map((t) => `${t.speaker}: ${t.text}`).join('\n');
      const result = await analyzeCallTranscript(
        {
          transcript: fullTranscript,
          studentContext: targetStudent,
          previousStudentContext: previousStudent ?? null,
          counselorName,
          knowledgeBase,
        },
        controller.signal
      );
      setPostAnalysis(result);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        if (analyzeActionRef.current === 'pause') {
          setIsAnalysisPaused(true);
        }
        return;
      }
      setErrorMsg(err instanceof Error ? err.message : 'Post-call analysis failed.');
    } finally {
      if (analyzeAbortRef.current === controller) {
        analyzeAbortRef.current = null;
      }
      setIsAnalyzingCall(false);
      setIsUpdatingForStudent(false);
    }
  };

  const handleEndCallAndAnalyze = async () => {
    if (isMicRecording) handleStopMicRecording();
    setIsCallActive(false);
    setIsDemoPaused(false);
    await runPostCallAnalysis(selectedStudent);
  };

  const handleLinkedStudentChange = (nextStudentId: string) => {
    if (!selectedStudent) return;
    const prevStudent = selectedStudent;
    const nextStudent = students.find((s) => s.id === nextStudentId);
    onSelectStudent(nextStudentId);
    setAnalysisSaved(false);

    if (!nextStudent || prevStudent.id === nextStudent.id) return;

    if (postAnalysis && turns.length > 0) {
      setPostAnalysis((prev) => (prev ? adaptAnalysisForStudent(prev, prevStudent, nextStudent) : prev));
      void runPostCallAnalysis(nextStudent, prevStudent, { keepExistingAnalysis: true });
    }
  };

  const handlePauseCallAnalysis = () => {
    if (!isAnalyzingCall) return;
    analyzeActionRef.current = 'pause';
    analyzeAbortRef.current?.abort();
  };

  const handleCancelCallAnalysis = () => {
    analyzeActionRef.current = 'cancel';
    analyzeAbortRef.current?.abort();
    setIsAnalysisPaused(false);
    setIsAnalyzingCall(false);
  };

  const coveredChecklistSet = new Set([
    ...(liveAssist?.coveredChecklistIds ?? []),
    ...manualCheckedIds,
  ]);

  const toggleChecklistManual = (id: string) => {
    setManualCheckedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSaveAnalysis = (edited: CallAnalysisResult) => {
    if (!selectedStudent) return;
    const fullTranscript = turns.map((t) => `${t.speaker}: ${t.text}`).join('\n');
    onSaveCallAnalysis({
      studentId: selectedStudent.id,
      transcript: fullTranscript,
      durationSec: Math.max(elapsedSec, turns.length * 24),
      source: 'Live Co-Pilot',
      analysis: edited,
      checklistCoveredCount: coveredChecklistSet.size,
    });
    setAnalysisSaved(true);
  };

  if (!selectedStudent) {
    return (
      <div className="ciq-card p-6 sm:p-8 text-center space-y-3">
        <h2 className="font-mono text-base font-bold text-[var(--text-primary)]">
          No Student Profiles Available Yet
        </h2>
        <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">
          Add a student profile in Student Profiles &amp; Queue or wait for your workspace records to finish synchronizing before starting a Live Co-Pilot session.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Toolbar: Mode Selector + Active Student + Companion Toggle */}
      <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3 sm:gap-4 pb-4 border-b border-[var(--border-primary)]">
        <div className="flex flex-col md:flex-row md:flex-wrap md:items-center gap-3 min-w-0">
          <div
            className="ciq-segment w-full sm:w-auto grid grid-cols-2 sm:inline-flex"
            role="tablist"
            aria-label="Capture mode"
          >
            <button
              type="button"
              role="tab"
              aria-selected={captureMode === 'demo'}
              data-active={captureMode === 'demo'}
              onClick={() => setCaptureMode('demo')}
              className="ciq-segment-btn"
            >
              Dual-Channel Live Simulation
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={captureMode === 'mic'}
              data-active={captureMode === 'mic'}
              onClick={() => setCaptureMode('mic')}
              className="ciq-segment-btn"
            >
              Live Microphone Capture
            </button>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2 min-w-0 w-full md:w-auto">
            <label
              htmlFor="student-select"
              className="font-mono text-[12px] font-bold text-[var(--text-secondary)] whitespace-nowrap"
            >
              Active Student:
            </label>
            <select
              id="student-select"
              value={selectedStudent.id}
              onChange={(e) => onSelectStudent(e.target.value)}
              disabled={isCallActive}
              className="ciq-select w-full md:w-auto md:max-w-[280px] xl:max-w-[340px] min-w-0 disabled:opacity-55"
            >
              {students.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.name} — {st.preferredCourse} ({st.campus})
                </option>
              ))}
            </select>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setCompactPanel((v) => !v)}
          className="ciq-btn-secondary w-full sm:w-auto self-start xl:self-auto"
        >
          {compactPanel ? <Maximize2 className="w-4 h-4 shrink-0" /> : <Minimize2 className="w-4 h-4 shrink-0" />}
          <span>{compactPanel ? 'Full Workspace View' : 'Always-on-Top Companion Preview'}</span>
        </button>
      </div>

      {/* 30-Second Pre-Call Brief Card */}
      <div className="ciq-card px-4 sm:px-5 py-3.5 sm:py-4 space-y-3 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <h2 className="font-mono text-[15px] font-bold text-[var(--text-primary)] [overflow-wrap:anywhere]">
              30-Second Pre-Call Brief — {selectedStudent.name}
            </h2>
            <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-secondary)]">
              {selectedStudent.campus}
            </span>
            <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-secondary)]">
              {selectedStudent.preferredCourse}
            </span>
            <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-secondary)]">
              {selectedStudent.preferredLanguage}
            </span>
          </div>
          <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)] [overflow-wrap:anywhere]">
            Parent: {selectedStudent.parentName} · {selectedStudent.phone}
          </span>
        </div>
        <p className="text-[14px] text-[var(--text-primary)] leading-relaxed [overflow-wrap:anywhere]">
          {selectedStudent.preCallBrief}
        </p>
        {selectedStudent.doNotPitch.length > 0 && (
          <div
            className="px-3 py-2 rounded-[8px] border text-[13px] flex flex-wrap items-center gap-1.5 min-w-0"
            style={{
              backgroundColor: 'var(--status-warning-bg)',
              borderColor: 'var(--status-warning-border)',
              color: 'var(--status-warning-text)',
            }}
          >
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span className="font-mono text-[12px] font-bold">Do not pitch:</span>
            <span className="[overflow-wrap:anywhere]">{selectedStudent.doNotPitch.join(' · ')}</span>
          </div>
        )}
      </div>

      {errorMsg && (
        <div
          className="px-4 py-3 rounded-[8px] border text-[13px] flex flex-wrap items-center justify-between gap-3"
          style={{
            backgroundColor: 'var(--status-danger-bg)',
            borderColor: 'var(--status-danger-border)',
            color: 'var(--status-danger-text)',
          }}
        >
          <span className="min-w-0 [overflow-wrap:anywhere]">{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="font-mono text-[12px] font-bold underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Co-Pilot Container */}
      <div className={compactPanel ? 'grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start' : 'space-y-6'}>
        {compactPanel && (
          <div className="lg:col-span-7 min-w-0 bg-[var(--bg-secondary)] border border-dashed border-[var(--border-input)] rounded-[10px] p-4 sm:p-5">
            <div className="font-mono text-[11px] font-bold text-[var(--text-secondary)] mb-3">
              Counselor Desktop Screen Reference (CRM / VoIP Dialer beside Floating Co-Pilot)
            </div>
            <div className="ciq-card p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-primary)] pb-3">
                <div className="min-w-0">
                  <div className="font-mono text-[14px] font-bold text-[var(--text-primary)] [overflow-wrap:anywhere]">
                    Lead Dialer — {selectedStudent.name}
                  </div>
                  <div className="font-mono text-[11px] tabular-nums text-[var(--text-muted)] mt-0.5 [overflow-wrap:anywhere]">
                    {selectedStudent.phone} · {selectedStudent.campus} Admissions Queue
                  </div>
                </div>
                <span className="font-mono text-[11px] tabular-nums px-2 py-1 rounded bg-[var(--bg-secondary)] text-[var(--text-secondary)] shrink-0">
                  {isCallActive ? `Connected · ${formatClock(elapsedSec)}` : 'Standby'}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-[13px]">
                <div>
                  <div className="font-mono text-[11px] text-[var(--text-muted)]">
                    Dual-Channel Audio Routing
                  </div>
                  <div className="text-[var(--text-primary)] font-medium mt-1">
                    Ch 1: Counselor Microphone
                  </div>
                  <div className="text-[var(--text-primary)] font-medium mt-0.5">
                    Ch 2: System Audio Loopback (Student)
                  </div>
                </div>
                <div>
                  <div className="font-mono text-[11px] text-[var(--text-muted)]">
                    Companion Behaviour
                  </div>
                  <div className="text-[var(--text-secondary)] mt-1 leading-relaxed">
                    Floating panel stays pinned on top of Zoom, Meet, or web dialers so the counselor sees verified fee &amp; scholarship answers without switching tabs.
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        <div className={compactPanel ? 'lg:col-span-5 min-w-0' : 'min-w-0'}>
          <div className="ciq-card overflow-hidden">
            {/* Call Control Toolbar */}
            <div className="px-4 sm:px-5 py-3.5 border-b border-[var(--border-primary)] flex flex-col md:flex-row md:items-center md:justify-between gap-3 bg-[var(--bg-secondary)]">
              <div className="flex items-center gap-3 min-w-0">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{
                    backgroundColor: isCallActive
                      ? 'var(--status-danger-text)'
                      : 'var(--status-success-text)',
                  }}
                  title={isCallActive ? 'Live call session active' : 'Co-Pilot ready'}
                />
                <div className="min-w-0">
                  <div className="font-mono text-[14px] font-bold text-[var(--text-primary)] truncate">
                    {isCallActive ? `Live Call — ${selectedStudent.name}` : 'Call Co-Pilot Ready'}
                  </div>
                  <div className="font-mono text-[11px] tabular-nums text-[var(--text-secondary)] [overflow-wrap:anywhere]">
                    {formatClock(elapsedSec)} · {turns.length} turns captured
                    {liveAssist?.detectedLanguage ? ` · ${liveAssist.detectedLanguage}` : ''}
                  </div>
                </div>
              </div>

              <div className="w-full md:w-auto flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2 min-w-0">
                {captureMode === 'demo' && !isCallActive && (
                  <select
                    value={selectedScenarioId}
                    onChange={(e) => handleScenarioChange(e.target.value)}
                    aria-label="Choose demo scenario"
                    className="ciq-select w-full sm:w-auto sm:max-w-[240px] min-w-0"
                  >
                    {scenarios.map((sc) => (
                      <option key={sc.id} value={sc.id}>
                        {sc.title}
                      </option>
                    ))}
                  </select>
                )}

                {captureMode === 'demo' && !isCallActive && (
                  <button
                    type="button"
                    onClick={handleStartCall}
                    className="ciq-btn-primary w-full sm:w-auto"
                  >
                    <PhoneCall className="w-4 h-4 shrink-0" />
                    Start Live Call
                  </button>
                )}

                {captureMode === 'demo' && isCallActive && (
                  <button
                    type="button"
                    onClick={() => setIsDemoPaused((p) => !p)}
                    className="ciq-btn-secondary w-full sm:w-auto"
                  >
                    {isDemoPaused ? <Play className="w-4 h-4 shrink-0" /> : <Pause className="w-4 h-4 shrink-0" />}
                    {isDemoPaused ? 'Resume' : 'Pause'}
                  </button>
                )}

                {captureMode === 'mic' && (
                  <button
                    type="button"
                    onClick={isMicRecording ? handleStopMicRecording : handleStartMicRecording}
                    disabled={isTranscribingMic}
                    className={`${isMicRecording ? 'ciq-btn-secondary' : 'ciq-btn-primary'} w-full sm:w-auto`}
                    style={
                      isMicRecording
                        ? {
                            backgroundColor: 'var(--status-danger-bg)',
                            borderColor: 'var(--status-danger-border)',
                            color: 'var(--status-danger-text)',
                          }
                        : undefined
                    }
                  >
                    {isMicRecording ? (
                      <>
                        <Square className="w-3.5 h-3.5 shrink-0" />
                        Stop &amp; Transcribe Segment
                      </>
                    ) : (
                      <>
                        <Mic className="w-4 h-4 shrink-0" />
                        Record Live Segment
                      </>
                    )}
                  </button>
                )}

                {turns.length > 0 && (
                  <button
                    type="button"
                    onClick={handleEndCallAndAnalyze}
                    disabled={isAnalyzingCall}
                    className="ciq-btn-secondary w-full sm:w-auto"
                  >
                    {isAnalyzingCall ? (
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    ) : (
                      <PhoneOff className="w-4 h-4 shrink-0" />
                    )}
                    {isAnalyzingCall ? 'Analyzing Call...' : 'End Call & Analyze'}
                  </button>
                )}
              </div>
            </div>

            {/* Mobile/Tablet Pane Switcher (< 1024px) */}
            {!compactPanel && (
              <div className="lg:hidden px-4 py-2.5 border-b border-[var(--border-primary)] bg-[var(--bg-card)] flex items-center justify-between gap-2">
                <div className="ciq-segment w-full grid grid-cols-3" role="tablist" aria-label="Co-Pilot view mode">
                  {(
                    [
                      ['both', 'Stacked'],
                      ['transcript', 'Transcript'],
                      ['assist', 'AI Assist'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      role="tab"
                      aria-selected={mobilePaneTab === key}
                      data-active={mobilePaneTab === key}
                      onClick={() => setMobilePaneTab(key)}
                      className="ciq-segment-btn"
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Live Mic Level Visualizer Strip */}
            {captureMode === 'mic' && (isMicRecording || isTranscribingMic) && (
              <div className="px-4 sm:px-5 py-2.5 border-b border-[var(--border-primary)] bg-[var(--bg-secondary)] flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-[13px] text-[var(--text-primary)] min-w-0">
                  {isTranscribingMic ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin text-[var(--text-primary)] shrink-0" />
                      <span>Transcribing captured audio segment with Gemini Speech-to-Text...</span>
                    </>
                  ) : (
                    <>
                      <MicOff className="w-4 h-4 shrink-0" style={{ color: 'var(--status-danger-text)' }} />
                      <span>Capturing microphone audio — speak in English or Hinglish, then click Stop &amp; Transcribe</span>
                    </>
                  )}
                </div>
                {isMicRecording && (
                  <div className="flex items-end gap-1 h-7 shrink-0" aria-hidden="true">
                    {micLevels.map((h, i) => (
                      <span
                        key={i}
                        style={{ height: `${h}px`, backgroundColor: 'var(--text-primary)' }}
                        className="w-1 rounded-xs transition-all duration-100"
                      />
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Split Content: Dual-Channel Transcript | Gemini AI Co-Pilot Assist */}
            <div
              className={`grid grid-cols-1 ${
                compactPanel
                  ? 'divide-y divide-[var(--border-primary)]'
                  : 'lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-primary)]'
              }`}
            >
              {/* Transcript Column */}
              <div
                className={`${compactPanel ? 'flex flex-col' : 'lg:col-span-7 flex flex-col'} min-w-0 ${
                  !compactPanel && mobilePaneTab === 'assist' ? 'hidden lg:flex' : ''
                }`}
              >
                <div className="px-4 sm:px-5 py-3 border-b border-[var(--border-primary)] flex flex-wrap items-center justify-between gap-2 bg-[var(--bg-transcript)]">
                  <span className="font-mono text-[12px] font-bold text-[var(--text-primary)]">
                    Dual-Channel Diarized Transcript
                  </span>
                  <span className="font-mono text-[11px] text-[var(--text-muted)]">
                    Ch 1: Counselor Mic · Ch 2: System Audio Loopback
                  </span>
                </div>

                <div className="p-3.5 sm:p-5 space-y-4 min-h-[260px] max-h-[55dvh] lg:h-[420px] lg:max-h-none overflow-y-auto bg-[var(--bg-transcript)]">
                  {turns.length === 0 ? (
                    <div className="min-h-[210px] h-full flex flex-col items-center justify-center text-center max-w-sm mx-auto">
                      <div className="w-11 h-11 rounded-[10px] bg-[var(--bg-kb-card)] border border-[var(--border-primary)] flex items-center justify-center text-[var(--text-secondary)] mb-3">
                        <Mic className="w-5 h-5" />
                      </div>
                      <p className="font-mono text-[14px] font-bold text-[var(--text-primary)]">
                        No live transcript captured yet
                      </p>
                      <p className="text-[13px] text-[var(--text-secondary)] mt-1.5 leading-relaxed">
                        {captureMode === 'demo'
                          ? 'Click "Start Live Call" above to stream a dual-channel Hinglish or English admissions call and watch Gemini surface verified cue cards in real time.'
                          : 'Click "Record Live Segment" to speak into your microphone, or type a live student question below to test real-time RAG cue cards.'}
                      </p>
                    </div>
                  ) : (
                    turns.map((turn) => {
                      const isCounselor = turn.speaker === 'Counselor';
                      return (
                        <div key={turn.id} className="space-y-1.5 min-w-0">
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <span className="font-mono text-[12px] font-bold text-[var(--text-primary)]">
                              {turn.speaker}{' '}
                              <span className="font-normal text-[var(--text-muted)]">
                                · {turn.channel}
                              </span>
                            </span>
                            <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)] shrink-0">
                              {turn.timestamp}
                            </span>
                          </div>
                          <p
                            className={`text-[14px] leading-relaxed px-3.5 py-2.5 rounded-[8px] border [overflow-wrap:anywhere] ${
                              isCounselor
                                ? 'bg-[var(--bg-card)] border-[var(--border-primary)] text-[var(--text-primary)]'
                                : 'bg-[var(--bg-secondary)] border-[var(--border-primary)] text-[var(--text-primary)]'
                            }`}
                          >
                            {turn.text}
                          </p>
                        </div>
                      );
                    })
                  )}
                  <div ref={transcriptEndRef} />
                </div>

                {/* Live Turn Injection Bar */}
                <form
                  onSubmit={handleInjectTurn}
                  className="px-3.5 sm:px-4 py-3 border-t border-[var(--border-primary)] bg-[var(--bg-secondary)] flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
                >
                  <select
                    value={manualSpeaker}
                    onChange={(e) =>
                      setManualSpeaker(e.target.value as 'Counselor' | 'Student' | 'Parent')
                    }
                    aria-label="Speaker channel"
                    className="ciq-select w-full sm:w-auto shrink-0"
                  >
                    <option value="Student">Student (Ch 2)</option>
                    <option value="Parent">Parent (Ch 2)</option>
                    <option value="Counselor">Counselor (Ch 1)</option>
                  </select>
                  <input
                    type="text"
                    value={manualInput}
                    onChange={(e) => setManualInput(e.target.value)}
                    placeholder="Type a live utterance to test instant RAG cue cards..."
                    className="ciq-input flex-1 min-w-0"
                  />
                  <button
                    type="submit"
                    disabled={!manualInput.trim()}
                    className="ciq-btn-primary w-full sm:w-auto shrink-0"
                  >
                    <Send className="w-3.5 h-3.5 shrink-0" />
                    Send
                  </button>
                </form>
              </div>

              {/* Real-Time Co-Pilot Assist Column */}
              <div
                className={`${
                  compactPanel
                    ? 'p-3.5 sm:p-5 space-y-5 bg-[var(--bg-assistant)]'
                    : 'lg:col-span-5 p-3.5 sm:p-5 space-y-5 bg-[var(--bg-assistant)]'
                } min-w-0 ${!compactPanel && mobilePaneTab === 'transcript' ? 'hidden lg:block' : ''}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--border-primary)]">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${isAssistLoading ? 'animate-pulse' : ''}`}
                      style={{ backgroundColor: 'var(--text-primary)' }}
                      aria-hidden="true"
                    />
                    <span className="font-mono text-[13px] font-bold text-[var(--text-primary)]">
                      Live Gemini Co-Pilot Assist
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => runLiveAssist(turns)}
                    disabled={turns.length === 0 || isAssistLoading}
                    className="ciq-btn-ghost !min-h-[30px] !px-2 !text-[11px]"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isAssistLoading ? 'animate-spin' : ''}`} />
                    {isAssistLoading ? 'Updating...' : 'Refresh Assist'}
                  </button>
                </div>

                {/* Live Objection Alert */}
                {liveAssist?.objectionAlert?.detected && (
                  <div
                    className="p-3.5 rounded-[8px] border space-y-1.5 min-w-0"
                    style={{
                      backgroundColor: 'var(--status-warning-bg)',
                      borderColor: 'var(--status-warning-border)',
                      color: 'var(--status-warning-text)',
                    }}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-mono text-[12px] font-bold">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        Objection — {liveAssist.objectionAlert.category}
                      </span>
                      <span className="font-mono text-[11px] font-bold">
                        {liveAssist.objectionAlert.severity}
                      </span>
                    </div>
                    <p className="text-[13px] leading-relaxed [overflow-wrap:anywhere]">
                      {liveAssist.objectionAlert.signal}
                    </p>
                    <div className="pt-2 border-t border-[var(--border-primary)] text-[13px] text-[var(--text-primary)] [overflow-wrap:anywhere]">
                      <span className="font-mono text-[11px] font-bold">Suggested response:</span>{' '}
                      {liveAssist.objectionAlert.suggestedCounter}
                    </div>
                  </div>
                )}

                {/* Verified RAG Cue Cards */}
                <div className="space-y-2.5 min-w-0">
                  <div className="flex items-center gap-1.5 font-mono text-[12px] font-bold text-[var(--text-primary)]">
                    <BookOpen className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0" />
                    <span>Verified Knowledge Base Cue Cards</span>
                  </div>
                  {liveAssist && liveAssist.cueCards.length > 0 ? (
                    <div className="divide-y divide-[var(--border-primary)] border border-[var(--border-primary)] rounded-[8px] bg-[var(--bg-kb-card)]">
                      {liveAssist.cueCards.map((card, idx) => (
                        <div key={idx} className="p-3.5 space-y-1 min-w-0">
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <span className="font-mono text-[12px] font-bold text-[var(--text-primary)] [overflow-wrap:anywhere]">
                              {card.title}
                            </span>
                            <span className="font-mono text-[11px] text-[var(--text-muted)] shrink-0">
                              {card.sourceRef}
                            </span>
                          </div>
                          <p className="text-[13px] text-[var(--text-secondary)] leading-relaxed [overflow-wrap:anywhere]">
                            {card.verifiedAnswer}
                          </p>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="p-3.5 border border-[var(--border-primary)] rounded-[8px] bg-[var(--bg-kb-card)] text-[13px] text-[var(--text-secondary)] leading-relaxed">
                      Official policy cards appear automatically when fees, hostel charges, scholarships, placements, or deadlines are mentioned.
                    </div>
                  )}
                </div>

                {/* Mandatory Counseling Checklist */}
                <div className="space-y-2.5 pt-3 border-t border-[var(--border-primary)] min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-mono text-[12px] font-bold text-[var(--text-primary)]">
                      <CheckSquare className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0" />
                      Mandatory Counseling Checklist
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-[var(--text-secondary)]">
                      {coveredChecklistSet.size} / {checklist.length} covered
                    </span>
                  </div>
                  <div className="divide-y divide-[var(--border-primary)] border border-[var(--border-primary)] rounded-[8px] bg-[var(--bg-card)] overflow-hidden">
                    {checklist.map((item) => {
                      const done = coveredChecklistSet.has(item.id);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => toggleChecklistManual(item.id)}
                          className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2.5 text-left hover:bg-[var(--bg-secondary)] transition-colors"
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <span
                              className="w-4 h-4 rounded-[4px] border flex items-center justify-center shrink-0 transition-colors"
                              style={
                                done
                                  ? {
                                      backgroundColor: 'var(--btn-primary-bg)',
                                      borderColor: 'var(--btn-primary-bg)',
                                      color: 'var(--btn-primary-text)',
                                    }
                                  : {
                                      backgroundColor: 'var(--bg-input)',
                                      borderColor: 'var(--border-input)',
                                    }
                              }
                            >
                              {done && <Check className="w-3 h-3" />}
                            </span>
                            <span
                              className={`text-[13px] [overflow-wrap:anywhere] ${
                                done
                                  ? 'text-[var(--text-primary)] font-medium'
                                  : 'text-[var(--text-secondary)]'
                              }`}
                            >
                              {item.label}
                            </span>
                          </span>
                          {done && (
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: 'var(--status-success-text)' }}
                              aria-label="Completed"
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Post-Call Structured Analysis Panel */}
      {isAnalyzingCall && !isUpdatingForStudent && (
        <div className="ciq-card p-8 text-center space-y-3">
          <Loader2 className="w-6 h-6 animate-spin text-[var(--text-primary)] mx-auto" />
          <div className="font-mono text-[15px] font-bold text-[var(--text-primary)]">
            Generating Structured Post-Call Analysis &amp; Follow-Up Drafts
          </div>
          <p className="text-[13px] text-[var(--text-secondary)]">
            Standardizing Hinglish remarks into English CRM fields, extracting commitments, and scoring lead temperature...
          </p>
          <div className="flex items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={handlePauseCallAnalysis}
              className="ciq-btn-secondary"
            >
              <Pause className="w-3.5 h-3.5" />
              Pause
            </button>
            <button
              type="button"
              onClick={handleCancelCallAnalysis}
              className="ciq-btn-secondary"
              style={{
                color: 'var(--status-danger-text)',
                borderColor: 'var(--status-danger-border)',
              }}
            >
              <X className="w-3.5 h-3.5" />
              Cancel
            </button>
          </div>
        </div>
      )}

      {isAnalysisPaused && !isAnalyzingCall && (
        <div
          className="rounded-[10px] border p-5 flex flex-wrap items-center justify-between gap-4"
          style={{
            backgroundColor: 'var(--status-warning-bg)',
            borderColor: 'var(--status-warning-border)',
            color: 'var(--status-warning-text)',
          }}
        >
          <div>
            <div className="font-mono text-[14px] font-bold">Post-Call Analysis Paused</div>
            <p className="text-[13px] mt-0.5">
              Resume analysis for {selectedStudent.name}, or cancel to edit the call transcript first.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleEndCallAndAnalyze()}
              className="ciq-btn-primary"
            >
              <Play className="w-3.5 h-3.5" />
              Resume Analysis
            </button>
            <button
              type="button"
              onClick={handleCancelCallAnalysis}
              className="ciq-btn-secondary"
              style={{
                color: 'var(--status-danger-text)',
                borderColor: 'var(--status-danger-border)',
              }}
            >
              <X className="w-3.5 h-3.5" />
              Cancel
            </button>
          </div>
        </div>
      )}

      {postAnalysis && (
        <AnalysisReviewCard
          analysis={postAnalysis}
          student={selectedStudent}
          students={students}
          transcript={turns.map((t) => `${t.speaker}: ${t.text}`).join('\n')}
          isUpdatingForStudent={isUpdatingForStudent}
          onSelectStudentId={handleLinkedStudentChange}
          onViewProfile={onViewStudentProfile}
          durationSec={Math.max(elapsedSec, turns.length * 24)}
          source="Live Co-Pilot"
          onSave={handleSaveAnalysis}
          onDiscard={() => {
            setPostAnalysis(null);
            setAnalysisSaved(false);
          }}
          saved={analysisSaved}
        />
      )}
    </div>
  );
}
