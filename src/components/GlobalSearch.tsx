import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import {
  ArrowUpRight,
  Bell,
  BookOpen,
  CheckSquare,
  Compass,
  Loader2,
  PhoneCall,
  Search,
  StickyNote,
  User,
  X,
} from 'lucide-react';
import {
  SEARCH_CATEGORY_LABELS,
  SEARCH_CATEGORY_ORDER,
  type SearchCategory,
  type SearchDeepLinkTarget,
  type SearchResponse,
  type SearchResultItem,
} from '../types/search';
import {
  runUniversalSearch,
  UniversalSearchError,
  type SearchRequestParams,
} from '../services/searchApi';
import { splitHighlightSegments } from '../utils/searchMatcher';

interface GlobalSearchProps {
  userId: string | null;
  demoToken?: string | null;
  demoPersonaKey?: string | null;
  useOfflineDemo: boolean;
  offlineDataset?: SearchRequestParams['offlineDataset'];
  onNavigateTarget: (target: SearchDeepLinkTarget) => void;
}

const DEBOUNCE_MS = 380;
const PAGE_LIMIT = 24;
const MIN_QUERY_LENGTH = 2;

function CategoryIcon({ category, className }: { category: SearchCategory; className?: string }) {
  switch (category) {
    case 'students':
      return <User className={className} />;
    case 'notes':
      return <StickyNote className={className} />;
    case 'calls':
      return <PhoneCall className={className} />;
    case 'tasks':
      return <CheckSquare className={className} />;
    case 'deadlines':
      return <Bell className={className} />;
    case 'navigation':
      return <Compass className={className} />;
    case 'resources':
      return <BookOpen className={className} />;
  }
}

function HighlightedText({ text, query }: { text: string; query: string }) {
  const segments = useMemo(() => splitHighlightSegments(text, query), [text, query]);
  return (
    <>
      {segments.map((seg, idx) =>
        seg.highlighted ? (
          <mark
            key={idx}
            className="bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] rounded-[3px] px-0.5 font-semibold"
          >
            {seg.text}
          </mark>
        ) : (
          <span key={idx}>{seg.text}</span>
        )
      )}
    </>
  );
}

