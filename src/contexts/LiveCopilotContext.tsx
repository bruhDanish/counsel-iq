import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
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

const COPILOT_SESSION_STORAGE_PREFIX = 'counseliq_copilot_session_v1_';

interface PersistedCopilotSnapshot {
  uid: string;
  studentId: string;
  captureMode: 'demo' | 'mic';
  isCallActive: boolean;
  wasMicActive: boolean;
  elapsedSec: number;
  demoTurnIndex: number;
  turns: TranscriptTurn[];
  liveAssist: LiveAssistResponse | null;
  manualCheckedIds: string[];
  savedAt: number;
}

function getSessionKey(uid: string | null): string {
  return `${COPILOT_SESSION_STORAGE_PREFIX}${uid ?? 'demo'}`;
}

function loadCopilotSnapshot(uid: string | null): PersistedCopilotSnapshot | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(getSessionKey(uid));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedCopilotSnapshot;
    if (!parsed || typeof parsed !== 'object' || parsed.uid !== (uid ?? 'demo')) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function clearCopilotSnapshot(uid: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.removeItem(getSessionKey(uid));
  } catch {
    // Ignore storage errors
  }
}

export function formatCopilotClock(sec: number): string {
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

export interface LiveCopilotContextValue {
  students: StudentProfile[];
  selectedStudent: StudentProfile | undefined;
  activeScenario: DemoScenario | null;
  counselorName: string;
  knowledgeBase: KnowledgeBaseItem[];
  checklist: ChecklistItem[];
  scenarios: DemoScenario[];

  captureMode: 'demo' | 'mic';
  setCaptureMode: (mode: 'demo' | 'mic') => void;
  compactPanel: boolean;
  setCompactPanel: React.Dispatch<React.SetStateAction<boolean>>;
  mobilePaneTab: 'both' | 'transcript' | 'assist';
  setMobilePaneTab: (tab: 'both' | 'transcript' | 'assist') => void;

  isCallActive: boolean;
  isDemoPlaying: boolean;
  isDemoPaused: boolean;
  elapsedSec: number;
  turns: TranscriptTurn[];
  demoTurnIndex: number;

  manualSpeaker: 'Counselor' | 'Student' | 'Parent';
  setManualSpeaker: (speaker: 'Counselor' | 'Student' | 'Parent') => void;
  manualInput: string;
  setManualInput: (val: string) => void;

  isMicRecording: boolean;
  isTranscribingMic: boolean;
  micLevels: number[];
  micInterruptedNotice: boolean;
  dismissMicInterruptedNotice: () => void;

  liveAssist: LiveAssistResponse | null;
  isAssistLoading: boolean;
  manualCheckedIds: string[];
  coveredChecklistSet: Set<string>;
  toggleChecklistManual: (id: string) => void;
  errorMsg: string | null;
  clearError: () => void;

  isAnalyzingCall: boolean;
  isUpdatingForStudent: boolean;
  isAnalysisPaused: boolean;
  postAnalysis: CallAnalysisResult | null;
  analysisSaved: boolean;

  selectStudentForCopilot: (studentId: string) => void;
  startDemoCall: () => void;
  toggleDemoPause: () => void;
  endCallSession: () => void;
  startMicRecording: () => Promise<void>;
  stopMicRecording: () => void;
  submitRagChatTurn: () => void;
  refreshLiveAssist: () => Promise<void>;
  endCallAndAnalyze: () => Promise<void>;
  pauseCallAnalysis: () => void;
  cancelCallAnalysis: () => void;
  changePostAnalysisStudent: (nextStudentId: string) => void;
  savePostAnalysis: (edited: CallAnalysisResult) => void;
  discardPostAnalysis: () => void;
  viewStudentProfile: (studentId: string) => void;
}

const LiveCopilotContext = createContext<LiveCopilotContextValue | null>(null);

interface LiveCopilotProviderProps {
  children: ReactNode;
  userId: string | null;
  demoToken?: string | null;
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

export function LiveCopilotProvider({
  children,
  userId,
  demoToken,
  students,
  selectedStudentId,
  onSelectStudent,
  counselorName,
  knowledgeBase,
  checklist,
  scenarios,
  onViewStudentProfile,
  onSaveCallAnalysis,
}: LiveCopilotProviderProps) {
  const [captureMode, setCaptureMode] = useState<'demo' | 'mic'>('demo');
  const [compactPanel, setCompactPanel] = useState(false);
  const [mobilePaneTab, setMobilePaneTab] = useState<'both' | 'transcript' | 'assist'>('both');

  const [isCallActive, setIsCallActive] = useState(false);
  const [isDemoPlaying, setIsDemoPlaying] = useState(false);
  const [isDemoPaused, setIsDemoPaused] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [turns, setTurns] = useState<TranscriptTurn[]>([]);
  const [demoTurnIndex, setDemoTurnIndex] = useState(0);

  const [manualSpeaker, setManualSpeaker] = useState<'Counselor' | 'Student' | 'Parent'>('Student');
  const [manualInput, setManualInput] = useState('');

  const [isMicRecording, setIsMicRecording] = useState(false);
  const [isTranscribingMic, setIsTranscribingMic] = useState(false);
  const [micLevels, setMicLevels] = useState<number[]>([8, 12, 16, 10, 14, 18, 12, 9, 15, 11]);
  const [micInterruptedNotice, setMicInterruptedNotice] = useState(false);

  const [liveAssist, setLiveAssist] = useState<LiveAssistResponse | null>(null);
  const [isAssistLoading, setIsAssistLoading] = useState(false);
  const [manualCheckedIds, setManualCheckedIds] = useState<string[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [isAnalyzingCall, setIsAnalyzingCall] = useState(false);
  const [isUpdatingForStudent, setIsUpdatingForStudent] = useState(false);
  const [isAnalysisPaused, setIsAnalysisPaused] = useState(false);
  const [postAnalysis, setPostAnalysis] = useState<CallAnalysisResult | null>(null);
  const [analysisSaved, setAnalysisSaved] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaChunksRef = useRef<Blob[]>([]);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserIntervalRef = useRef<number | null>(null);
  const analyzeAbortRef = useRef<AbortController | null>(null);
  const analyzeActionRef = useRef<'pause' | 'cancel' | null>(null);
  const assistSeqRef = useRef(0);
  const lastAssistedCountRef = useRef(0);
  const turnsRef = useRef<TranscriptTurn[]>(turns);
  const elapsedSecRef = useRef(elapsedSec);
  const selectedStudentRef = useRef<StudentProfile | undefined>(undefined);
  const activeUidRef = useRef<string | null>(userId);
  const restoredForUidRef = useRef<string | null>(null);
  const prevStudentIdRef = useRef<string>(selectedStudentId);

  turnsRef.current = turns;
  elapsedSecRef.current = elapsedSec;

  const selectedStudent = useMemo(
    () => students.find((s) => s.id === selectedStudentId) ?? students[0],
    [students, selectedStudentId]
  );
  selectedStudentRef.current = selectedStudent;

  // Strictly match scenario to the active student by stable studentId — never silently fall back to Aarav
  const activeScenario = useMemo(() => {
    if (!selectedStudent) return null;
    return scenarios.find((sc) => sc.studentId === selectedStudent.id) ?? null;
  }, [scenarios, selectedStudent]);

  const stopHardwareMic = useCallback(() => {
    if (analyserIntervalRef.current) {
      window.clearInterval(analyserIntervalRef.current);
      analyserIntervalRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // Ignore already-stopped recorder
      }
    }
    mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    mediaStreamRef.current = null;
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setIsMicRecording(false);
  }, []);

  const resetPlaybackAndSession = useCallback(
    (uidToClear: string | null) => {
      stopHardwareMic();
      analyzeAbortRef.current?.abort();
      analyzeAbortRef.current = null;
      assistSeqRef.current += 1;
      lastAssistedCountRef.current = 0;

      setIsCallActive(false);
      setIsDemoPlaying(false);
      setIsDemoPaused(false);
      setElapsedSec(0);
      setTurns([]);
      setDemoTurnIndex(0);
      setLiveAssist(null);
      setIsAssistLoading(false);
      setManualCheckedIds([]);
      setErrorMsg(null);
      setIsAnalyzingCall(false);
      setIsUpdatingForStudent(false);
      setIsAnalysisPaused(false);
      setPostAnalysis(null);
      setAnalysisSaved(false);
      setMicInterruptedNotice(false);
      clearCopilotSnapshot(uidToClear);
    },
    [stopHardwareMic]
  );

  // Reset Co-Pilot session whenever signed-in account changes or signs out
  useEffect(() => {
    const prevUid = activeUidRef.current;
    activeUidRef.current = userId;
    if (prevUid !== userId) {
      restoredForUidRef.current = null;
      resetPlaybackAndSession(prevUid);
    }
  }, [userId, resetPlaybackAndSession]);

  // Restore recoverable session after page reload (once students load for this UID)
  useEffect(() => {
    const scopeKey = userId ?? 'demo';
    if (restoredForUidRef.current === scopeKey || students.length === 0) return;

    const snap = loadCopilotSnapshot(userId);
    restoredForUidRef.current = scopeKey;
    if (!snap) return;

    if (snap.studentId && students.some((s) => s.id === snap.studentId)) {
      onSelectStudent(snap.studentId);
      prevStudentIdRef.current = snap.studentId;
    }
    setCaptureMode(snap.captureMode);
    setElapsedSec(snap.elapsedSec);
    setTurns(snap.turns);
    setDemoTurnIndex(snap.demoTurnIndex);
    setLiveAssist(snap.liveAssist);
    setManualCheckedIds(snap.manualCheckedIds);
    lastAssistedCountRef.current = snap.turns.length;

    // On browser reload, do NOT auto-play demo and do NOT pretend mic stream is still live
    setIsDemoPlaying(false);
    setIsDemoPaused(false);
    setIsCallActive(snap.isCallActive && snap.turns.length > 0);
    if (snap.wasMicActive) {
      setMicInterruptedNotice(true);
    }
  }, [userId, students, onSelectStudent]);

  // Persist recoverable session state inside sessionStorage so accidental page refresh is handled cleanly
  useEffect(() => {
    const uidScope = userId ?? 'demo';
    if (restoredForUidRef.current !== uidScope) return;
    if (!isCallActive && turns.length === 0 && !liveAssist) {
      clearCopilotSnapshot(userId);
      return;
    }
    const payload: PersistedCopilotSnapshot = {
      uid: uidScope,
      studentId: selectedStudent?.id ?? '',
      captureMode,
      isCallActive,
      wasMicActive: isMicRecording,
      elapsedSec,
      demoTurnIndex,
      turns,
      liveAssist,
      manualCheckedIds,
      savedAt: Date.now(),
    };
    try {
      sessionStorage.setItem(getSessionKey(userId), JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }
  }, [
    userId,
    selectedStudent?.id,
    captureMode,
    isCallActive,
    isMicRecording,
    elapsedSec,
    demoTurnIndex,
    turns,
    liveAssist,
    manualCheckedIds,
  ]);

  // When selected student changes while no active call or post-call review is locked,
  // reset stale demo playback/transcripts so Aarav's call never carries over to Kabir.
  useEffect(() => {
    const prev = prevStudentIdRef.current;
    const current = selectedStudent?.id ?? '';
    if (!current || prev === current) return;
    prevStudentIdRef.current = current;

    if (!isCallActive && !isDemoPlaying && !isMicRecording && !postAnalysis) {
      assistSeqRef.current += 1;
      lastAssistedCountRef.current = 0;
      setDemoTurnIndex(0);
      setTurns([]);
      setLiveAssist(null);
      setIsAssistLoading(false);
      setManualCheckedIds([]);
      setErrorMsg(null);
      setElapsedSec(0);
      setMicInterruptedNotice(false);
    }
  }, [selectedStudent?.id, isCallActive, isDemoPlaying, isMicRecording, postAnalysis]);

  // Call clock timer: advances ONLY when an active call/demo/mic session is actively running
  useEffect(() => {
    const shouldTick =
      (isDemoPlaying && !isDemoPaused) ||
      isMicRecording ||
      (isCallActive && captureMode === 'mic' && !isDemoPaused);
    if (!shouldTick) return;

    const id = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [isDemoPlaying, isDemoPaused, isMicRecording, isCallActive, captureMode]);

  // Strictly manual Demo Playback streamer:
  // ONLY runs when `isDemoPlaying === true`. RAG chatbox NEVER toggles `isDemoPlaying`.
  // Notice `elapsedSec` is intentionally excluded from deps (reads elapsedSecRef) so timers don't reset every second.
  useEffect(() => {
    if (!isDemoPlaying || isDemoPaused || captureMode !== 'demo' || !activeScenario) return;
    if (demoTurnIndex >= activeScenario.turns.length) return;

    const scenarioStudentId = activeScenario.studentId;
    const delay = demoTurnIndex === 0 ? 450 : 3400;
    const timer = window.setTimeout(() => {
      if (selectedStudentRef.current?.id !== scenarioStudentId) return;
      const next = activeScenario.turns[demoTurnIndex];
      if (!next) return;
      const newTurn: TranscriptTurn = {
        id: `turn-${Date.now()}-${demoTurnIndex}`,
        speaker: next.speaker,
        channel: next.speaker === 'Counselor' ? 'Mic (Ch 1)' : 'Loopback (Ch 2)',
        timestamp: formatCopilotClock(elapsedSecRef.current),
        text: next.text,
      };
      setTurns((prev) => [...prev, newTurn]);
      setDemoTurnIndex((i) => i + 1);
    }, delay);

    return () => window.clearTimeout(timer);
  }, [isDemoPlaying, isDemoPaused, captureMode, demoTurnIndex, activeScenario]);

  // Run Gemini Live Assist with request sequence & student ID guard so stale requests never overwrite current student
  const runLiveAssist = useCallback(
    async (currentTurns: TranscriptTurn[], targetStudentOverride?: StudentProfile) => {
      if (currentTurns.length === 0) return;
      const targetStudent = targetStudentOverride ?? selectedStudentRef.current;
      const requestSeq = ++assistSeqRef.current;
      const expectedUid = activeUidRef.current;
      const expectedStudentId = targetStudent?.id ?? '';

      setIsAssistLoading(true);
      setErrorMsg(null);
      try {
        const result = await fetchLiveAssist({
          transcriptLines: currentTurns.map((t) => ({ speaker: t.speaker, text: t.text })),
          knowledgeBase,
          checklistItems: checklist,
          studentContext: targetStudent ?? {},
          demoToken,
        });
        if (
          assistSeqRef.current !== requestSeq ||
          activeUidRef.current !== expectedUid ||
          (expectedStudentId && selectedStudentRef.current?.id !== expectedStudentId)
        ) {
          return;
        }
        setLiveAssist(result);
      } catch (err) {
        if (assistSeqRef.current !== requestSeq || activeUidRef.current !== expectedUid) {
          return;
        }
        setErrorMsg(err instanceof Error ? err.message : 'Failed to run live co-pilot assist.');
      } finally {
        if (assistSeqRef.current === requestSeq) {
          setIsAssistLoading(false);
        }
      }
    },
    [knowledgeBase, checklist]
  );

  // Auto-trigger Gemini assist during live demo / mic turns (every 2, 3, 4, 6... turns)
  useEffect(() => {
    if (!isCallActive || turns.length === 0) return;
    const shouldTrigger =
      turns.length !== lastAssistedCountRef.current &&
      (turns.length === 2 || turns.length === 3 || turns.length % 2 === 0);

    if (shouldTrigger) {
      lastAssistedCountRef.current = turns.length;
      void runLiveAssist(turns);
    }
  }, [turns, isCallActive, runLiveAssist]);

  // Clean up hardware streams only when the root provider itself unmounts (app unmount)
  useEffect(() => {
    return () => {
      stopHardwareMic();
      analyzeAbortRef.current?.abort();
    };
  }, [stopHardwareMic]);

  const selectStudentForCopilot = useCallback(
    (nextStudentId: string) => {
      if (isCallActive || isDemoPlaying || isMicRecording) return;
      prevStudentIdRef.current = nextStudentId;
      assistSeqRef.current += 1;
      lastAssistedCountRef.current = 0;
      setIsDemoPlaying(false);
      setIsDemoPaused(false);
      setDemoTurnIndex(0);
      setTurns([]);
      setLiveAssist(null);
      setIsAssistLoading(false);
      setManualCheckedIds([]);
      setPostAnalysis(null);
      setAnalysisSaved(false);
      setErrorMsg(null);
      setElapsedSec(0);
      setMicInterruptedNotice(false);
      onSelectStudent(nextStudentId);
    },
    [isCallActive, isDemoPlaying, isMicRecording, onSelectStudent]
  );

  const startDemoCall = useCallback(() => {
    if (!activeScenario) {
      setErrorMsg(
        `No seeded demo scenario is available for ${selectedStudent?.name ?? 'this student'}. Switch to Live Microphone Capture or ask a RAG question below.`
      );
      return;
    }
    setErrorMsg(null);
    setPostAnalysis(null);
    setAnalysisSaved(false);
    setLiveAssist(null);
    setManualCheckedIds([]);
    setTurns([]);
    setDemoTurnIndex(0);
    setElapsedSec(0);
    setMicInterruptedNotice(false);
    lastAssistedCountRef.current = 0;
    setIsDemoPaused(false);
    setIsCallActive(true);
    setIsDemoPlaying(true);
  }, [activeScenario, selectedStudent?.name]);

  const toggleDemoPause = useCallback(() => {
    if (!isDemoPlaying) return;
    setIsDemoPaused((prev) => !prev);
  }, [isDemoPlaying]);

  const endCallSession = useCallback(() => {
    resetPlaybackAndSession(activeUidRef.current);
  }, [resetPlaybackAndSession]);

  const startMicRecording = useCallback(async () => {
    setErrorMsg(null);
    setMicInterruptedNotice(false);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const audioCtx = new AudioContext();
      audioCtxRef.current = audioCtx;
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
        if (mediaStreamRef.current === stream) {
          mediaStreamRef.current = null;
        }
        void audioCtx.close().catch(() => {});
        if (audioCtxRef.current === audioCtx) {
          audioCtxRef.current = null;
        }
        setIsMicRecording(false);

        const rawMime = recorder.mimeType || supportedMime || 'audio/webm';
        const cleanMime = rawMime.split(';')[0].trim() || 'audio/webm';
        const blob = new Blob(mediaChunksRef.current, { type: rawMime || cleanMime });
        if (blob.size < 500) {
          setErrorMsg('Recorded audio segment was too short. Please speak for at least 1 second before stopping.');
          return;
        }

        const expectedUid = activeUidRef.current;
        setIsTranscribingMic(true);
        try {
          const base64Audio = await blobToBase64(blob);
          const { transcript } = await transcribeAudioFile({
            mimeType: cleanMime,
            base64Audio,
            studentContext: selectedStudentRef.current,
            counselorName,
            knowledgeBase,
            defaultSpeaker: manualSpeaker,
            isLiveSegment: true,
          });
          if (activeUidRef.current !== expectedUid) return;

          const parsedLines = transcript
            .split('\n')
            .map((l) => l.trim())
            .filter(Boolean);

          const stamp = formatCopilotClock(elapsedSecRef.current);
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
            lastAssistedCountRef.current = updated.length;
            void runLiveAssist(updated);
          }
        } catch (err) {
          if (activeUidRef.current === expectedUid) {
            setErrorMsg(err instanceof Error ? err.message : 'Microphone transcription failed.');
          }
        } finally {
          if (activeUidRef.current === expectedUid) {
            setIsTranscribingMic(false);
          }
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
        'Microphone access was blocked or unavailable. You can still ask RAG questions below or run a Play Demo Stream.'
      );
    }
  }, [counselorName, isCallActive, knowledgeBase, manualSpeaker, runLiveAssist]);

  const stopMicRecording = useCallback(() => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  }, []);

  /**
   * Sends a RAG question / live utterance turn cleanly WITHOUT ever starting,
   * resuming, or advancing demo playback (`isDemoPlaying` remains untouched).
   */
  const submitRagChatTurn = useCallback(() => {
    const trimmed = manualInput.trim();
    if (!trimmed) return;

    const newTurn: TranscriptTurn = {
      id: `manual-${Date.now()}`,
      speaker: manualSpeaker,
      channel: manualSpeaker === 'Counselor' ? 'Mic (Ch 1)' : 'Loopback (Ch 2)',
      timestamp: formatCopilotClock(elapsedSecRef.current),
      text: trimmed,
    };
    const nextTurns = [...turnsRef.current, newTurn];
    setTurns(nextTurns);
    setManualInput('');
    lastAssistedCountRef.current = nextTurns.length;
    void runLiveAssist(nextTurns);
  }, [manualInput, manualSpeaker, runLiveAssist]);

  const refreshLiveAssist = useCallback(async () => {
    await runLiveAssist(turnsRef.current);
  }, [runLiveAssist]);

  const runPostCallAnalysis = useCallback(
    async (
      targetStudent: StudentProfile,
      previousStudent?: StudentProfile,
      options?: { keepExistingAnalysis?: boolean }
    ) => {
      const currentTurns = turnsRef.current;
      if (currentTurns.length === 0) return;

      analyzeAbortRef.current?.abort();
      const controller = new AbortController();
      analyzeAbortRef.current = controller;
      analyzeActionRef.current = null;
      const expectedUid = activeUidRef.current;

      setIsAnalysisPaused(false);
      setIsAnalyzingCall(true);
      setIsUpdatingForStudent(Boolean(options?.keepExistingAnalysis));
      setErrorMsg(null);
      try {
        const fullTranscript = currentTurns.map((t) => `${t.speaker}: ${t.text}`).join('\n');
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
        if (activeUidRef.current !== expectedUid) return;
        setPostAnalysis(result);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          if (analyzeActionRef.current === 'pause') {
            setIsAnalysisPaused(true);
          }
          return;
        }
        if (activeUidRef.current === expectedUid) {
          setErrorMsg(err instanceof Error ? err.message : 'Post-call analysis failed.');
        }
      } finally {
        if (analyzeAbortRef.current === controller) {
          analyzeAbortRef.current = null;
        }
        if (activeUidRef.current === expectedUid) {
          setIsAnalyzingCall(false);
          setIsUpdatingForStudent(false);
        }
      }
    },
    [counselorName, knowledgeBase]
  );

  const endCallAndAnalyze = useCallback(async () => {
    if (isMicRecording) stopMicRecording();
    setIsDemoPlaying(false);
    setIsDemoPaused(false);
    setIsCallActive(false);
    if (selectedStudentRef.current) {
      await runPostCallAnalysis(selectedStudentRef.current);
    }
  }, [isMicRecording, stopMicRecording, runPostCallAnalysis]);

  const pauseCallAnalysis = useCallback(() => {
    if (!isAnalyzingCall) return;
    analyzeActionRef.current = 'pause';
    analyzeAbortRef.current?.abort();
  }, [isAnalyzingCall]);

  const cancelCallAnalysis = useCallback(() => {
    analyzeActionRef.current = 'cancel';
    analyzeAbortRef.current?.abort();
    setIsAnalysisPaused(false);
    setIsAnalyzingCall(false);
  }, []);

  const changePostAnalysisStudent = useCallback(
    (nextStudentId: string) => {
      const prevStudent = selectedStudentRef.current;
      if (!prevStudent) return;
      const nextStudent = students.find((s) => s.id === nextStudentId);
      prevStudentIdRef.current = nextStudentId;
      onSelectStudent(nextStudentId);
      setAnalysisSaved(false);

      if (!nextStudent || prevStudent.id === nextStudent.id) return;

      if (postAnalysis && turnsRef.current.length > 0) {
        setPostAnalysis((prev) =>
          prev ? adaptAnalysisForStudent(prev, prevStudent, nextStudent) : prev
        );
        void runPostCallAnalysis(nextStudent, prevStudent, { keepExistingAnalysis: true });
      }
    },
    [students, onSelectStudent, postAnalysis, runPostCallAnalysis]
  );

  const coveredChecklistSet = useMemo(
    () => new Set([...(liveAssist?.coveredChecklistIds ?? []), ...manualCheckedIds]),
    [liveAssist?.coveredChecklistIds, manualCheckedIds]
  );

  const toggleChecklistManual = useCallback((id: string) => {
    setManualCheckedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }, []);

  const savePostAnalysis = useCallback(
    (edited: CallAnalysisResult) => {
      const currentStudent = selectedStudentRef.current;
      if (!currentStudent) return;
      const currentTurns = turnsRef.current;
      const fullTranscript = currentTurns.map((t) => `${t.speaker}: ${t.text}`).join('\n');
      onSaveCallAnalysis({
        studentId: currentStudent.id,
        transcript: fullTranscript,
        durationSec: Math.max(elapsedSecRef.current, currentTurns.length * 24),
        source: 'Live Co-Pilot',
        analysis: edited,
        checklistCoveredCount: coveredChecklistSet.size,
      });
      setAnalysisSaved(true);
    },
    [onSaveCallAnalysis, coveredChecklistSet.size]
  );

  const discardPostAnalysis = useCallback(() => {
    setPostAnalysis(null);
    setAnalysisSaved(false);
  }, []);

  const viewStudentProfile = useCallback(
    (studentId: string) => {
      onViewStudentProfile?.(studentId);
    },
    [onViewStudentProfile]
  );

  const value = useMemo<LiveCopilotContextValue>(
    () => ({
      students,
      selectedStudent,
      activeScenario,
      counselorName,
      knowledgeBase,
      checklist,
      scenarios,
      captureMode,
      setCaptureMode,
      compactPanel,
      setCompactPanel,
      mobilePaneTab,
      setMobilePaneTab,
      isCallActive,
      isDemoPlaying,
      isDemoPaused,
      elapsedSec,
      turns,
      demoTurnIndex,
      manualSpeaker,
      setManualSpeaker,
      manualInput,
      setManualInput,
      isMicRecording,
      isTranscribingMic,
      micLevels,
      micInterruptedNotice,
      dismissMicInterruptedNotice: () => setMicInterruptedNotice(false),
      liveAssist,
      isAssistLoading,
      manualCheckedIds,
      coveredChecklistSet,
      toggleChecklistManual,
      errorMsg,
      clearError: () => setErrorMsg(null),
      isAnalyzingCall,
      isUpdatingForStudent,
      isAnalysisPaused,
      postAnalysis,
      analysisSaved,
      selectStudentForCopilot,
      startDemoCall,
      toggleDemoPause,
      endCallSession,
      startMicRecording,
      stopMicRecording,
      submitRagChatTurn,
      refreshLiveAssist,
      endCallAndAnalyze,
      pauseCallAnalysis,
      cancelCallAnalysis,
      changePostAnalysisStudent,
      savePostAnalysis,
      discardPostAnalysis,
      viewStudentProfile,
    }),
    [
      students,
      selectedStudent,
      activeScenario,
      counselorName,
      knowledgeBase,
      checklist,
      scenarios,
      captureMode,
      compactPanel,
      mobilePaneTab,
      isCallActive,
      isDemoPlaying,
      isDemoPaused,
      elapsedSec,
      turns,
      demoTurnIndex,
      manualSpeaker,
      manualInput,
      isMicRecording,
      isTranscribingMic,
      micLevels,
      micInterruptedNotice,
      liveAssist,
      isAssistLoading,
      manualCheckedIds,
      coveredChecklistSet,
      toggleChecklistManual,
      errorMsg,
      isAnalyzingCall,
      isUpdatingForStudent,
      isAnalysisPaused,
      postAnalysis,
      analysisSaved,
      selectStudentForCopilot,
      startDemoCall,
      toggleDemoPause,
      endCallSession,
      startMicRecording,
      stopMicRecording,
      submitRagChatTurn,
      refreshLiveAssist,
      endCallAndAnalyze,
      pauseCallAnalysis,
      cancelCallAnalysis,
      changePostAnalysisStudent,
      savePostAnalysis,
      discardPostAnalysis,
      viewStudentProfile,
    ]
  );

  return <LiveCopilotContext.Provider value={value}>{children}</LiveCopilotContext.Provider>;
}

export function useLiveCopilot(): LiveCopilotContextValue {
  const ctx = useContext(LiveCopilotContext);
  if (!ctx) {
    throw new Error('useLiveCopilot must be used within a LiveCopilotProvider');
  }
  return ctx;
}
