import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  GripHorizontal,
  Loader2,
  RotateCcw,
  StickyNote,
  Trash2,
  X,
} from 'lucide-react';
import type { StudentNote, StudentProfile } from '../types';
import { saveStudentNoteToDb, subscribeToStudentNoteInDb } from '../services/firestoreDb';

const DEMO_NOTES_STORAGE_KEY = 'counseliq_demo_student_notes_v1';
const SESSION_DRAFT_PREFIX = 'counseliq_note_draft_';
const NOTEPAD_OPEN_STORAGE_KEY = 'counseliq_notepad_open_v1';
const NOTEPAD_POS_STORAGE_KEY = 'counseliq_notepad_pos_v1';
const VIEWPORT_MARGIN = 12;
const AUTO_SAVE_DEBOUNCE_MS = 850;

type SaveStatus = 'idle' | 'loading' | 'saving' | 'saved' | 'error';

interface NotepadPosition {
  x: number;
  y: number;
}

interface FloatingNotepadProps {
  activeStudent?: StudentProfile | null;
  userId?: string | null;
  externalOpenSignal?: number;
  isMobileDrawerOpen?: boolean;
}

function getSessionDraftKey(userId: string, studentId: string): string {
  return `${SESSION_DRAFT_PREFIX}${userId}_${studentId}`;
}

function loadSessionDraft(userId: string, studentId: string): string | null {
  try {
    return sessionStorage.getItem(getSessionDraftKey(userId, studentId));
  } catch {
    return null;
  }
}

function saveSessionDraft(userId: string, studentId: string, content: string): void {
  try {
    sessionStorage.setItem(getSessionDraftKey(userId, studentId), content);
  } catch {
    // Ignore storage quota errors
  }
}

function clearSessionDraft(userId: string, studentId: string): void {
  try {
    sessionStorage.removeItem(getSessionDraftKey(userId, studentId));
  } catch {
    // Ignore storage errors
  }
}

