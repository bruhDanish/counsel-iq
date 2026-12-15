import { useMemo } from 'react';
import { AlertTriangle, Check, Clock, ArrowUpRight } from 'lucide-react';
import type { CallRecord, CounselorProfile, StudentProfile } from '../types';
import { computeUserInitials } from '../utils/userIdentity';

interface SuccessRadarViewProps {
  students: StudentProfile[];
  calls: CallRecord[];
  counselors: CounselorProfile[];
  onToggleCommitmentStatus: (callId: string, commitmentId: string) => void;
  onOpenStudentDossier: (studentId: string) => void;
}

export default function SuccessRadarView({
  students,
  calls,
  counselors,
  onToggleCommitmentStatus,
  onOpenStudentDossier,
}: SuccessRadarViewProps) {
  const openCommitments = useMemo(() => {
    const items: Array<{
      callId: string;
      studentId: string;
      studentName: string;
      campus: string;
      counselorName: string;
      commitmentId: string;
      owner: string;
      promise: string;
      deadline: string;
      status: 'Pending' | 'Overdue';
    }> = [];

    for (const call of calls) {
      const student = students.find((s) => s.id === call.studentId);
      if (!student) continue;
      for (const cm of call.commitments) {
        if (cm.status === 'Completed') continue;
        items.push({
          callId: call.id,
          studentId: student.id,
          studentName: student.name,
          campus: student.campus,
          counselorName: call.counselorName,
          commitmentId: cm.id,
          owner: cm.owner,
          promise: cm.promise,
          deadline: cm.deadline,
          status: cm.status,
        });
      }
    }

    return items.sort((a, b) => (a.status === 'Overdue' ? -1 : b.status === 'Overdue' ? 1 : 0));
  }, [calls, students]);

  const atRiskStudents = useMemo(
    () => students.filter((st) => st.atRiskFlag),
    [students]
  );

  const counselorStats = useMemo(() => {
    const knownNames = new Set(counselors.map((c) => c.name));
    const extraNames = Array.from(
      new Set(calls.map((c) => c.counselorName).filter((n) => n && !knownNames.has(n)))
    );
    const allProfiles: CounselorProfile[] = [
      ...counselors,
      ...extraNames.map((name) => {
        const matchingCall = calls.find((c) => c.counselorName === name);
        return {
          name,
          initials: computeUserInitials(name),
          role: 'Admissions Counselor',
          campus: matchingCall?.campus ?? 'Pune',
          avatarBg:
            'bg-[var(--bg-secondary)] text-[var(--text-primary)] border border-[var(--border-primary)]',
        };
      }),
    ];

    return allProfiles.map((c) => {
      const myCalls = calls.filter((call) => call.counselorName === c.name);
      const count = myCalls.length;
      const avgTalk = count
        ? Math.round(myCalls.reduce((sum, item) => sum + item.talkToListenRatio, 0) / count)
        : 48;
      const avgEmpathy = count
        ? Math.round(myCalls.reduce((sum, item) => sum + item.empathyScore, 0) / count)
        : 84;
      const checklistPct = count
        ? Math.round(
            (myCalls.reduce((sum, item) => sum + item.checklistCoveredCount, 0) /
              myCalls.reduce((sum, item) => sum + item.checklistTotalCount, 0)) *
              100
          )
        : 88;
      const overdueCount = myCalls.reduce(
        (sum, item) => sum + item.commitments.filter((cm) => cm.status === 'Overdue').length,
        0
      );

      return {
        ...c,
        callCount: count,
        avgTalk,
        avgEmpathy,
        checklistPct,
        overdueCount,
      };
    });
  }, [counselors, calls]);

  const overdueTotal = openCommitments.filter((i) => i.status === 'Overdue').length;

  return (
    <div className="space-y-6">
      {/* Summary Metric Strip */}
      <div className="ciq-card grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-primary)]">
        <div className="px-4 sm:px-6 py-4 min-w-0">
          <div className="font-mono text-[11px] text-[var(--text-muted)]">Overdue Commitments</div>
          <div
            className="font-mono text-[26px] font-bold tabular-nums mt-1"
            style={{
              color: overdueTotal > 0 ? 'var(--status-danger-text)' : 'var(--status-success-text)',
            }}
          >
            {overdueTotal}
          </div>
          <div className="text-[12px] text-[var(--text-secondary)] mt-0.5">Promises past 24h SLA</div>
        </div>
        <div className="px-4 sm:px-6 py-4 min-w-0">
          <div className="font-mono text-[11px] text-[var(--text-muted)]">At-Risk Students</div>
          <div
            className="font-mono text-[26px] font-bold tabular-nums mt-1"
            style={{
              color: atRiskStudents.length > 0 ? 'var(--status-warning-text)' : 'var(--text-primary)',
            }}
          >
            {atRiskStudents.length}
          </div>
          <div className="text-[12px] text-[var(--text-secondary)] mt-0.5">
            Dropout or refund friction flagged
          </div>
        </div>
        <div className="px-4 sm:px-6 py-4 min-w-0">
          <div className="font-mono text-[11px] text-[var(--text-muted)]">Open Action Items</div>
          <div className="font-mono text-[26px] font-bold tabular-nums text-[var(--text-primary)] mt-1">
            {openCommitments.length}
          </div>
          <div className="text-[12px] text-[var(--text-secondary)] mt-0.5">
            Pending across all campuses
          </div>
        </div>
        <div className="px-4 sm:px-6 py-4 min-w-0">
          <div className="font-mono text-[11px] text-[var(--text-muted)]">Team Avg Empathy</div>
          <div className="font-mono text-[26px] font-bold tabular-nums text-[var(--text-primary)] mt-1">
            {calls.length > 0
              ? `${Math.round(calls.reduce((s, c) => s + c.empathyScore, 0) / calls.length)} / 100`
              : '—'}
          </div>
          <div className="text-[12px] text-[var(--text-secondary)] mt-0.5">
            Target ≥ 80 across centres
          </div>
        </div>
      </div>

      {/* 2-Column Split: Missed Commitments + At-Risk Radar */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-7 ciq-card overflow-hidden min-w-0">
          <div className="px-4 sm:px-6 py-4 border-b border-[var(--border-primary)] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-mono text-[15px] font-bold text-[var(--text-primary)]">
                Commitment &amp; SLA Tracker
              </h2>
              <p className="text-[12px] text-[var(--text-secondary)] mt-0.5">
                Automatically flags promised brochures, loan contacts, or eligibility letters not yet fulfilled.
              </p>
            </div>
            <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)] shrink-0">
              {openCommitments.length} open
            </span>
          </div>

          {openCommitments.length === 0 ? (
            <div className="p-8 text-center text-[13px] text-[var(--text-secondary)]">
              All logged counselor and parent commitments have been fulfilled.
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-primary)]">
              {openCommitments.map((item) => (
                <div key={item.commitmentId} className="px-4 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3 sm:gap-4">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-baseline gap-2 text-[12px]">
                      <span className="font-semibold text-[var(--text-primary)]">{item.studentName}</span>
                      <span className="text-[var(--text-muted)]">·</span>
                      <span className="text-[var(--text-secondary)]">{item.campus}</span>
                      <span className="text-[var(--text-muted)]">·</span>
                      <span className="text-[var(--text-secondary)]">Counselor: {item.counselorName}</span>
                    </div>
                    <p className="text-[14px] text-[var(--text-primary)] leading-snug [overflow-wrap:anywhere]">
                      <span className="font-medium">{item.owner}:</span> {item.promise}
                    </p>
                    <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
                      <Clock
                        className="w-3.5 h-3.5 shrink-0"
                        style={{
                          color:
                            item.status === 'Overdue'
                              ? 'var(--status-danger-text)'
                              : 'var(--status-warning-text)',
                        }}
                      />
                      <span
                        style={{
                          color:
                            item.status === 'Overdue'
                              ? 'var(--status-danger-text)'
                              : 'var(--status-warning-text)',
                          fontWeight: 700,
                        }}
                      >
                        {item.status} · Due {item.deadline}
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto shrink-0">
                    <button
                      type="button"
                      onClick={() => onOpenStudentDossier(item.studentId)}
                      className="ciq-btn-secondary flex-1 sm:flex-initial !min-h-[34px] !px-2.5 !text-[11px]"
                    >
                      Dossier
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleCommitmentStatus(item.callId, item.commitmentId)}
                      className="ciq-btn-secondary flex-1 sm:flex-initial !min-h-[34px] !px-2.5 !text-[11px]"
                      style={{
                        backgroundColor: 'var(--status-success-bg)',
                        borderColor: 'var(--status-success-border)',
                        color: 'var(--status-success-text)',
                      }}
                    >
                      <Check className="w-3.5 h-3.5" />
                      Mark Sent
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Dropout / Escalation Friction Radar */}
        <section className="lg:col-span-5 ciq-card overflow-hidden min-w-0">
          <div className="px-4 sm:px-6 py-4 border-b border-[var(--border-primary)]">
            <h2 className="font-mono text-[15px] font-bold text-[var(--text-primary)]">
              At-Risk &amp; Friction Radar
            </h2>
            <p className="text-[12px] text-[var(--text-secondary)] mt-0.5">
              Students with refund signals, unresolved objections, or negative parent sentiment.
            </p>
          </div>

          {atRiskStudents.length === 0 ? (
            <div className="p-8 text-center text-[13px] text-[var(--text-secondary)]">
              No students are currently flagged for retention escalation.
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-primary)]">
              {atRiskStudents.map((st) => (
                <div key={st.id} className="px-4 sm:px-6 py-4 space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-1.5 text-[14px] font-semibold text-[var(--text-primary)]">
                        <AlertTriangle
                          className="w-4 h-4 shrink-0"
                          style={{ color: 'var(--status-danger-text)' }}
                        />
                        <span>{st.name}</span>
                      </div>
                      <div className="text-[12px] text-[var(--text-secondary)] mt-0.5">
                        {st.preferredCourse} · {st.campus} · {st.assignedCounselor}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenStudentDossier(st.id)}
                      className="ciq-btn-ghost !min-h-[30px] !px-2 !text-[11px] shrink-0"
                    >
                      Review
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <p
                    className="text-[13px] rounded-[8px] border px-3 py-2 leading-relaxed"
                    style={{
                      backgroundColor: 'var(--status-danger-bg)',
                      borderColor: 'var(--status-danger-border)',
                      color: 'var(--status-danger-text)',
                    }}
                  >
                    {st.atRiskReason}
                  </p>
                  <div className="text-[12px] text-[var(--text-secondary)]">
                    Student sentiment:{' '}
                    <span className="text-[var(--text-primary)] font-medium">{st.studentSentiment}</span>{' '}
                    · Parent:{' '}
                    <span className="font-medium" style={{ color: 'var(--status-danger-text)' }}>
                      {st.parentSentiment}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Counselor Coaching & QA Metrics Table */}
      <section className="ciq-card overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-[var(--border-primary)]">
          <h2 className="font-mono text-[15px] font-bold text-[var(--text-primary)]">
            Counselor Coaching &amp; Call Quality Metrics
          </h2>
          <p className="text-[12px] text-[var(--text-secondary)] mt-0.5">
            Tracks talk-to-listen balance (ideal 40–55% counselor share), empathy, and mandatory pitch checklist adherence.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-primary)] bg-[var(--bg-elevated)] font-mono text-[11px] font-bold text-[var(--text-secondary)]">
                <th className="py-3 px-5">Counselor</th>
                <th className="py-3 px-4">Centre</th>
                <th className="py-3 px-4 text-right">Calls Analyzed</th>
                <th className="py-3 px-4 text-right">Talk-to-Listen Ratio</th>
                <th className="py-3 px-4 text-right">Empathy Score</th>
                <th className="py-3 px-4 text-right">Checklist Coverage</th>
                <th className="py-3 px-5 text-right">Overdue Promises</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-primary)] text-[13px]">
              {counselorStats.map((row) => (
                <tr key={row.name} className="hover:bg-[var(--bg-elevated)] transition-colors">
                  <td className="py-3 px-5">
                    <div className="flex items-center gap-3">
                      <span
                        className={`w-7 h-7 rounded-full flex items-center justify-center font-mono text-xs font-bold shrink-0 ${row.avatarBg}`}
                      >
                        {row.initials}
                      </span>
                      <div>
                        <div className="font-semibold text-[var(--text-primary)]">{row.name}</div>
                        <div className="text-[12px] text-[var(--text-secondary)]">{row.role}</div>
                      </div>
                    </div>
                  </td>
                  <td className="py-3 px-4 text-[var(--text-secondary)]">{row.campus}</td>
                  <td className="py-3 px-4 text-right font-mono text-[12px] tabular-nums text-[var(--text-primary)]">
                    {row.callCount}
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-[12px] tabular-nums">
                    <span
                      style={{
                        color: row.avgTalk > 62 ? 'var(--status-warning-text)' : 'var(--status-success-text)',
                        fontWeight: 700,
                      }}
                    >
                      {row.avgTalk}% / {100 - row.avgTalk}%
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-[12px] tabular-nums text-[var(--text-primary)]">
                    {row.avgEmpathy} / 100
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-[12px] tabular-nums text-[var(--text-primary)]">
                    {row.checklistPct}%
                  </td>
                  <td className="py-3 px-5 text-right font-mono text-[12px] tabular-nums">
                    <span
                      style={
                        row.overdueCount > 0
                          ? { color: 'var(--status-danger-text)', fontWeight: 700 }
                          : { color: 'var(--text-muted)' }
                      }
                    >
                      {row.overdueCount}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