export default function GlobalSearch({
  userId,
  demoToken,
  demoPersonaKey,
  useOfflineDemo,
  offlineDataset,
  onNavigateTarget,
}: GlobalSearchProps) {
  const [query, setQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<SearchCategory | undefined>(undefined);
  const [desktopOpen, setDesktopOpen] = useState(false);
  const [mobileOverlayOpen, setMobileOverlayOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [response, setResponse] = useState<SearchResponse | null>(null);
  const [activeIndex, setActiveIndex] = useState<number>(-1);

  const containerRef = useRef<HTMLDivElement>(null);
  const desktopInputRef = useRef<HTMLInputElement>(null);
  const mobileInputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const isOpen = desktopOpen || mobileOverlayOpen;

  // Reset search state cleanly whenever user identity switches or logs out
  useEffect(() => {
    abortRef.current?.abort();
    setQuery('');
    setActiveCategory(undefined);
    setResponse(null);
    setErrorMsg(null);
    setDesktopOpen(false);
    setMobileOverlayOpen(false);
    setActiveIndex(-1);
  }, [userId, useOfflineDemo]);

  // Global Cmd/Ctrl + K shortcut
  useEffect(() => {
    const onGlobalKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (window.innerWidth < 640) {
          setMobileOverlayOpen(true);
          setTimeout(() => mobileInputRef.current?.focus(), 40);
        } else {
          setDesktopOpen(true);
          desktopInputRef.current?.focus();
          desktopInputRef.current?.select();
        }
      }
    };
    window.addEventListener('keydown', onGlobalKeyDown);
    return () => window.removeEventListener('keydown', onGlobalKeyDown);
  }, []);

  // Lock body scroll while mobile full-screen search overlay is open
  useEffect(() => {
    if (!mobileOverlayOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const timer = window.setTimeout(() => mobileInputRef.current?.focus(), 40);
    return () => {
      window.clearTimeout(timer);
      document.body.style.overflow = prev;
    };
  }, [mobileOverlayOpen]);

  // Close desktop dropdown when clicking outside
  useEffect(() => {
    if (!desktopOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setDesktopOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [desktopOpen]);

  // Debounced search fetch with AbortController cancellation
  useEffect(() => {
    const trimmed = query.trim();
    abortRef.current?.abort();

    if (!trimmed || trimmed.length < MIN_QUERY_LENGTH) {
      setLoading(false);
      setErrorMsg(null);
      setResponse(null);
      setActiveIndex(-1);
      return;
    }

    if (!isOpen) return;

    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setErrorMsg(null);

    const timer = window.setTimeout(() => {
      void runUniversalSearch({
        query: trimmed,
        category: activeCategory,
        limit: PAGE_LIMIT,
        offset: 0,
        signal: controller.signal,
        demoToken,
        demoPersonaKey,
        useOfflineDemo,
        offlineDataset,
      })
        .then((res) => {
          if (controller.signal.aborted) return;
          setResponse(res);
          setActiveIndex(res.results.length > 0 ? 0 : -1);
          setLoading(false);
        })
        .catch((err) => {
          if (controller.signal.aborted || (err as { name?: string })?.name === 'AbortError') {
            return;
          }
          setLoading(false);
          if (err instanceof UniversalSearchError) {
            setErrorMsg(err.message);
          } else {
            setErrorMsg('Unable to complete search right now. Please try again.');
          }
        });
    }, DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, activeCategory, isOpen, demoToken, demoPersonaKey, useOfflineDemo, offlineDataset]);

  const handleLoadMore = useCallback(() => {
    if (!response || !response.hasMore || loadingMore) return;
    const trimmed = query.trim();
    if (!trimmed) return;

    setLoadingMore(true);
    const nextOffset = response.results.length;
    void runUniversalSearch({
      query: trimmed,
      category: activeCategory,
      limit: PAGE_LIMIT,
      offset: nextOffset,
      demoToken,
      demoPersonaKey,
      useOfflineDemo,
      offlineDataset,
    })
      .then((more) => {
        setResponse((prev) =>
          prev
            ? {
                ...more,
                offset: 0,
                results: [...prev.results, ...more.results],
                returnedCount: prev.results.length + more.results.length,
              }
            : more
        );
        setLoadingMore(false);
      })
      .catch(() => {
        setLoadingMore(false);
      });
  }, [response, loadingMore, query, activeCategory, demoToken, demoPersonaKey, useOfflineDemo, offlineDataset]);

  // Flat ordered results list matching grouped display order so keyboard Up/Down matches visual order
  const orderedGrouped = useMemo(() => {
    const items = response?.results ?? [];
    const byCategory = new Map<SearchCategory, SearchResultItem[]>();
    for (const item of items) {
      const list = byCategory.get(item.category) ?? [];
      list.push(item);
      byCategory.set(item.category, list);
    }
    const groups: Array<{ category: SearchCategory; label: string; items: SearchResultItem[] }> = [];
    for (const cat of SEARCH_CATEGORY_ORDER) {
      const list = byCategory.get(cat);
      if (list && list.length > 0) {
        groups.push({ category: cat, label: SEARCH_CATEGORY_LABELS[cat], items: list });
      }
    }
    const flat = groups.flatMap((g) => g.items);
    return { groups, flat };
  }, [response]);

  const closeSearch = useCallback(() => {
    setDesktopOpen(false);
    setMobileOverlayOpen(false);
    setActiveIndex(-1);
  }, []);

  const handleSelectResult = useCallback(
    (item: SearchResultItem) => {
      closeSearch();
      onNavigateTarget(item.target);
    },
    [closeSearch, onNavigateTarget]
  );

  const handleInputKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLInputElement>) => {
      const total = orderedGrouped.flat.length;
      if (e.key === 'Escape') {
        e.preventDefault();
        closeSearch();
        desktopInputRef.current?.blur();
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (total === 0) return;
        setActiveIndex((prev) => (prev + 1) % total);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (total === 0) return;
        setActiveIndex((prev) => (prev <= 0 ? total - 1 : prev - 1));
        return;
      }
      if (e.key === 'Enter' && total > 0) {
        e.preventDefault();
        const chosen = orderedGrouped.flat[activeIndex >= 0 ? activeIndex : 0];
        if (chosen) handleSelectResult(chosen);
      }
    },
    [orderedGrouped.flat, activeIndex, closeSearch, handleSelectResult]
  );

  const renderResultsBody = (isMobileSurface: boolean) => {
    const trimmed = query.trim();

    if (!trimmed) {
      return (
        <div className="px-4 py-5 space-y-3 text-center">
          <p className="font-mono text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
            Universal Workspace Search
          </p>
          <p className="text-[12px] text-[var(--text-secondary)] max-w-sm mx-auto leading-relaxed">
            Search across students, leads, counselor notes, call transcripts, pending commitments, deadlines, knowledge base articles, and modules.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-1.5 pt-1">
            {['scholarship', 'Aarav', 'hostel', 'follow-up', 'Pune'].map((sample) => (
              <button
                key={sample}
                type="button"
                onClick={() => setQuery(sample)}
                className="px-2.5 py-1 rounded-[6px] border border-[var(--border-primary)] bg-[var(--bg-secondary)] hover:bg-[var(--bg-elevated)] font-mono text-[11px] text-[var(--text-primary)] transition-colors"
              >
                {sample}
              </button>
            ))}
          </div>
        </div>
      );
    }

    if (trimmed.length < MIN_QUERY_LENGTH) {
      return (
        <div className="px-4 py-6 text-center text-[12px] text-[var(--text-secondary)] font-mono">
          Type at least {MIN_QUERY_LENGTH} characters to search across authorized records...
        </div>
      );
    }

    if (loading && !response) {
      return (
        <div className="px-4 py-8 flex items-center justify-center gap-2.5 text-[12px] text-[var(--text-secondary)]">
          <Loader2 className="w-4 h-4 animate-spin text-[var(--text-primary)]" />
          <span className="font-mono">Searching across authorized records...</span>
        </div>
      );
    }

    if (errorMsg) {
      return (
        <div className="p-4">
          <div
            className="px-3.5 py-2.5 rounded-[8px] border text-[12px]"
            style={{
              backgroundColor: 'var(--status-danger-bg)',
              borderColor: 'var(--status-danger-border)',
              color: 'var(--status-danger-text)',
            }}
          >
            {errorMsg}
          </div>
        </div>
      );
    }

    const totalHits = response?.totalCount ?? 0;

    return (
      <div className="flex flex-col min-h-0 flex-1">
        {/* Category Filter Bar */}
        {response && response.categoryCounts.length > 0 && (
          <div className="px-3 py-2 border-b border-[var(--border-primary)] bg-[var(--bg-elevated)] flex items-center gap-1.5 overflow-x-auto shrink-0">
            <button
              type="button"
              onClick={() => setActiveCategory(undefined)}
              className={`shrink-0 px-2.5 py-1 rounded-[6px] font-mono text-[10px] font-bold border transition-colors ${
                !activeCategory
                  ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] border-transparent'
                  : 'bg-[var(--bg-card)] text-[var(--text-secondary)] border-[var(--border-primary)] hover:text-[var(--text-primary)]'
              }`}
            >
              All
            </button>
            {response.categoryCounts.map((c) => {
              const selected = activeCategory === c.category;
              return (
                <button
                  key={c.category}
                  type="button"
                  onClick={() => setActiveCategory(selected ? undefined : c.category)}
                  className={`shrink-0 px-2.5 py-1 rounded-[6px] font-mono text-[10px] font-bold border transition-colors ${
                    selected
                      ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] border-transparent'
                      : 'bg-[var(--bg-card)] text-[var(--text-secondary)] border-[var(--border-primary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {c.label} ({c.count})
                </button>
              );
            })}
          </div>
        )}

        {totalHits === 0 ? (
          <div className="px-4 py-8 text-center space-y-1.5">
            <p className="font-mono text-[12px] font-bold text-[var(--text-primary)]">
              No matching records for &ldquo;{trimmed}&rdquo;
            </p>
            <p className="text-[12px] text-[var(--text-secondary)]">
              Try a student ID, partial name, email, phone number, note keyword, or clear category filters.
            </p>
            {activeCategory && (
              <button
                type="button"
                onClick={() => setActiveCategory(undefined)}
                className="mt-2 ciq-btn-secondary !min-h-[32px] !text-[11px]"
              >
                Show All Categories
              </button>
            )}
          </div>
        ) : (
          <div
            className={`overflow-y-auto divide-y divide-[var(--border-primary)] ${
              isMobileSurface ? 'flex-1' : 'max-h-[58dvh]'
            }`}
            role="listbox"
            aria-label="Search results"
          >
            {(() => {
              let flatCursor = -1;
              return orderedGrouped.groups.map((group) => (
                <div key={group.category} className="py-1.5">
                  <div className="px-3.5 py-1 flex items-center justify-between">
                    <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                      {group.label}
                    </span>
                    <span className="font-mono text-[10px] text-[var(--text-muted)] tabular-nums">
                      {group.items.length}
                    </span>
                  </div>
                  <div className="space-y-0.5 px-1.5">
                    {group.items.map((item) => {
                      flatCursor += 1;
                      const currentIdx = flatCursor;
                      const isFocused = currentIdx === activeIndex;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          role="option"
                          aria-selected={isFocused}
                          onMouseEnter={() => setActiveIndex(currentIdx)}
                          onClick={() => handleSelectResult(item)}
                          className={`w-full text-left px-2.5 py-2 rounded-[7px] flex items-start gap-2.5 transition-colors ${
                            isFocused
                              ? 'bg-[var(--bg-secondary)] ring-1 ring-[var(--border-strong)]'
                              : 'hover:bg-[var(--bg-elevated)]'
                          }`}
                        >
                          <div className="w-7 h-7 rounded-[6px] bg-[var(--bg-elevated)] border border-[var(--border-primary)] flex items-center justify-center shrink-0 mt-0.5">
                            <CategoryIcon
                              category={item.category}
                              className="w-3.5 h-3.5 text-[var(--text-secondary)]"
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                              <span className="font-sans text-[13px] font-semibold text-[var(--text-primary)] truncate max-w-full">
                                <HighlightedText text={item.title} query={trimmed} />
                              </span>
                              {item.badge && (
                                <span className="font-mono text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-primary)] text-[var(--text-secondary)] shrink-0">
                                  {item.badge}
                                </span>
                              )}
                            </div>
                            {item.subtitle && (
                              <div className="font-mono text-[11px] text-[var(--text-secondary)] truncate mt-0.5">
                                <HighlightedText text={item.subtitle} query={trimmed} />
                              </div>
                            )}
                            {item.snippet && (
                              <p className="text-[12px] text-[var(--text-muted)] line-clamp-2 mt-1 leading-snug [overflow-wrap:anywhere]">
                                <HighlightedText text={item.snippet} query={trimmed} />
                              </p>
                            )}
                          </div>
                          <ArrowUpRight className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0 mt-1" />
                        </button>
                      );
                    })}
                  </div>
                </div>
              ));
            })()}

            {response?.hasMore && (
              <div className="p-2.5 text-center bg-[var(--bg-elevated)]">
                <button
                  type="button"
                  onClick={handleLoadMore}
                  disabled={loadingMore}
                  className="ciq-btn-secondary !min-h-[34px] !text-[11px] w-full sm:w-auto"
                >
                  {loadingMore ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Loading more...
                    </>
                  ) : (
                    `Load more results (${response.totalCount - response.results.length} remaining)`
                  )}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Footer metadata bar */}
        {response && (
          <div className="px-3.5 py-2 border-t border-[var(--border-primary)] bg-[var(--bg-elevated)] flex items-center justify-between text-[10px] font-mono text-[var(--text-muted)] shrink-0">
            <span>
              {response.totalCount} {response.totalCount === 1 ? 'match' : 'matches'} · {response.tookMs}ms
            </span>
            <span className="hidden sm:inline">↑↓ Navigate · Enter Open · Esc Close</span>
          </div>
        )}
      </div>
    );
  };

  return (
    <div ref={containerRef} className="relative flex items-center min-w-0 sm:flex-1 sm:max-w-[300px] md:max-w-[360px] lg:max-w-[420px]">
      {/* Desktop & Tablet Inline Search Input */}
      <div className="hidden sm:flex items-center relative w-full min-w-0">
        <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 pointer-events-none" />
        <input
          ref={desktopInputRef}
          type="search"
          role="combobox"
          aria-expanded={desktopOpen}
          aria-label="Universal workspace search"
          value={query}
          onFocus={() => setDesktopOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setDesktopOpen(true);
          }}
          onKeyDown={handleInputKeyDown}
          placeholder="Search students, notes, calls, tasks..."
          className="ciq-input w-full !h-[36px] !pl-8 !pr-14 text-[12px] bg-[var(--bg-card)]"
        />
        <div className="absolute right-2 flex items-center gap-1">
          {loading && (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--text-secondary)]" />
          )}
          {query ? (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setResponse(null);
                setActiveCategory(undefined);
                desktopInputRef.current?.focus();
              }}
              aria-label="Clear search query"
              className="p-1 rounded hover:bg-[var(--bg-secondary)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          ) : (
            <kbd className="hidden lg:inline-flex items-center px-1.5 py-0.5 rounded border border-[var(--border-primary)] bg-[var(--bg-elevated)] font-mono text-[10px] text-[var(--text-muted)]">
              Ctrl K
            </kbd>
          )}
        </div>
      </div>

      {/* Desktop/Tablet Results Dropdown */}
      {desktopOpen && (
        <div
          className="hidden sm:flex flex-col absolute top-[calc(100%+8px)] left-0 right-auto w-[min(92vw,520px)] max-h-[72dvh] rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-card)] shadow-[var(--shadow-elevated)] z-40 overflow-hidden"
        >
          {renderResultsBody(false)}
        </div>
      )}

      {/* Mobile Compact Icon Button (< 640px) */}
      <button
        type="button"
        onClick={() => setMobileOverlayOpen(true)}
        aria-label="Open global search"
        className="sm:hidden ciq-btn-secondary !px-2.5 !min-h-[36px] shrink-0"
      >
        <Search className="w-4 h-4" />
      </button>

      {/* Mobile Full-Screen Search Overlay (down to 320px width) */}
      {mobileOverlayOpen && (
        <div
          className="sm:hidden fixed inset-0 z-50 flex flex-col bg-[var(--bg-primary)]"
          role="dialog"
          aria-modal="true"
          aria-label="Search CounselIQ"
        >
          <div className="px-3 py-2.5 border-b border-[var(--border-primary)] bg-[var(--bg-header)] flex items-center gap-2 shrink-0">
            <div className="relative flex-1 min-w-0 flex items-center">
              <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 pointer-events-none" />
              <input
                ref={mobileInputRef}
                type="search"
                aria-label="Search students, notes, calls, tasks"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleInputKeyDown}
                placeholder="Search students, notes, calls..."
                className="ciq-input w-full !h-[40px] !pl-9 !pr-9 text-[13px] bg-[var(--bg-card)]"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    setResponse(null);
                    setActiveCategory(undefined);
                    mobileInputRef.current?.focus();
                  }}
                  aria-label="Clear search query"
                  className="absolute right-2 p-1 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={closeSearch}
              aria-label="Close search"
              className="ciq-btn-ghost !px-2.5 !min-h-[40px] shrink-0 font-mono text-[11px]"
            >
              Esc
            </button>
          </div>

          <div className="flex-1 min-h-0 flex flex-col bg-[var(--bg-card)] overflow-hidden">
            {renderResultsBody(true)}
          </div>
        </div>
      )}
    </div>
  );
}
