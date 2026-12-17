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
  CallerContextInfo,
  KnowledgeBaseItem,
  RecordingSessionRecord,
  StudentProfile,
} from '../types';
import { analyzeCallTranscript, transcribeAudioFile } from '../services/api';
import {
  deleteRecordingSessionCheckpoint,
  fetchRecordingSessions,
  saveRecordingSessionCheckpoint,
} from '../services/workspaceApi';
import {
  clearRecordingAudioForUser,
  deleteRecordingAudio,
  loadRecordingAudio,
  saveRecordingAudio,
} from '../utils/recordingAudioStore';

const SESSION_STORAGE_PREFIX = 'counseliq_rec_sessions_v1_';
const ACTIVE_SESSION_PREFIX = 'counseliq_rec_active_v1_';

interface AudioPayload {
  mimeType: string;
  base64Audio: string;
  fileName: string;
  sizeBytes: number;
}

interface RecordingAnalyzerContextValue {
  sessions: RecordingSessionRecord[];
  activeSession: RecordingSessionRecord;
  activeSessionId: string;
  hasLocalAudioForActive: boolean;
  createNewSession: (studentId?: string) => void;
  selectSession: (sessionId: string) => void;
  deleteSession: (sessionId: string) => void;
  uploadAndTranscribeFile: (file: File, student: StudentProfile | undefined) => Promise<void>;
  resumeTranscription: (student: StudentProfile | undefined) => Promise<void>;
  pauseTranscription: () => void;
  cancelTranscription: () => void;
  setSpeakerHint: (hint: string) => void;
  setTranscriptText: (text: string) => void;
  swapCounselorAndStudent: () => void;
  loadSampleTranscript: (sample: string) => void;
  startAnalysis: (student: StudentProfile | undefined) => Promise<void>;
  pauseAnalysis: () => void;
  cancelAnalysis: () => void;
  changeLinkedStudent: (nextStudentId: string) => void;
  saveCompletedAnalysis: (edited: CallAnalysisResult, student: StudentProfile | undefined) => void;
  discardAnalysis: () => void;
  dismissMessages: () => void;
}

const RecordingAnalyzerContext = createContext<RecordingAnalyzerContextValue | null>(null);

function makeSessionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `REC-${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  }
  return `REC-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function createBlankSession(studentId = ''): RecordingSessionRecord {
  const now = new Date().toISOString();
  return {
    sessionId: makeSessionId(),
    studentId,
    status: 'created',
    uploadedFileMeta: null,
    speakerHint: '',
    transcript: '',
    callerContext: null,
    analysis: null,
    saved: false,
    errorMsg: null,
    statusMessage: null,
    isTranscriptionPaused: false,
    isAnalysisPaused: false,
    createdAt: now,
    updatedAt: now,
  };
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function inferAudioMimeType(file: File): string {
  const cleanType = file.type.split(';')[0].trim().toLowerCase();
  if (cleanType) return cleanType;
  const lowerName = file.name.toLowerCase();
  if (lowerName.endsWith('.wav')) return 'audio/wav';
  if (lowerName.endsWith('.m4a') || lowerName.endsWith('.mp4')) return 'audio/mp4';
  if (lowerName.endsWith('.webm')) return 'audio/webm';
  if (lowerName.endsWith('.ogg')) return 'audio/ogg';
  return 'audio/mpeg';
}

function normalizeRestoredSession(rec: RecordingSessionRecord): RecordingSessionRecord {
  if (rec.status === 'transcribing') {
    return {
      ...rec,
      status: rec.uploadedFileMeta ? 'uploaded' : 'created',
      isTranscriptionPaused: Boolean(rec.uploadedFileMeta),
      statusMessage: rec.uploadedFileMeta
        ? 'Transcription paused after reload. Resume processing to continue.'
        : null,
    };
  }
  if (rec.status === 'analyzing') {
    return {
      ...rec,
      status: rec.transcript.trim().length >= 20 ? 'transcribed' : rec.uploadedFileMeta ? 'uploaded' : 'created',
      isAnalysisPaused: true,
      statusMessage: 'Analysis paused after reload. Click Resume or Analyze to continue.',
    };
  }
  if (rec.status === 'uploading') {
    return {
      ...rec,
      status: 'created',
      uploadedFileMeta: null,
      errorMsg: 'Upload interrupted during page reload. Please choose the audio file again.',
    };
  }
  return rec;
}

function loadLocalSessions(scopeKey: string): RecordingSessionRecord[] {
  try {
    const raw = sessionStorage.getItem(`${SESSION_STORAGE_PREFIX}${scopeKey}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as RecordingSessionRecord[];
    if (!Array.isArray(parsed)) return [];
    return parsed.map(normalizeRestoredSession);
  } catch {
    return [];
  }
}

function persistLocalSessions(
  scopeKey: string,
  sessions: RecordingSessionRecord[],
  activeSessionId: string
): void {
  try {
    sessionStorage.setItem(`${SESSION_STORAGE_PREFIX}${scopeKey}`, JSON.stringify(sessions.slice(0, 15)));
    sessionStorage.setItem(`${ACTIVE_SESSION_PREFIX}${scopeKey}`, activeSessionId);
  } catch {
    // Ignore storage quota errors
  }
}

function clearLocalSessionCache(scopeKey: string): void {
  try {
    sessionStorage.removeItem(`${SESSION_STORAGE_PREFIX}${scopeKey}`);
    sessionStorage.removeItem(`${ACTIVE_SESSION_PREFIX}${scopeKey}`);
  } catch {
    // Ignore storage errors
  }
}

interface RecordingAnalyzerProviderProps {
  children: ReactNode;
  userId: string | null;
  isDemoMode: boolean;
  useOfflineDemo: boolean;
  students: StudentProfile[];
  selectedStudentId: string;
  onSelectStudent: (studentId: string) => void;
  counselorName: string;
  knowledgeBase: KnowledgeBaseItem[];
  onSaveCallAnalysis: (params: {
    studentId: string;
    transcript: string;
    durationSec: number;
    source: 'Live Co-Pilot' | 'Uploaded Recording';
    analysis: CallAnalysisResult;
    checklistCoveredCount: number;
  }) => void;
}

export function RecordingAnalyzerProvider({
  children,
  userId,
  isDemoMode,
  useOfflineDemo,
  students,
  selectedStudentId,
  onSelectStudent,
  counselorName,
  knowledgeBase,
  onSaveCallAnalysis,
}: RecordingAnalyzerProviderProps) {
  const scopeKey = userId ?? (isDemoMode ? 'demo' : 'local-demo');
  const shouldSyncRemote = Boolean(userId && !isDemoMode && !useOfflineDemo);

  const [sessions, setSessions] = useState<RecordingSessionRecord[]>(() => {
    const restored = loadLocalSessions(scopeKey);
    if (restored.length > 0) return restored;
    return [createBlankSession(selectedStudentId || students[0]?.id || '')];
  });
  const [activeSessionId, setActiveSessionId] = useState<string>(() => {
    try {
      const savedActive = sessionStorage.getItem(`${ACTIVE_SESSION_PREFIX}${scopeKey}`);
      const restored = loadLocalSessions(scopeKey);
      if (savedActive && restored.some((s) => s.sessionId === savedActive)) {
        return savedActive;
      }
      if (restored.length > 0) return restored[0].sessionId;
    } catch {
      // Ignore storage errors
    }
    return '';
  });
  const [localAudioVersion, setLocalAudioVersion] = useState(0);

  const sessionsRef = useRef<RecordingSessionRecord[]>(sessions);
  sessionsRef.current = sessions;
  const activeScopeRef = useRef<string>(scopeKey);
  const audioMemoryRef = useRef<Map<string, AudioPayload>>(new Map());
  const transcribeAbortMapRef = useRef<Map<string, { controller: AbortController; action: 'pause' | 'cancel' | null }>>(
    new Map()
  );
  const analyzeAbortMapRef = useRef<Map<string, { controller: AbortController; action: 'pause' | 'cancel' | null }>>(
    new Map()
  );

  // Ensure activeSessionId always points to an existing session
  useEffect(() => {
    if (sessions.length === 0) {
      const fresh = createBlankSession(selectedStudentId || students[0]?.id || '');
      setSessions([fresh]);
      setActiveSessionId(fresh.sessionId);
      return;
    }
    if (!activeSessionId || !sessions.some((s) => s.sessionId === activeSessionId)) {
      setActiveSessionId(sessions[0].sessionId);
    }
  }, [sessions, activeSessionId, selectedStudentId, students]);

  // Persist sessions synchronously to sessionStorage per scopeKey
  useEffect(() => {
    if (sessions.length > 0 && activeSessionId) {
      persistLocalSessions(scopeKey, sessions, activeSessionId);
    }
  }, [scopeKey, sessions, activeSessionId]);

  // Handle user/session switching & remote hydration from Firestore
  useEffect(() => {
    const prevScope = activeScopeRef.current;
    activeScopeRef.current = scopeKey;

    if (prevScope !== scopeKey) {
      for (const entry of transcribeAbortMapRef.current.values()) {
        entry.controller.abort();
      }
      for (const entry of analyzeAbortMapRef.current.values()) {
        entry.controller.abort();
      }
      transcribeAbortMapRef.current.clear();
      analyzeAbortMapRef.current.clear();
      audioMemoryRef.current.clear();
      clearLocalSessionCache(prevScope);
      if (prevScope !== 'local-demo') {
        void clearRecordingAudioForUser(prevScope);
      }

      const restored = loadLocalSessions(scopeKey);
      if (restored.length > 0) {
        setSessions(restored);
        setActiveSessionId(restored[0].sessionId);
      } else {
        const fresh = createBlankSession(selectedStudentId || students[0]?.id || '');
        setSessions([fresh]);
        setActiveSessionId(fresh.sessionId);
      }
    }

    if (!shouldSyncRemote) return;
    let cancelled = false;
    void fetchRecordingSessions()
      .then((remoteList) => {
        if (cancelled || activeScopeRef.current !== scopeKey || remoteList.length === 0) return;
        setSessions((prev) => {
          const map = new Map<string, RecordingSessionRecord>();
          for (const r of remoteList) {
            map.set(r.sessionId, normalizeRestoredSession(r));
          }
          for (const l of prev) {
            const existing = map.get(l.sessionId);
            if (!existing || String(l.updatedAt).localeCompare(String(existing.updatedAt)) >= 0) {
              // Keep non-empty local active/completed work if newer than remote
              if (l.status !== 'created' || !existing) {
                map.set(l.sessionId, l);
              }
            }
          }
          const merged = Array.from(map.values())
            .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
            .slice(0, 15);
          return merged.length > 0 ? merged : prev;
        });
      })
      .catch(() => {
        // Remote session hydration failure should never break offline/local work
      });

    return () => {
      cancelled = true;
    };
  }, [scopeKey, shouldSyncRemote]); // eslint-disable-line react-hooks/exhaustive-deps

  const checkpointRemote = useCallback(
    (rec: RecordingSessionRecord) => {
      if (!shouldSyncRemote) return;
      if (rec.status === 'created' && !rec.transcript.trim() && !rec.uploadedFileMeta) return;
      void saveRecordingSessionCheckpoint(rec).catch(() => {
        // Non-blocking checkpoint sync; local session stays intact
      });
    },
    [shouldSyncRemote]
  );

  const patchSession = useCallback(
    (
      sessionId: string,
      updater: (prev: RecordingSessionRecord) => RecordingSessionRecord,
      options?: { syncCheckpoint?: boolean }
    ) => {
      let updatedSnapshot: RecordingSessionRecord | null = null;
      setSessions((prev) =>
        prev.map((s) => {
          if (s.sessionId !== sessionId) return s;
          const next = { ...updater(s), updatedAt: new Date().toISOString() };
          updatedSnapshot = next;
          return next;
        })
      );
      if (options?.syncCheckpoint && updatedSnapshot) {
        checkpointRemote(updatedSnapshot);
      }
    },
    [checkpointRemote]
  );

  const activeSession = useMemo(
    () => sessions.find((s) => s.sessionId === activeSessionId) ?? sessions[0] ?? createBlankSession(''),
    [sessions, activeSessionId]
  );

  // Warm local audio memory from IndexedDB after reload if needed
  useEffect(() => {
    const sid = activeSession.sessionId;
    if (!sid || !activeSession.uploadedFileMeta || audioMemoryRef.current.has(sid)) return;
    let cancelled = false;
    void loadRecordingAudio(scopeKey, sid).then((cached) => {
      if (cancelled || !cached || activeScopeRef.current !== scopeKey) return;
      audioMemoryRef.current.set(sid, {
        mimeType: cached.mimeType,
        base64Audio: cached.base64Audio,
        fileName: cached.fileName,
        sizeBytes: cached.sizeBytes,
      });
      setLocalAudioVersion((v) => v + 1);
    });
    return () => {
      cancelled = true;
    };
  }, [scopeKey, activeSession.sessionId, activeSession.uploadedFileMeta]);

  const hasLocalAudioForActive = useMemo(() => {
    void localAudioVersion;
    return audioMemoryRef.current.has(activeSession.sessionId) || Boolean(activeSession.uploadedFileMeta?.hasLocalAudio);
  }, [activeSession.sessionId, activeSession.uploadedFileMeta, localAudioVersion]);

  const createNewSession = useCallback(
    (studentId?: string) => {
      const targetStudentId = studentId ?? selectedStudentId ?? students[0]?.id ?? '';
      const fresh = createBlankSession(targetStudentId);
      setSessions((prev) => [fresh, ...prev].slice(0, 15));
      setActiveSessionId(fresh.sessionId);
    },
    [selectedStudentId, students]
  );

  const selectSession = useCallback(
    (sessionId: string) => {
      setActiveSessionId(sessionId);
      const target = sessionsRef.current.find((s) => s.sessionId === sessionId);
      if (target?.studentId && students.some((st) => st.id === target.studentId)) {
        onSelectStudent(target.studentId);
      }
    },
    [onSelectStudent, students]
  );

  const deleteSession = useCallback(
    (sessionId: string) => {
      const tEntry = transcribeAbortMapRef.current.get(sessionId);
      if (tEntry) {
        tEntry.action = 'cancel';
        tEntry.controller.abort();
        transcribeAbortMapRef.current.delete(sessionId);
      }
      const aEntry = analyzeAbortMapRef.current.get(sessionId);
      if (aEntry) {
        aEntry.action = 'cancel';
        aEntry.controller.abort();
        analyzeAbortMapRef.current.delete(sessionId);
      }
      audioMemoryRef.current.delete(sessionId);
      void deleteRecordingAudio(scopeKey, sessionId);
      if (shouldSyncRemote) {
        void deleteRecordingSessionCheckpoint(sessionId).catch(() => {});
      }

      setSessions((prev) => {
        const remaining = prev.filter((s) => s.sessionId !== sessionId);
        if (remaining.length === 0) {
          const fresh = createBlankSession(selectedStudentId || students[0]?.id || '');
          setActiveSessionId(fresh.sessionId);
          return [fresh];
        }
        if (activeSessionId === sessionId) {
          setActiveSessionId(remaining[0].sessionId);
        }
        return remaining;
      });
    },
    [activeSessionId, scopeKey, selectedStudentId, shouldSyncRemote, students]
  );

  const runTranscriptionForSession = useCallback(
    async (sessionId: string, payload: AudioPayload, student: StudentProfile | undefined) => {
      const existingJob = transcribeAbortMapRef.current.get(sessionId);
      if (existingJob) {
        // Prevent duplicate concurrent transcription jobs on the same session
        return;
      }
      const currentSnap = sessionsRef.current.find((s) => s.sessionId === sessionId);
      if (!currentSnap) return;

      const controller = new AbortController();
      const jobEntry: { controller: AbortController; action: 'pause' | 'cancel' | null } = {
        controller,
        action: null,
      };
      transcribeAbortMapRef.current.set(sessionId, jobEntry);

      patchSession(sessionId, (s) => ({
        ...s,
        status: 'transcribing',
        errorMsg: null,
        statusMessage: null,
        isTranscriptionPaused: false,
      }));

      try {
        const { transcript: resultText, callerContext: detectedContext } = await transcribeAudioFile(
          {
            mimeType: payload.mimeType,
            base64Audio: payload.base64Audio,
            studentContext: student,
            counselorName,
            knowledgeBase,
            speakerHint: currentSnap.speakerHint.trim() || undefined,
          },
          controller.signal
        );

        patchSession(
          sessionId,
          (s) => ({
            ...s,
            status: 'transcribed',
            transcript: resultText,
            callerContext: detectedContext ?? null,
            errorMsg: null,
            isTranscriptionPaused: false,
          }),
          { syncCheckpoint: true }
        );
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          if (jobEntry.action === 'pause') {
            patchSession(
              sessionId,
              (s) => ({
                ...s,
                status: 'uploaded',
                isTranscriptionPaused: true,
                statusMessage: 'Transcription paused. Resume processing to continue.',
              }),
              { syncCheckpoint: true }
            );
          } else {
            audioMemoryRef.current.delete(sessionId);
            void deleteRecordingAudio(scopeKey, sessionId);
            patchSession(
              sessionId,
              (s) => ({
                ...s,
                status: s.transcript.trim() ? 'transcribed' : 'created',
                isTranscriptionPaused: false,
                statusMessage: 'Recording transcription cancelled.',
              }),
              { syncCheckpoint: true }
            );
          }
          return;
        }
        const message = err instanceof Error ? err.message : 'Failed to transcribe uploaded recording.';
        patchSession(
          sessionId,
          (s) => ({
            ...s,
            status: 'failed',
            errorMsg: message,
            isTranscriptionPaused: false,
          }),
          { syncCheckpoint: true }
        );
      } finally {
        if (transcribeAbortMapRef.current.get(sessionId)?.controller === controller) {
          transcribeAbortMapRef.current.delete(sessionId);
        }
      }
    },
    [counselorName, knowledgeBase, patchSession, scopeKey]
  );

  const uploadAndTranscribeFile = useCallback(
    async (file: File, student: StudentProfile | undefined) => {
      const targetSessionId = activeSession.sessionId;
      if (transcribeAbortMapRef.current.has(targetSessionId)) {
        return;
      }

      if (file.size > 18 * 1024 * 1024) {
        patchSession(targetSessionId, (s) => ({
          ...s,
          errorMsg: 'Audio file exceeds 18 MB limit. Please upload a shorter recording clip.',
        }));
        return;
      }

      const uploadedAt = new Date().toISOString();
      const mimeType = inferAudioMimeType(file);

      patchSession(targetSessionId, (s) => ({
        ...s,
        studentId: student?.id ?? s.studentId,
        studentName: student?.name ?? s.studentName,
        status: 'uploading',
        uploadedFileMeta: {
          name: file.name,
          mimeType,
          sizeBytes: file.size,
          uploadedAt,
          hasLocalAudio: true,
        },
        analysis: null,
        callerContext: null,
        saved: false,
        errorMsg: null,
        statusMessage: null,
      }));

      try {
        const base64Audio = await fileToBase64(file);
        const payload: AudioPayload = {
          mimeType,
          base64Audio,
          fileName: file.name,
          sizeBytes: file.size,
        };
        audioMemoryRef.current.set(targetSessionId, payload);
        setLocalAudioVersion((v) => v + 1);
        await saveRecordingAudio({
          userId: scopeKey,
          sessionId: targetSessionId,
          ...payload,
        });
        patchSession(
          targetSessionId,
          (s) => ({
            ...s,
            status: 'uploaded',
            uploadedFileMeta: {
              name: file.name,
              mimeType,
              sizeBytes: file.size,
              uploadedAt,
              hasLocalAudio: true,
            },
          }),
          { syncCheckpoint: true }
        );
        await runTranscriptionForSession(targetSessionId, payload, student);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to read uploaded recording.';
        patchSession(
          targetSessionId,
          (s) => ({
            ...s,
            status: 'failed',
            errorMsg: message,
          }),
          { syncCheckpoint: true }
        );
      }
    },
    [activeSession.sessionId, patchSession, runTranscriptionForSession, scopeKey]
  );

  const resumeTranscription = useCallback(
    async (student: StudentProfile | undefined) => {
      const sid = activeSession.sessionId;
      let payload = audioMemoryRef.current.get(sid);
      if (!payload) {
        const cached = await loadRecordingAudio(scopeKey, sid);
        if (cached) {
          payload = {
            mimeType: cached.mimeType,
            base64Audio: cached.base64Audio,
            fileName: cached.fileName,
            sizeBytes: cached.sizeBytes,
          };
          audioMemoryRef.current.set(sid, payload);
        }
      }
      if (!payload) {
        patchSession(sid, (s) => ({
          ...s,
          errorMsg: 'Audio file is no longer cached in this browser. Please select the recording again.',
        }));
        return;
      }
      await runTranscriptionForSession(sid, payload, student);
    },
    [activeSession.sessionId, patchSession, runTranscriptionForSession, scopeKey]
  );

  const pauseTranscription = useCallback(() => {
    const entry = transcribeAbortMapRef.current.get(activeSession.sessionId);
    if (!entry) return;
    entry.action = 'pause';
    entry.controller.abort();
  }, [activeSession.sessionId]);

  const cancelTranscription = useCallback(() => {
    const sid = activeSession.sessionId;
    const entry = transcribeAbortMapRef.current.get(sid);
    if (entry) {
      entry.action = 'cancel';
      entry.controller.abort();
    } else {
      audioMemoryRef.current.delete(sid);
      void deleteRecordingAudio(scopeKey, sid);
      patchSession(
        sid,
        (s) => ({
          ...s,
          status: s.transcript.trim() ? 'transcribed' : 'created',
          isTranscriptionPaused: false,
          statusMessage: 'Recording transcription cancelled.',
        }),
        { syncCheckpoint: true }
      );
    }
  }, [activeSession.sessionId, patchSession, scopeKey]);

  const setSpeakerHint = useCallback(
    (hint: string) => {
      patchSession(activeSession.sessionId, (s) => ({ ...s, speakerHint: hint }));
    },
    [activeSession.sessionId, patchSession]
  );

  const setTranscriptText = useCallback(
    (text: string) => {
      patchSession(activeSession.sessionId, (s) => ({
        ...s,
        transcript: text,
        status:
          text.trim().length >= 20 && (s.status === 'created' || s.status === 'uploaded')
            ? 'transcribed'
            : s.status,
      }));
    },
    [activeSession.sessionId, patchSession]
  );

  const swapCounselorAndStudent = useCallback(() => {
    patchSession(activeSession.sessionId, (s) => ({
      ...s,
      transcript: s.transcript
        .split('\n')
        .map((line) => {
          if (/^Counselor:/i.test(line)) return line.replace(/^Counselor:/i, 'Student:');
          if (/^Student:/i.test(line)) return line.replace(/^Student:/i, 'Counselor:');
          return line;
        })
        .join('\n'),
      callerContext: s.callerContext
        ? {
            ...s.callerContext,
            speakers: s.callerContext.speakers.map((sp) => {
              if (sp.speakerLabel === 'Counselor') return { ...sp, speakerLabel: 'Student' };
              if (sp.speakerLabel === 'Student') return { ...sp, speakerLabel: 'Counselor' };
              return sp;
            }),
          }
        : null,
    }));
  }, [activeSession.sessionId, patchSession]);

  const loadSampleTranscript = useCallback(
    (sample: string) => {
      const sid = activeSession.sessionId;
      audioMemoryRef.current.delete(sid);
      void deleteRecordingAudio(scopeKey, sid);
      patchSession(sid, (s) => ({
        ...s,
        status: 'transcribed',
        uploadedFileMeta: {
          name: 'ananya_bengaluru_mtech_demo.wav (Sample)',
          mimeType: 'audio/wav',
          sizeBytes: 0,
          uploadedAt: new Date().toISOString(),
          hasLocalAudio: false,
        },
        callerContext: null,
        transcript: sample,
        analysis: null,
        saved: false,
        errorMsg: null,
        statusMessage: null,
      }));
    },
    [activeSession.sessionId, patchSession, scopeKey]
  );

  const runAnalysisForSession = useCallback(
    async (
      sessionId: string,
      targetStudent: StudentProfile | undefined,
      previousStudent?: StudentProfile
    ) => {
      if (analyzeAbortMapRef.current.has(sessionId)) {
        return;
      }
      const snap = sessionsRef.current.find((s) => s.sessionId === sessionId);
      if (!snap || snap.transcript.trim().length < 20) {
        patchSession(sessionId, (s) => ({
          ...s,
          errorMsg: 'Please upload an audio recording or enter a call transcript before running analysis.',
        }));
        return;
      }

      const controller = new AbortController();
      const jobEntry: { controller: AbortController; action: 'pause' | 'cancel' | null } = {
        controller,
        action: null,
      };
      analyzeAbortMapRef.current.set(sessionId, jobEntry);

      patchSession(sessionId, (s) => ({
        ...s,
        studentId: targetStudent?.id ?? s.studentId,
        studentName: targetStudent?.name ?? s.studentName,
        status: 'analyzing',
        errorMsg: null,
        statusMessage: null,
        isAnalysisPaused: false,
        saved: false,
      }));

      try {
        const res = await analyzeCallTranscript(
          {
            transcript: snap.transcript,
            studentContext: targetStudent ?? {},
            previousStudentContext: previousStudent ?? null,
            counselorName,
            knowledgeBase,
            callerContext: snap.callerContext,
          },
          controller.signal
        );
        patchSession(
          sessionId,
          (s) => ({
            ...s,
            status: 'completed',
            analysis: res,
            errorMsg: null,
            isAnalysisPaused: false,
          }),
          { syncCheckpoint: true }
        );
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          if (jobEntry.action === 'pause') {
            patchSession(
              sessionId,
              (s) => ({
                ...s,
                status: 'transcribed',
                isAnalysisPaused: true,
                statusMessage: 'Analysis paused. Resume analysis to continue.',
              }),
              { syncCheckpoint: true }
            );
          } else {
            patchSession(
              sessionId,
              (s) => ({
                ...s,
                status: s.analysis ? 'completed' : 'transcribed',
                isAnalysisPaused: false,
                statusMessage: 'Call analysis cancelled.',
              }),
              { syncCheckpoint: true }
            );
          }
          return;
        }
        const message = err instanceof Error ? err.message : 'Call analysis failed.';
        patchSession(
          sessionId,
          (s) => ({
            ...s,
            status: 'failed',
            errorMsg: message,
            isAnalysisPaused: false,
          }),
          { syncCheckpoint: true }
        );
      } finally {
        if (analyzeAbortMapRef.current.get(sessionId)?.controller === controller) {
          analyzeAbortMapRef.current.delete(sessionId);
        }
      }
    },
    [counselorName, knowledgeBase, patchSession]
  );

  const startAnalysis = useCallback(
    async (student: StudentProfile | undefined) => {
      await runAnalysisForSession(activeSession.sessionId, student);
    },
    [activeSession.sessionId, runAnalysisForSession]
  );

  const pauseAnalysis = useCallback(() => {
    const entry = analyzeAbortMapRef.current.get(activeSession.sessionId);
    if (!entry) return;
    entry.action = 'pause';
    entry.controller.abort();
  }, [activeSession.sessionId]);

  const cancelAnalysis = useCallback(() => {
    const sid = activeSession.sessionId;
    const entry = analyzeAbortMapRef.current.get(sid);
    if (entry) {
      entry.action = 'cancel';
      entry.controller.abort();
    } else {
      patchSession(sid, (s) => ({
        ...s,
        status: s.analysis ? 'completed' : 'transcribed',
        isAnalysisPaused: false,
        statusMessage: 'Call analysis cancelled.',
      }));
    }
  }, [activeSession.sessionId, patchSession]);

  const changeLinkedStudent = useCallback(
    (nextStudentId: string) => {
      const sid = activeSession.sessionId;
      const prevStudent = students.find((st) => st.id === (activeSession.studentId || selectedStudentId));
      const nextStudent = students.find((st) => st.id === nextStudentId);
      onSelectStudent(nextStudentId);

      const activeAnalyze = analyzeAbortMapRef.current.get(sid);
      if (activeAnalyze) {
        activeAnalyze.action = 'cancel';
        activeAnalyze.controller.abort();
      }

      const hadAnalysis = Boolean(activeSession.analysis);
      const hasEnoughTranscript = activeSession.transcript.trim().length >= 20;

      patchSession(sid, (s) => ({
        ...s,
        studentId: nextStudentId,
        studentName: nextStudent?.name ?? s.studentName,
        analysis: null,
        saved: false,
        errorMsg: null,
        statusMessage: null,
        status: hasEnoughTranscript ? 'transcribed' : s.uploadedFileMeta ? 'uploaded' : 'created',
      }));

      if (hadAnalysis && hasEnoughTranscript && nextStudent && prevStudent?.id !== nextStudent.id) {
        void runAnalysisForSession(sid, nextStudent, prevStudent);
      }
    },
    [
      activeSession.analysis,
      activeSession.sessionId,
      activeSession.studentId,
      activeSession.transcript,
      onSelectStudent,
      patchSession,
      runAnalysisForSession,
      selectedStudentId,
      students,
    ]
  );

  const saveCompletedAnalysis = useCallback(
    (edited: CallAnalysisResult, student: StudentProfile | undefined) => {
      if (!student) return;
      onSaveCallAnalysis({
        studentId: student.id,
        transcript: activeSession.transcript,
        durationSec: 360,
        source: 'Uploaded Recording',
        analysis: edited,
        checklistCoveredCount: 4,
      });
      patchSession(
        activeSession.sessionId,
        (s) => ({
          ...s,
          studentId: student.id,
          studentName: student.name,
          analysis: edited,
          saved: true,
          status: 'completed',
        }),
        { syncCheckpoint: true }
      );
    },
    [activeSession.sessionId, activeSession.transcript, onSaveCallAnalysis, patchSession]
  );

  const dismissMessages = useCallback(() => {
    patchSession(activeSession.sessionId, (s) => ({
      ...s,
      errorMsg: null,
      statusMessage: null,
    }));
  }, [activeSession.sessionId, patchSession]);

  const discardAnalysis = useCallback(() => {
    patchSession(
      activeSession.sessionId,
      (s) => ({
        ...s,
        analysis: null,
        saved: false,
        status: s.transcript.trim().length >= 20 ? 'transcribed' : s.uploadedFileMeta ? 'uploaded' : 'created',
      }),
      { syncCheckpoint: true }
    );
  }, [activeSession.sessionId, patchSession]);

  const value = useMemo<RecordingAnalyzerContextValue>(
    () => ({
      sessions,
      activeSession,
      activeSessionId: activeSession.sessionId,
      hasLocalAudioForActive,
      createNewSession,
      selectSession,
      deleteSession,
      uploadAndTranscribeFile,
      resumeTranscription,
      pauseTranscription,
      cancelTranscription,
      setSpeakerHint,
      setTranscriptText,
      swapCounselorAndStudent,
      loadSampleTranscript,
      startAnalysis,
      pauseAnalysis,
      cancelAnalysis,
      changeLinkedStudent,
      saveCompletedAnalysis,
      discardAnalysis,
      dismissMessages,
    }),
    [
      sessions,
      activeSession,
      hasLocalAudioForActive,
      createNewSession,
      selectSession,
      deleteSession,
      uploadAndTranscribeFile,
      resumeTranscription,
      pauseTranscription,
      cancelTranscription,
      setSpeakerHint,
      setTranscriptText,
      swapCounselorAndStudent,
      loadSampleTranscript,
      startAnalysis,
      pauseAnalysis,
      cancelAnalysis,
      changeLinkedStudent,
      saveCompletedAnalysis,
      discardAnalysis,
      dismissMessages,
    ]
  );

  return (
    <RecordingAnalyzerContext.Provider value={value}>{children}</RecordingAnalyzerContext.Provider>
  );
}

export function useRecordingAnalyzer(): RecordingAnalyzerContextValue {
  const ctx = useContext(RecordingAnalyzerContext);
  if (!ctx) {
    throw new Error('useRecordingAnalyzer must be used inside RecordingAnalyzerProvider');
  }
  return ctx;
}
