import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Check, Copy, GripHorizontal, Minimize2, StickyNote, Trash2 } from 'lucide-react';
import { saveNotepadToDb, subscribeToNotepadInDb } from '../services/firestoreDb';

const NOTEPAD_STORAGE_KEY = 'counseliq_notepad_v1';
const NOTEPAD_OPEN_STORAGE_KEY = 'counseliq_notepad_open_v1';
const NOTEPAD_POS_STORAGE_KEY = 'counseliq_notepad_pos_v1';
const VIEWPORT_MARGIN = 12;

interface NotepadPosition {
  x: number;
  y: number;
}

interface FloatingNotepadProps {
  activeStudentName?: string;
  userId?: string | null;
}

function clampToViewport(pos: NotepadPosition, width: number, height: number): NotepadPosition {
  const maxX = Math.max(VIEWPORT_MARGIN, window.innerWidth - width - VIEWPORT_MARGIN);
  const maxY = Math.max(VIEWPORT_MARGIN, window.innerHeight - height - VIEWPORT_MARGIN);
  return {
    x: Math.min(Math.max(VIEWPORT_MARGIN, pos.x), maxX),
    y: Math.min(Math.max(VIEWPORT_MARGIN, pos.y), maxY),
  };
}

export default function FloatingNotepad({ activeStudentName, userId }: FloatingNotepadProps) {
  const [isOpen, setIsOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem(NOTEPAD_OPEN_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const [notes, setNotes] = useState<string>(() => {
    try {
      return localStorage.getItem(NOTEPAD_STORAGE_KEY) ?? '';
    } catch {
      return '';
    }
  });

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

  const containerRef = useRef<HTMLDivElement | null>(null);
  const skipNextRemoteSaveRef = useRef(false);
  const dragStateRef = useRef<{
    startClientX: number;
    startClientY: number;
    startX: number;
    startY: number;
    width: number;
    height: number;
    moved: boolean;
  } | null>(null);

  useEffect(() => {
    if (!userId) return;
    const unsub = subscribeToNotepadInDb(userId, (remoteContent) => {
      skipNextRemoteSaveRef.current = true;
      setNotes(remoteContent);
    });
    return () => unsub();
  }, [userId]);

  useEffect(() => {
    try {
      localStorage.setItem(NOTEPAD_STORAGE_KEY, notes);
    } catch {
      // Ignore storage quota errors
    }

    if (!userId) return;
    if (skipNextRemoteSaveRef.current) {
      skipNextRemoteSaveRef.current = false;
      return;
    }
    const timer = window.setTimeout(() => {
      void saveNotepadToDb(userId, notes).catch(() => {});
    }, 500);
    return () => window.clearTimeout(timer);
  }, [notes, userId]);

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

  // Keep moved notepad clamped inside the viewport when toggling size or resizing window
  useEffect(() => {
    const syncBounds = () => {
      const el = containerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      setPosition((prev) => (prev ? clampToViewport(prev, rect.width, rect.height) : prev));
    };

    syncBounds();
    window.addEventListener('resize', syncBounds);
    return () => window.removeEventListener('resize', syncBounds);
  }, [isOpen]);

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
      setPosition(clampToViewport({ x: drag.startX + dx, y: drag.startY + dy }, drag.width, drag.height));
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

  const positionStyle = position
    ? { left: `${position.x}px`, top: `${position.y}px` }
    : { right: '20px', bottom: '20px' };

  if (!isOpen) {
    return (
      <div ref={containerRef} style={positionStyle} className="fixed z-40">
        <button
          type="button"
          onPointerDown={startDrag}
          onClick={() => {
            if (dragStateRef.current?.moved) {
              dragStateRef.current = null;
              return;
            }
            setIsOpen(true);
          }}
          aria-label="Open quick notepad (drag to move)"
          title="Click to open, drag to move"
          className={`ciq-card-elevated inline-flex items-center gap-2 px-3.5 py-2.5 !rounded-full font-mono text-[12px] font-bold text-[var(--text-primary)] hover:border-[var(--text-primary)] transition-colors select-none touch-none ${
            isDragging ? 'cursor-grabbing' : 'cursor-grab'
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
        </button>
      </div>
    );
  }

  return (
    <aside
      ref={containerRef}
      style={positionStyle}
      aria-label="Floating quick notepad"
      className="fixed z-40 w-[calc(100vw-2.5rem)] max-w-[340px] ciq-card-elevated overflow-hidden flex flex-col"
    >
      <div
        onPointerDown={startDrag}
        title="Drag to move notepad"
        className={`px-3.5 py-2.5 bg-[var(--bg-secondary)] border-b border-[var(--border-primary)] flex items-center justify-between gap-2 select-none touch-none ${
          isDragging ? 'cursor-grabbing' : 'cursor-grab'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <GripHorizontal className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
          <StickyNote className="w-4 h-4 text-[var(--text-primary)] shrink-0" />
          <span className="font-mono text-[12px] font-bold text-[var(--text-primary)] truncate">
            Quick Notepad
          </span>
          {activeStudentName && (
            <span className="font-mono text-[11px] font-normal text-[var(--text-secondary)] bg-[var(--bg-card)] border border-[var(--border-primary)] px-1.5 py-0.5 rounded truncate max-w-[110px]">
              {activeStudentName}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0" onPointerDown={(e) => e.stopPropagation()}>
          <button
            type="button"
            onClick={() => void handleCopy()}
            disabled={!notes.trim()}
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
            onClick={() => setNotes('')}
            disabled={!notes}
            title="Clear notes"
            aria-label="Clear notes"
            className="ciq-btn-ghost !min-h-[28px] !px-1.5"
            style={notes ? { color: 'var(--status-danger-text)' } : undefined}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setIsOpen(false)}
            title="Minimize notepad"
            aria-label="Minimize notepad"
            className="ciq-btn-ghost !min-h-[28px] !px-1.5"
          >
            <Minimize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <textarea
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        placeholder="Jot down quick call notes, parent objections, follow-up numbers, or reminders across tabs..."
        rows={7}
        className="w-full px-3.5 py-2.5 text-[13px] text-[var(--text-primary)] bg-[var(--bg-transcript)] placeholder:text-[var(--text-muted)] leading-relaxed resize-y min-h-[140px] max-h-[300px] focus:outline-none"
      />

      <div className="px-3.5 py-2 bg-[var(--bg-assistant)] border-t border-[var(--border-primary)] flex items-center justify-between font-mono text-[11px] text-[var(--text-muted)]">
        <span>{userId ? 'Synced to Firestore · Drag header' : 'Auto-saved · Drag header to move'}</span>
        <span className="tabular-nums">{notes.length} chars</span>
      </div>
    </aside>
  );
}