export function loadDemoNotesMap(): Record<string, StudentNote> {
  try {
    const raw = localStorage.getItem(DEMO_NOTES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, StudentNote>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveDemoNoteRecord(
  studentId: string,
  content: string,
  updatedAt?: string
) {
  try {
    const map = loadDemoNotesMap();
    const existing = map[studentId];
    const nowIso = updatedAt ?? new Date().toISOString();
    map[studentId] = {
      noteId: 'primary',
      studentId,
      content,
      createdAt: existing?.createdAt ?? nowIso,
      updatedAt: nowIso,
      createdBy: existing?.createdBy ?? 'local-demo',
      updatedBy: 'local-demo',
    };
    localStorage.setItem(DEMO_NOTES_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

function formatSavedTime(isoString: string | null): string {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function clampToViewport(pos: NotepadPosition, width: number, height: number): NotepadPosition {
  const maxX = Math.max(VIEWPORT_MARGIN, window.innerWidth - width - VIEWPORT_MARGIN);
  const maxY = Math.max(VIEWPORT_MARGIN, window.innerHeight - height - VIEWPORT_MARGIN);
  return {
    x: Math.min(Math.max(VIEWPORT_MARGIN, pos.x), maxX),
    y: Math.min(Math.max(VIEWPORT_MARGIN, pos.y), maxY),
  };
}

export default function FloatingNotepad({
  activeStudent,
  userId,
  externalOpenSignal,
  isMobileDrawerOpen = false,
}: FloatingNotepadProps) {
  const studentId = activeStudent?.id ?? '';

  const [isOpen, setIsOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem(NOTEPAD_OPEN_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (externalOpenSignal && externalOpenSignal > 0) {
      setIsOpen(true);
    }
  }, [externalOpenSignal]);

  const [notes, setNotes] = useState<string>(() => {
    if (!studentId || userId) return '';
    return loadDemoNotesMap()[studentId]?.content ?? '';
  });
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(() => {
    if (!studentId || userId) return null;
    return loadDemoNotesMap()[studentId]?.updatedAt ?? null;
  });
  const [saveError, setSaveError] = useState<string | null>(null);

  const [position, setPosition] = useState<NotepadPosition | null>(() => {
    try {
      const raw = localStorage.getItem(NOTEPAD_POS_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<NotepadPosition>;
      if (typeof parsed.x === 'number' && typeof parsed.y === 'number') {
        return { x: parsed.x, y: parsed.y };
      }
      return null;
    } catch {
      return null;
    }
  });

  const [copied, setCopied] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [panelSize, setPanelSize] = useState<{ width: number; height: number }>({
    width: 360,
    height: 360,
  });
  const [viewport, setViewport] = useState<{ width: number; height: number }>(() =>
    typeof window !== 'undefined'
      ? { width: window.innerWidth, height: window.innerHeight }
      : { width: 1280, height: 800 }
  );
  const [isMobileSheet, setIsMobileSheet] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false
  );

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 639px)');
    const sync = () => setIsMobileSheet(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const activeUserIdRef = useRef<string | null | undefined>(userId);
  const activeStudentIdRef = useRef<string>(studentId);
  const draftsRef = useRef<Record<string, string>>({});
  const dirtyStudentsRef = useRef<Set<string>>(new Set());
  const timersRef = useRef<Record<string, number>>({});
  const seqByStudentRef = useRef<Record<string, number>>({});
  const statusByStudentRef = useRef<Record<string, SaveStatus>>({});
  const lastSavedByStudentRef = useRef<Record<string, string | null>>({});
  const errorByStudentRef = useRef<Record<string, string | null>>({});

  const dragStateRef = useRef<{
    startClientX: number;
    startClientY: number;
    startX: number;
    startY: number;
    width: number;
    height: number;
    moved: boolean;
  } | null>(null);

  const syncUiIfActive = useCallback((targetStudentId: string) => {
    if (activeStudentIdRef.current !== targetStudentId) return;
    setSaveStatus(statusByStudentRef.current[targetStudentId] ?? 'idle');
    setLastSavedAt(lastSavedByStudentRef.current[targetStudentId] ?? null);
    setSaveError(errorByStudentRef.current[targetStudentId] ?? null);
  }, []);

  const flushSaveForStudent = useCallback(
    async (targetStudentId: string) => {
      if (!targetStudentId) return;
      const timerId = timersRef.current[targetStudentId];
      if (timerId !== undefined) {
        window.clearTimeout(timerId);
        delete timersRef.current[targetStudentId];
      }

      const contentToSave = draftsRef.current[targetStudentId] ?? '';
      const seqAtStart = seqByStudentRef.current[targetStudentId] ?? 0;

      if (!userId) {
        saveDemoNoteRecord(targetStudentId, contentToSave);
        dirtyStudentsRef.current.delete(targetStudentId);
        const nowIso = new Date().toISOString();
        statusByStudentRef.current[targetStudentId] = 'saved';
        lastSavedByStudentRef.current[targetStudentId] = nowIso;
        errorByStudentRef.current[targetStudentId] = null;
        syncUiIfActive(targetStudentId);
        return;
      }

      // Keep temporary unsaved draft scoped to userId+studentId in sessionStorage only during flight
      saveSessionDraft(userId, targetStudentId, contentToSave);

      statusByStudentRef.current[targetStudentId] = 'saving';
      errorByStudentRef.current[targetStudentId] = null;
      syncUiIfActive(targetStudentId);

      try {
        await saveStudentNoteToDb(userId, targetStudentId, contentToSave, 'primary');
        if (activeUserIdRef.current !== userId) return;
        if ((seqByStudentRef.current[targetStudentId] ?? 0) === seqAtStart) {
          dirtyStudentsRef.current.delete(targetStudentId);
          clearSessionDraft(userId, targetStudentId);
          const nowIso = new Date().toISOString();
          statusByStudentRef.current[targetStudentId] = 'saved';
          lastSavedByStudentRef.current[targetStudentId] = nowIso;
          errorByStudentRef.current[targetStudentId] = null;
          syncUiIfActive(targetStudentId);
        }
      } catch (err) {
        if (activeUserIdRef.current !== userId) return;
        if ((seqByStudentRef.current[targetStudentId] ?? 0) === seqAtStart) {
          statusByStudentRef.current[targetStudentId] = 'error';
          errorByStudentRef.current[targetStudentId] =
            err instanceof Error ? err.message : 'Unable to save note. Draft kept in session.';
          syncUiIfActive(targetStudentId);
        }
      }
    },
    [syncUiIfActive, userId]
  );

  // Clear all in-memory note buffers when authenticated user changes or signs out
  useEffect(() => {
    if (activeUserIdRef.current !== userId) {
      for (const pendingId of Object.keys(timersRef.current)) {
        window.clearTimeout(timersRef.current[pendingId]);
        delete timersRef.current[pendingId];
      }
      draftsRef.current = {};
      dirtyStudentsRef.current.clear();
      seqByStudentRef.current = {};
      statusByStudentRef.current = {};
      lastSavedByStudentRef.current = {};
      errorByStudentRef.current = {};
      activeUserIdRef.current = userId;
      setNotes('');
      setSaveStatus('idle');
      setLastSavedAt(null);
      setSaveError(null);
    }
  }, [userId]);

  // Switch active student safely: flush pending edits for previous student, never show stale notes
  useEffect(() => {
    const prevStudentId = activeStudentIdRef.current;
    if (prevStudentId && prevStudentId !== studentId) {
      if (timersRef.current[prevStudentId] !== undefined || dirtyStudentsRef.current.has(prevStudentId)) {
        void flushSaveForStudent(prevStudentId);
      }
    }

    activeStudentIdRef.current = studentId;

    if (!studentId) {
      setNotes('');
      setSaveStatus('idle');
      setLastSavedAt(null);
      setSaveError(null);
      return;
    }

    const hasPendingLocalDraft = dirtyStudentsRef.current.has(studentId);
    const sessionDraft = userId ? loadSessionDraft(userId, studentId) : null;

    if (hasPendingLocalDraft && draftsRef.current[studentId] !== undefined) {
      setNotes(draftsRef.current[studentId]);
      setSaveStatus(statusByStudentRef.current[studentId] ?? 'saving');
      setLastSavedAt(lastSavedByStudentRef.current[studentId] ?? null);
      setSaveError(errorByStudentRef.current[studentId] ?? null);
    } else if (userId && sessionDraft !== null) {
      draftsRef.current[studentId] = sessionDraft;
      dirtyStudentsRef.current.add(studentId);
      setNotes(sessionDraft);
      setSaveStatus('error');
      setLastSavedAt(null);
      setSaveError('Unsaved session draft restored — click Retry to sync.');
    } else if (!userId) {
      const demoRecord = loadDemoNotesMap()[studentId];
      const content = demoRecord?.content ?? '';
      draftsRef.current[studentId] = content;
      setNotes(content);
      setSaveStatus(demoRecord?.updatedAt ? 'saved' : 'idle');
      setLastSavedAt(demoRecord?.updatedAt ?? null);
      setSaveError(null);
    } else if (userId && draftsRef.current[studentId] !== undefined) {
      setNotes(draftsRef.current[studentId]);
      const savedAt = lastSavedByStudentRef.current[studentId] ?? null;
      setSaveStatus(savedAt ? 'saved' : 'idle');
      setLastSavedAt(savedAt);
      setSaveError(null);
    } else if (!isOpen) {
      // Notepad is closed and student has not been fetched yet: avoid opening a background Firestore listener
      setNotes('');
      setSaveStatus('idle');
      setLastSavedAt(null);
      setSaveError(null);
    } else {
      // Clear previous student's text immediately while fetching the new student's remote note
      setNotes('');
      setSaveStatus('loading');
      setLastSavedAt(null);
      setSaveError(null);
    }
  }, [studentId, userId, isOpen, flushSaveForStudent]);

  // Subscribe to Firestore note ONLY while Notepad panel is actually open
  useEffect(() => {
    if (!isOpen || !userId || !studentId) return;

    const unsub = subscribeToStudentNoteInDb(
      userId,
      studentId,
      (remoteNote) => {
        if (activeUserIdRef.current !== userId || activeStudentIdRef.current !== studentId) return;
        // Never overwrite active unsaved local typing with an older remote snapshot
        if (dirtyStudentsRef.current.has(studentId)) return;

        const nextContent = remoteNote?.content ?? '';
        draftsRef.current[studentId] = nextContent;
        setNotes(nextContent);

        if (remoteNote) {
          statusByStudentRef.current[studentId] = 'saved';
          lastSavedByStudentRef.current[studentId] = remoteNote.updatedAt;
          setSaveStatus('saved');
          setLastSavedAt(remoteNote.updatedAt);
        } else {
          statusByStudentRef.current[studentId] = 'idle';
          lastSavedByStudentRef.current[studentId] = null;
          setSaveStatus('idle');
          setLastSavedAt(null);
        }
        setSaveError(null);
      },
      (err) => {
        if (activeUserIdRef.current !== userId || activeStudentIdRef.current !== studentId) return;
        setSaveStatus('error');
        setSaveError(err.message || 'Failed to load saved note from Firestore.');
      },
      'primary'
    );

    return () => unsub();
  }, [isOpen, studentId, userId]);

  // Flush all pending timers on unmount
  useEffect(() => {
    return () => {
      for (const pendingId of Object.keys(timersRef.current)) {
        window.clearTimeout(timersRef.current[pendingId]);
        delete timersRef.current[pendingId];
      }
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(NOTEPAD_OPEN_STORAGE_KEY, String(isOpen));
    } catch {
      // Ignore storage quota errors
    }
  }, [isOpen]);

  useEffect(() => {
    if (!position) return;
    try {
      localStorage.setItem(NOTEPAD_POS_STORAGE_KEY, JSON.stringify(position));
    } catch {
      // Ignore storage quota errors
    }
  }, [position]);

  // Track viewport and active container size passively for visual clamping ONLY
  // (never mutate saved `position` when toggling open/closed, switching tabs, or changing themes)
  useEffect(() => {
    const syncViewport = () => {
      setViewport({ width: window.innerWidth, height: window.innerHeight });
    };
    window.addEventListener('resize', syncViewport);
    return () => window.removeEventListener('resize', syncViewport);
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setPanelSize((prev) =>
          Math.abs(prev.width - rect.width) > 1 || Math.abs(prev.height - rect.height) > 1
            ? { width: rect.width, height: rect.height }
            : prev
        );
      }
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [isOpen, isMobileDrawerOpen]);

  useEffect(() => {
    if (!isDragging) return;

    const handlePointerMove = (e: globalThis.PointerEvent) => {
      const drag = dragStateRef.current;
      if (!drag) return;
      const dx = e.clientX - drag.startClientX;
      const dy = e.clientY - drag.startClientY;
      if (Math.hypot(dx, dy) > 4) {
        drag.moved = true;
      }
      if (drag.moved) {
        setPosition(clampToViewport({ x: drag.startX + dx, y: drag.startY + dy }, drag.width, drag.height));
      }
    };

    const handlePointerUp = () => {
      setIsDragging(false);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [isDragging]);

  const handleNoteChange = (nextValue: string) => {
    if (!studentId) return;
    setNotes(nextValue);

    draftsRef.current[studentId] = nextValue;
    dirtyStudentsRef.current.add(studentId);
    seqByStudentRef.current[studentId] = (seqByStudentRef.current[studentId] ?? 0) + 1;

    if (userId) {
      saveSessionDraft(userId, studentId, nextValue);
    } else {
      saveDemoNoteRecord(studentId, nextValue);
    }

    statusByStudentRef.current[studentId] = 'saving';
    errorByStudentRef.current[studentId] = null;
    setSaveStatus('saving');
    setSaveError(null);

    if (timersRef.current[studentId] !== undefined) {
      window.clearTimeout(timersRef.current[studentId]);
    }
    timersRef.current[studentId] = window.setTimeout(() => {
      void flushSaveForStudent(studentId);
    }, AUTO_SAVE_DEBOUNCE_MS);
  };

  const handleClearNotes = () => {
    if (!studentId || !notes) return;
    setNotes('');
    draftsRef.current[studentId] = '';
    dirtyStudentsRef.current.add(studentId);
    seqByStudentRef.current[studentId] = (seqByStudentRef.current[studentId] ?? 0) + 1;
    void flushSaveForStudent(studentId);
  };

  const startDrag = (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    dragStateRef.current = {
      startClientX: e.clientX,
      startClientY: e.clientY,
      startX: rect.left,
      startY: rect.top,
      width: rect.width,
      height: rect.height,
      moved: false,
    };
    setIsDragging(true);
  };

  const handleCopy = async () => {
    if (!notes.trim()) return;
    try {
      await navigator.clipboard.writeText(notes);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard errors in restricted contexts
    }
  };

  const handleResetPosition = () => {
    setPosition(null);
    try {
      localStorage.removeItem(NOTEPAD_POS_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  };

  // Visual clamping only: keeps the floating box onscreen at any size while preserving `position` untouched
  const renderedPosition = position
    ? {
        x: Math.min(
          Math.max(VIEWPORT_MARGIN, position.x),
          Math.max(VIEWPORT_MARGIN, viewport.width - panelSize.width - VIEWPORT_MARGIN)
        ),
        y: Math.min(
          Math.max(VIEWPORT_MARGIN, position.y),
          Math.max(VIEWPORT_MARGIN, viewport.height - panelSize.height - VIEWPORT_MARGIN)
        ),
      }
    : null;

  const positionStyle = isMobileSheet
    ? undefined
    : renderedPosition
      ? { left: `${renderedPosition.x}px`, top: `${renderedPosition.y}px` }
      : { right: '20px', bottom: '20px' };

  const savedTimeText = formatSavedTime(lastSavedAt);

  // Hide notepad automatically while mobile drawer is open so it never overlaps logout/navigation controls
  if (isMobileDrawerOpen) {
    return null;
  }

  if (!isOpen) {
    return (
      <div
        ref={containerRef}
        style={renderedPosition && !isMobileSheet ? positionStyle : { right: '16px', bottom: '16px' }}
        className="fixed z-30"
      >
        <button
          type="button"
          onPointerDown={isMobileSheet ? undefined : startDrag}
          onClick={() => {
            if (dragStateRef.current?.moved) {
              dragStateRef.current = null;
              return;
            }
            setIsOpen(true);
          }}
          aria-label="Open student notepad"
          title={isMobileSheet ? 'Open student notepad' : 'Click to open, drag to move'}
          className={`ciq-card-elevated inline-flex items-center gap-2 px-3.5 py-2.5 !rounded-full font-mono text-[12px] font-bold text-[var(--text-primary)] hover:border-[var(--text-primary)] transition-colors select-none touch-none ${
            isMobileSheet ? 'cursor-pointer' : isDragging ? 'cursor-grabbing' : 'cursor-grab'
          }`}
        >
          <span className="relative flex items-center justify-center w-5 h-5 rounded-full bg-[var(--bg-secondary)] text-[var(--text-primary)]">
            <StickyNote className="w-3.5 h-3.5" />
            {notes.trim().length > 0 && (
              <span
                className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-[var(--btn-primary-bg)] ring-2 ring-[var(--bg-elevated)]"
                aria-hidden="true"
              />
            )}
          </span>
          <span>Notepad</span>
          {activeStudent && (
            <span className="text-[11px] font-normal text-[var(--text-secondary)] max-w-[96px] truncate hidden sm:inline">
              · {activeStudent.name.split(' ')[0]}
            </span>
          )}
        </button>
      </div>
    );
  }

  return (
    <aside
      ref={containerRef}
      style={positionStyle}
      aria-label="Student-wise floating notepad"
      className={
        isMobileSheet
          ? 'fixed inset-x-0 bottom-0 z-30 w-full max-h-[82dvh] ciq-card-elevated !rounded-t-[14px] !rounded-b-none overflow-hidden flex flex-col'
          : 'fixed z-30 w-[min(420px,calc(100vw-2rem))] lg:w-[360px] ciq-card-elevated overflow-hidden flex flex-col'
      }
    >
      {/* Top Drag Header */}
      <div
        onPointerDown={isMobileSheet ? undefined : startDrag}
        title={isMobileSheet ? 'Student notepad' : 'Drag to move notepad'}
        className={`px-3.5 py-2.5 bg-[var(--bg-secondary)] border-b border-[var(--border-primary)] flex items-center justify-between gap-2 select-none ${
          isMobileSheet ? '' : `touch-none ${isDragging ? 'cursor-grabbing' : 'cursor-grab'}`
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <GripHorizontal className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
          <StickyNote className="w-4 h-4 text-[var(--text-primary)] shrink-0" />
          <span className="font-mono text-[12px] font-bold tracking-[0.04em] text-[var(--text-primary)]">
            NOTEPAD
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0" onPointerDown={(e) => e.stopPropagation()}>
          {!isMobileSheet && position !== null && (
            <button
              type="button"
              onClick={handleResetPosition}
              title="Reset notepad position"
              aria-label="Reset notepad position"
              className="ciq-btn-ghost !min-h-[28px] !px-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleCopy()}
            disabled={!notes.trim() || saveStatus === 'loading'}
            title="Copy notes"
            aria-label="Copy notes"
            className="ciq-btn-ghost !min-h-[28px] !px-1.5"
          >
            {copied ? (
              <Check className="w-3.5 h-3.5" style={{ color: 'var(--status-success-text)' }} />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={handleClearNotes}
            disabled={!notes || saveStatus === 'loading'}
            title="Clear student notes"
            aria-label="Clear student notes"
            className="ciq-btn-ghost !min-h-[28px] !px-1.5"
            style={notes ? { color: 'var(--status-danger-text)' } : undefined}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setIsOpen(false)}
            title="Close notepad"
            aria-label="Close notepad"
            className="ciq-btn-ghost !min-h-[28px] !px-1.5"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Active Student Context Bar */}
      <div className="px-3.5 py-2 bg-[var(--bg-card)] border-b border-[var(--border-primary)] flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[12px] text-[var(--text-primary)] truncate">
            <span className="font-mono text-[11px] font-bold text-[var(--text-secondary)]">
              Student:{' '}
            </span>
            <span className="font-semibold">
              {activeStudent ? activeStudent.name : 'No student selected'}
            </span>
          </div>
          {activeStudent && (
            <div className="text-[11px] text-[var(--text-muted)] truncate">
              {activeStudent.preferredCourse} · {activeStudent.campus}
            </div>
          )}
        </div>
        {activeStudent && (
          <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-secondary)] shrink-0">
            {activeStudent.id}
          </span>
        )}
      </div>

      {/* Note Editor */}
      {!activeStudent ? (
        <div className="px-3.5 py-8 text-center text-[12px] text-[var(--text-secondary)] bg-[var(--bg-transcript)]">
          Select a student or lead to view and record private counseling notes.
        </div>
      ) : saveStatus === 'loading' ? (
        <div className="px-3.5 py-12 flex items-center justify-center gap-2 text-[12px] font-mono text-[var(--text-secondary)] bg-[var(--bg-transcript)] min-h-[168px]">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Loading {activeStudent.name}&apos;s notes...</span>
        </div>
      ) : (
        <textarea
          value={notes}
          onChange={(e) => handleNoteChange(e.target.value)}
          placeholder={`Write counseling notes for ${activeStudent.name}...`}
          rows={isMobileSheet ? 5 : 7}
          className={`w-full px-3.5 py-2.5 text-[14px] sm:text-[13px] text-[var(--text-primary)] bg-[var(--bg-transcript)] placeholder:text-[var(--text-muted)] leading-relaxed focus:outline-none ${
            isMobileSheet
              ? 'flex-1 min-h-[120px] max-h-[45dvh] resize-none'
              : 'resize-y min-h-[168px] max-h-[300px]'
          }`}
        />
      )}

      {/* Save Status & Timestamp Footer */}
      <div className="px-3.5 py-2 bg-[var(--bg-assistant)] border-t border-[var(--border-primary)] flex items-center justify-between gap-2 font-mono text-[11px]">
        <div className="flex items-center gap-1.5 min-w-0 truncate">
          {saveStatus === 'saving' && (
            <>
              <Loader2 className="w-3 h-3 animate-spin text-[var(--text-secondary)] shrink-0" />
              <span className="text-[var(--text-secondary)]">Saving...</span>
            </>
          )}
          {saveStatus === 'saved' && (
            <span className="text-[var(--text-muted)] truncate">
              Saved automatically{savedTimeText ? ` · Last saved at ${savedTimeText}` : ''}
            </span>
          )}
          {saveStatus === 'idle' && (
            <span className="text-[var(--text-muted)] truncate">
              {userId ? 'Synced per student · Ready' : 'Saved locally per student · Ready'}
            </span>
          )}
          {saveStatus === 'loading' && (
            <span className="text-[var(--text-muted)] truncate">Syncing student note...</span>
          )}
          {saveStatus === 'error' && (
            <span
              className="inline-flex items-center gap-1 truncate"
              style={{ color: 'var(--status-danger-text)' }}
              title={saveError ?? 'Save error'}
            >
              <AlertCircle className="w-3 h-3 shrink-0" />
              <span className="truncate">Save failed (kept locally)</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {saveStatus === 'error' && studentId && (
            <button
              type="button"
              onClick={() => void flushSaveForStudent(studentId)}
              className="inline-flex items-center gap-1 font-mono text-[11px] font-bold underline text-[var(--text-primary)]"
            >
              <RotateCcw className="w-3 h-3" />
              Retry
            </button>
          )}
          <span className="tabular-nums text-[var(--text-muted)]">{notes.length} chars</span>
        </div>
      </div>
    </aside>
  );
}
