import { useEffect, useMemo, useState } from 'react';
import { BookOpen, Plus, X } from 'lucide-react';
import {
  APPROVED_CAMPUSES,
  campusToCenterId,
  type CallRecord,
  type Campus,
  type CenterRecord,
  type KnowledgeBaseItem,
  type StudentProfile,
  type TaskRecord,
} from '../types';

interface AnalyticsKnowledgeViewProps {
  students: StudentProfile[];
  calls: CallRecord[];
  knowledgeBase: KnowledgeBaseItem[];
  centers?: CenterRecord[];
  tasks?: TaskRecord[];
  activeCenterId?: string;
  onAddKnowledgeItem: (item: Omit<KnowledgeBaseItem, 'id' | 'updatedAt'>) => void;
  deepLinkCampus?: string | null;
  deepLinkSeq?: number;
}

export default function AnalyticsKnowledgeView({
  students,
  calls,
  knowledgeBase,
  centers,
  tasks = [],
  activeCenterId,
  onAddKnowledgeItem,
  deepLinkCampus,
  deepLinkSeq,
}: AnalyticsKnowledgeViewProps) {
  const availableCenters = useMemo(() => {
    if (centers && centers.length > 0) {
      return centers.filter((c) => c.status === 'active');
    }
    return APPROVED_CAMPUSES.map((name) => ({
      id: campusToCenterId(name),
      name,
    }));
  }, [centers]);

  const campusNames = useMemo(() => availableCenters.map((c) => c.name), [availableCenters]);
  const [kbCampusFilter, setKbCampusFilter] = useState<'All' | Campus | 'All Campuses'>('All');

  useEffect(() => {
    if (!deepLinkSeq || !deepLinkCampus) return;
    if (
      deepLinkCampus === 'All' ||
      deepLinkCampus === 'All Campuses' ||
      campusNames.includes(deepLinkCampus)
    ) {
      setKbCampusFilter(deepLinkCampus);
    }
  }, [deepLinkCampus, deepLinkSeq, campusNames]);
  const [showAddForm, setShowAddForm] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newCampus, setNewCampus] = useState<Campus | 'All Campuses'>('All Campuses');
  const [newCategory, setNewCategory] = useState<KnowledgeBaseItem['category']>('Fees');
  const [newContent, setNewContent] = useState('');

  const scopedCalls = useMemo(() => {
    if (!activeCenterId || activeCenterId === 'all') return calls;
    return calls.filter((c) => (c.centerId || campusToCenterId(c.campus)) === activeCenterId);
  }, [calls, activeCenterId]);

  const scopedStudents = useMemo(() => {
    if (!activeCenterId || activeCenterId === 'all') return students;
    return students.filter((s) => (s.centerId || campusToCenterId(s.campus)) === activeCenterId);
  }, [students, activeCenterId]);

  // Compute Top Objections dynamically across scoped analyzed calls
  const objectionBreakdown = useMemo(() => {
    const counts = new Map<string, { topic: string; count: number; highCount: number }>();
    for (const call of scopedCalls) {
      for (const concern of call.concernsAndObjections) {
        const key = concern.topic.trim();
        const existing = counts.get(key) ?? { topic: key, count: 0, highCount: 0 };
        existing.count += 1;
        if (concern.severity === 'high') existing.highCount += 1;
        counts.set(key, existing);
      }
    }
    const list = Array.from(counts.values()).sort((a, b) => b.count - a.count);
    const maxCount = list[0]?.count ?? 1;
    return { list: list.slice(0, 6), maxCount, total: list.reduce((s, x) => s + x.count, 0) };
  }, [scopedCalls]);

  // Multi-centre breakdown
  const centreMetrics = useMemo(() => {
    return availableCenters.map((center) => {
      const cStudents = scopedStudents.filter(
        (s) => (s.centerId || campusToCenterId(s.campus)) === center.id || s.campus === center.name
      );
      const cCalls = scopedCalls.filter(
        (c) => (c.centerId || campusToCenterId(c.campus)) === center.id || c.campus === center.name
      );
      const cOpenTasks = tasks.filter(
        (t) => t.centerId === center.id && t.status !== 'completed'
      ).length;
      const hot = cStudents.filter((s) => s.leadStatus === 'Hot').length;
      const warm = cStudents.filter((s) => s.leadStatus === 'Warm').length;
      const cold = cStudents.filter((s) => s.leadStatus === 'Cold').length;
      const atRisk = cStudents.filter((s) => s.atRiskFlag).length;
      const hinglishCalls = cCalls.filter((c) => c.detectedLanguage.toLowerCase().includes('hinglish')).length;
      return {
        centerId: center.id,
        campus: center.name,
        totalStudents: cStudents.length,
        totalCalls: cCalls.length,
        openTasks: cOpenTasks,
        hot,
        warm,
        cold,
        atRisk,
        hinglishPct: cCalls.length ? Math.round((hinglishCalls / cCalls.length) * 100) : 0,
      };
    });
  }, [availableCenters, scopedStudents, scopedCalls, tasks]);

  const filteredKb = useMemo(() => {
    if (kbCampusFilter === 'All') return knowledgeBase;
    return knowledgeBase.filter((item) => item.campus === kbCampusFilter || item.campus === 'All Campuses');
  }, [knowledgeBase, kbCampusFilter]);

  const handleCreateKb = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newContent.trim()) return;
    onAddKnowledgeItem({
      campus: newCampus,
      category: newCategory,
      title: newTitle.trim(),
      content: newContent.trim(),
    });
    setNewTitle('');
    setNewContent('');
    setShowAddForm(false);
  };

  return (
    <div className="space-y-6">
      {/* Multi-Centre Intelligence Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-6 ciq-card overflow-hidden min-w-0">
          <div className="px-4 sm:px-6 py-4 border-b border-[var(--border-primary)] flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="font-mono text-[15px] font-bold text-[var(--text-primary)]">
                Top Objections Across Centres
              </h2>
              <p className="text-[12px] text-[var(--text-secondary)] mt-0.5">
                Aggregated from structured call records to guide admissions leadership &amp; brochure updates.
              </p>
            </div>
            <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)] shrink-0">
              {objectionBreakdown.total} logged
            </span>
          </div>

          <div className="p-4 sm:p-6 space-y-4">
            {objectionBreakdown.list.map((item) => {
              const widthPct = Math.max(12, Math.round((item.count / objectionBreakdown.maxCount) * 100));
              const sharePct = Math.round((item.count / Math.max(1, objectionBreakdown.total)) * 100);
              return (
                <div key={item.topic} className="space-y-1.5">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-[13px] font-medium text-[var(--text-primary)]">{item.topic}</span>
                    <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)] shrink-0">
                      {item.count} {item.count === 1 ? 'call' : 'calls'} · {sharePct}%
                      {item.highCount > 0 ? ` (${item.highCount} high)` : ''}
                    </span>
                  </div>
                  <div className="h-2 bg-[var(--bg-secondary)] rounded-xs overflow-hidden">
                    <div
                      style={{
                        width: `${widthPct}%`,
                        backgroundColor:
                          item.highCount > 0 ? 'var(--btn-primary-bg)' : 'var(--text-muted)',
                      }}
                      className="h-full rounded-xs"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Centre Comparison Table */}
        <section className="lg:col-span-6 ciq-card overflow-hidden min-w-0">
          <div className="px-4 sm:px-6 py-4 border-b border-[var(--border-primary)]">
            <h2 className="font-mono text-[15px] font-bold text-[var(--text-primary)]">
              Multi-Centre Pipeline &amp; Language Mix
            </h2>
            <p className="text-[12px] text-[var(--text-secondary)] mt-0.5">
              Lead temperature distribution and Hinglish code-switching share per campus.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[480px] text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-primary)] bg-[var(--bg-elevated)] font-mono text-[11px] font-bold text-[var(--text-secondary)]">
                  <th className="py-3 px-5">Campus</th>
                  <th className="py-3 px-3 text-right">Leads</th>
                  <th className="py-3 px-3 text-right">Hot / Warm / Cold</th>
                  <th className="py-3 px-3 text-right">At-Risk</th>
                  <th className="py-3 px-5 text-right">Hinglish Share</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-primary)] text-[13px]">
                {centreMetrics.map((row) => (
                  <tr key={row.campus} className="hover:bg-[var(--bg-elevated)] transition-colors">
                    <td className="py-3.5 px-5 font-semibold text-[var(--text-primary)]">{row.campus}</td>
                    <td className="py-3.5 px-3 text-right font-mono text-[12px] tabular-nums text-[var(--text-primary)]">
                      {row.totalStudents}
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono text-[12px] tabular-nums">
                      <span className="font-bold" style={{ color: 'var(--status-success-text)' }}>
                        {row.hot}
                      </span>
                      <span className="text-[var(--text-muted)]"> / </span>
                      <span className="font-bold" style={{ color: 'var(--status-warning-text)' }}>
                        {row.warm}
                      </span>
                      <span className="text-[var(--text-muted)]"> / </span>
                      <span className="text-[var(--text-secondary)]">{row.cold}</span>
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono text-[12px] tabular-nums">
                      <span
                        style={
                          row.atRisk > 0
                            ? { color: 'var(--status-danger-text)', fontWeight: 700 }
                            : { color: 'var(--text-muted)' }
                        }
                      >
                        {row.atRisk}
                      </span>
                    </td>
                    <td className="py-3.5 px-5 text-right font-mono text-[12px] tabular-nums text-[var(--text-secondary)]">
                      {row.hinglishPct}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Institutional Knowledge Base */}
      <section className="ciq-card overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-[var(--border-primary)] flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-start gap-2.5 min-w-0">
            <BookOpen className="w-4 h-4 text-[var(--text-secondary)] mt-0.5 shrink-0" />
            <div className="min-w-0">
              <h2 className="font-mono text-[15px] font-bold text-[var(--text-primary)]">
                Official Admissions Knowledge Base (Live Co-Pilot RAG Source)
              </h2>
              <p className="text-[12px] text-[var(--text-secondary)] mt-0.5">
                Any fee sheet, hostel rule, or scholarship slab added here is immediately referenced by Gemini during live calls.
              </p>
            </div>
          </div>

          <div className="w-full lg:w-auto flex flex-wrap items-center gap-2.5">
            <select
              value={kbCampusFilter}
              onChange={(e) => setKbCampusFilter(e.target.value as 'All' | Campus | 'All Campuses')}
              aria-label="Filter knowledge base by campus"
              className="ciq-select flex-1 sm:flex-initial min-w-0"
            >
              <option value="All">All Centers ({knowledgeBase.length})</option>
              {campusNames.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setShowAddForm((v) => !v)}
              className={`${showAddForm ? 'ciq-btn-secondary' : 'ciq-btn-primary'} w-full sm:w-auto`}
            >
              {showAddForm ? <X className="w-3.5 h-3.5 shrink-0" /> : <Plus className="w-3.5 h-3.5 shrink-0" />}
              {showAddForm ? 'Cancel' : 'Add Policy Card'}
            </button>
          </div>
        </div>

        {showAddForm && (
          <form
            onSubmit={handleCreateKb}
            className="px-4 sm:px-6 py-5 border-b border-[var(--border-primary)] bg-[var(--bg-elevated)] space-y-4"
          >
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block font-mono text-[11px] font-bold text-[var(--text-secondary)] mb-1">
                  Campus Scope
                </label>
                <select
                  value={newCampus}
                  onChange={(e) => setNewCampus(e.target.value as Campus | 'All Campuses')}
                  className="ciq-select w-full"
                >
                  <option value="All Campuses">All Campuses</option>
                  {campusNames.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-mono text-[11px] font-bold text-[var(--text-secondary)] mb-1">
                  Category
                </label>
                <select
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value as KnowledgeBaseItem['category'])}
                  className="ciq-select w-full"
                >
                  <option value="Fees">Fees</option>
                  <option value="Hostel">Hostel</option>
                  <option value="Scholarships">Scholarships</option>
                  <option value="Placements">Placements</option>
                  <option value="Admissions">Admissions</option>
                  <option value="Campus Life">Campus Life</option>
                </select>
              </div>
              <div>
                <label className="block font-mono text-[11px] font-bold text-[var(--text-secondary)] mb-1">
                  Policy Title
                </label>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="e.g. Pune Bus Shuttle Routes & Fee"
                  className="ciq-input w-full"
                />
              </div>
            </div>
            <div>
              <label className="block font-mono text-[11px] font-bold text-[var(--text-secondary)] mb-1">
                Verified Official Policy Details
              </label>
              <textarea
                rows={3}
                required
                value={newContent}
                onChange={(e) => setNewContent(e.target.value)}
                placeholder="Enter exact approved numbers, eligibility cutoffs, and deadlines..."
                className="ciq-input w-full !h-auto py-2.5"
              />
            </div>
            <div className="flex justify-end">
              <button type="submit" className="ciq-btn-primary">
                Publish to Live Co-Pilot RAG
              </button>
            </div>
          </form>
        )}

        <div className="divide-y divide-[var(--border-primary)] bg-[var(--bg-kb-card)]">
          {filteredKb.map((item) => (
            <div key={item.id} className="px-4 sm:px-6 py-4 grid grid-cols-1 md:grid-cols-12 gap-3 items-baseline">
              <div className="md:col-span-4 space-y-0.5 min-w-0">
                <div className="text-[14px] font-semibold text-[var(--text-primary)] [overflow-wrap:anywhere]">{item.title}</div>
                <div className="font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
                  {item.id} · {item.campus} · {item.category} · Updated {item.updatedAt}
                </div>
              </div>
              <p className="md:col-span-8 text-[14px] text-[var(--text-secondary)] leading-relaxed [overflow-wrap:anywhere] min-w-0">
                {item.content}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
