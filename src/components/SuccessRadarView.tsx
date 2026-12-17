import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Clock,
  ListTodo,
  Loader2,
  Plus,
  Users,
  X,
} from 'lucide-react';
import {
  campusToCenterId,
  type CallRecord,
  type CenterRecord,
  type CounselorProfile,
  type StudentProfile,
  type TaskPriority,
  type TaskRecord,
  type TaskStatus,
} from '../types';
import type { PlatformRole } from '../types/admin';
import type { StaffDirectoryMember } from '../services/workspaceApi';
import { computeUserInitials } from '../utils/userIdentity';

interface SuccessRadarViewProps {
  students: StudentProfile[];
  calls: CallRecord[];
  counselors: CounselorProfile[];
  centers?: CenterRecord[];
  tasks?: TaskRecord[];
  staffDirectory?: StaffDirectoryMember[];
  staffLoading?: boolean;
  staffError?: string | null;
  useOfflineDemo?: boolean;
  activeCenterId?: string;
  currentUserUid?: string;
  currentUserRole?: PlatformRole;
  canAssignTasks?: boolean;
  canManageTasks?: boolean;
  onCreateTask?: (input: {
    title: string;
    description?: string;
    studentId: string;
    centerId?: string;
    assignedToUid: string;
    priority: TaskPriority;
    dueDate: string;
    dueTime?: string;
  }) => Promise<void>;
  onUpdateTask?: (
    taskId: string,
    patch: {
      status?: TaskStatus;
      assignedToUid?: string;
      priority?: TaskPriority;
    }
  ) => Promise<void>;
  onToggleCommitmentStatus: (callId: string, commitmentId: string) => void;
  onOpenStudentDossier: (studentId: string) => void;
}

export default function SuccessRadarView({
  students,
  calls,
  counselors,
  centers = [],
  tasks = [],
  staffDirectory = [],
  staffLoading = false,
  staffError = null,
  useOfflineDemo = false,
  activeCenterId,
  currentUserUid = '',
  currentUserRole = 'counselor',
  canAssignTasks = false,
  canManageTasks = true,
  onCreateTask,
  onUpdateTask,
  onToggleCommitmentStatus,
  onOpenStudentDossier,
}: SuccessRadarViewProps) {
  const [taskCenterFilter, setTaskCenterFilter] = useState<string>('all');
  const [taskCounselorFilter, setTaskCounselorFilter] = useState<string>('all');
  const [taskPriorityFilter, setTaskPriorityFilter] = useState<'all' | TaskPriority>('all');
  const [taskStatusFilter, setTaskStatusFilter] = useState<'all' | TaskStatus>('all');
  const [taskDueFilter, setTaskDueFilter] = useState<string>('');
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);
  const [showCreateTaskForm, setShowCreateTaskForm] = useState(false);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskDescription, setNewTaskDescription] = useState('');
  const [newTaskStudentId, setNewTaskStudentId] = useState('');
  const [newTaskAssigneeUid, setNewTaskAssigneeUid] = useState('');
  const [newTaskPriority, setNewTaskPriority] = useState<TaskPriority>('medium');
  const [newTaskDueDate, setNewTaskDueDate] = useState(() =>
    new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)
  );
  const [newTaskDueTime, setNewTaskDueTime] = useState('11:00');
  const [creatingTask, setCreatingTask] = useState(false);
  const [taskFormError, setTaskFormError] = useState<string | null>(null);

  const scopedStudents = useMemo(() => {
    if (!activeCenterId || activeCenterId === 'all') return students;
    return students.filter((s) => (s.centerId || campusToCenterId(s.campus)) === activeCenterId);
  }, [students, activeCenterId]);

  const myTeamCounselors = useMemo(() => {
    const active = staffDirectory.filter((m) => m.status === 'active');
    if (currentUserRole === 'lead') {
      return active.filter((m) => m.role === 'counselor' && m.teamLeadUid === currentUserUid);
    }
    return active.filter((m) => m.role === 'counselor' || m.role === 'lead');
  }, [staffDirectory, currentUserRole, currentUserUid]);

  const selectedTaskStudent = useMemo(
    () =>
      scopedStudents.find((s) => s.id === newTaskStudentId) ?? scopedStudents[0] ?? null,
    [scopedStudents, newTaskStudentId]
  );

  const selectedStudentCenterId = selectedTaskStudent
    ? selectedTaskStudent.centerId || campusToCenterId(selectedTaskStudent.campus)
    : '';

  const eligibleTaskAssignees = useMemo(() => {
    if (currentUserRole === 'lead') {
      return myTeamCounselors.filter(
        (m) => !selectedStudentCenterId || m.centerIds.includes(selectedStudentCenterId)
      );
    }
    return staffDirectory.filter(
      (m) =>
        m.status === 'active' &&
        (m.role === 'counselor' || m.role === 'lead') &&
        (!selectedStudentCenterId || m.centerIds.includes(selectedStudentCenterId))
    );
  }, [currentUserRole, myTeamCounselors, staffDirectory, selectedStudentCenterId]);

  const taskStats = useMemo(() => {
    const base = tasks.filter((t) =>
      !activeCenterId || activeCenterId === 'all' ? true : t.centerId === activeCenterId
    );
    const todayIso = new Date().toISOString().slice(0, 10);
    const threeDaysIso = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    return {
      total: base.length,
      pending: base.filter((t) => t.status === 'pending' || t.status === 'in_progress').length,
      completed: base.filter((t) => t.status === 'completed').length,
      overdue: base.filter((t) => t.status === 'overdue').length,
      upcomingSoon: base.filter(
        (t) =>
          t.status !== 'completed' &&
          t.status !== 'overdue' &&
          t.dueDate >= todayIso &&
          t.dueDate <= threeDaysIso
      ).length,
    };
  }, [tasks, activeCenterId]);

  const handleCreateRadarTask = async (e: FormEvent) => {
    e.preventDefault();
    if (!onCreateTask || !selectedTaskStudent) return;
    const targetUid =
      (newTaskAssigneeUid && eligibleTaskAssignees.some((m) => m.uid === newTaskAssigneeUid)
        ? newTaskAssigneeUid
        : eligibleTaskAssignees[0]?.uid) ?? '';
    if (!newTaskTitle.trim() || !newTaskDueDate.trim()) {
      setTaskFormError('Task title and due date are required.');
      return;
    }
    if (!targetUid) {
      setTaskFormError(
        currentUserRole === 'lead'
          ? 'No reporting counselors belong to your team for this lead’s center.'
          : 'Select an eligible active counselor.'
      );
      return;
    }
    setCreatingTask(true);
    setTaskFormError(null);
    try {
      await onCreateTask({
        title: newTaskTitle.trim(),
        description: newTaskDescription.trim() || undefined,
        studentId: selectedTaskStudent.id,
        centerId: selectedStudentCenterId || undefined,
        assignedToUid: targetUid,
        priority: newTaskPriority,
        dueDate: newTaskDueDate.trim(),
        dueTime: newTaskDueTime.trim() || undefined,
      });
      setNewTaskTitle('');
      setNewTaskDescription('');
      setShowCreateTaskForm(false);
    } catch (err) {
      setTaskFormError(err instanceof Error ? err.message : 'Unable to create task.');
    } finally {
      setCreatingTask(false);
    }
  };

  const scopedCalls = useMemo(() => {
    if (!activeCenterId || activeCenterId === 'all') return calls;
    return calls.filter((c) => (c.centerId || campusToCenterId(c.campus)) === activeCenterId);
  }, [calls, activeCenterId]);

  const scopedTasks = useMemo(() => {
    return tasks.filter((t) => {
      if (activeCenterId && activeCenterId !== 'all' && t.centerId !== activeCenterId) return false;
      if (taskCenterFilter !== 'all' && t.centerId !== taskCenterFilter) return false;
      if (taskCounselorFilter !== 'all' && t.assignedToUid !== taskCounselorFilter) return false;
      if (taskPriorityFilter !== 'all' && t.priority !== taskPriorityFilter) return false;
      if (taskStatusFilter !== 'all' && t.status !== taskStatusFilter) return false;
      if (taskDueFilter && t.dueDate !== taskDueFilter) return false;
      return true;
    });
  }, [
    tasks,
    activeCenterId,
    taskCenterFilter,
    taskCounselorFilter,
    taskPriorityFilter,
    taskStatusFilter,
    taskDueFilter,
  ]);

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

    for (const call of scopedCalls) {
      const student = scopedStudents.find((s) => s.id === call.studentId);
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
  }, [scopedCalls, scopedStudents]);

  const atRiskStudents = useMemo(
    () => scopedStudents.filter((st) => st.atRiskFlag),
    [scopedStudents]
  );

  const counselorStats = useMemo(() => {
    const baseProfiles: CounselorProfile[] = useOfflineDemo
      ? counselors
      : staffDirectory
          .filter((m) => m.status === 'active' && (m.role === 'counselor' || m.role === 'lead'))
          .map((m) => {
            const firstCenterId = m.centerIds[0];
            const centerName =
              centers.find((c) => c.id === firstCenterId)?.name ?? 'Center';
            return {
              name: m.name,
              initials: computeUserInitials(m.name),
              role: m.role === 'lead' ? 'Team Lead' : 'Admissions Counselor',
              campus: centerName,
              avatarBg:
                'bg-[var(--bg-secondary)] text-[var(--text-primary)] border border-[var(--border-primary)]',
            };
          });

    const knownNames = new Set(baseProfiles.map((c) => c.name));
    const extraNames = Array.from(
      new Set(scopedCalls.map((c) => c.counselorName).filter((n) => n && !knownNames.has(n)))
    );
    const allProfiles: CounselorProfile[] = [
      ...baseProfiles,
      ...extraNames.map((name) => {
        const matchingCall = scopedCalls.find((c) => c.counselorName === name);
        return {
          name,
          initials: computeUserInitials(name),
          role: 'Admissions Counselor',
          campus: matchingCall?.campus ?? 'Center',
          avatarBg:
            'bg-[var(--bg-secondary)] text-[var(--text-primary)] border border-[var(--border-primary)]',
        };
      }),
    ];

    return allProfiles.map((c) => {
      const myCalls = scopedCalls.filter((call) => call.counselorName === c.name);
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
  }, [useOfflineDemo, counselors, staffDirectory, centers, scopedCalls]);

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

      {/* Team Lead / Task Delegation Summary Strip */}
      {(currentUserRole === 'lead' || tasks.length > 0 || canAssignTasks) && (
        <section className="ciq-card p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-[var(--text-primary)] shrink-0" />
              <h2 className="font-mono text-[14px] font-bold text-[var(--text-primary)]">
                {currentUserRole === 'lead' ? 'Team Lead Overview & Task SLA' : 'Task Delegation Overview'}
              </h2>
            </div>
            {currentUserRole === 'lead' && (
              <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                {myTeamCounselors.length} Reporting{' '}
                {myTeamCounselors.length === 1 ? 'Counselor' : 'Counselors'}
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
            {currentUserRole === 'lead' && (
              <div className="p-3 rounded-[8px] border border-[var(--border-primary)] bg-[var(--bg-elevated)]">
                <div className="font-mono text-[10px] text-[var(--text-muted)] uppercase">My Counselors</div>
                <div className="font-mono text-lg font-bold text-[var(--text-primary)] mt-0.5">
                  {myTeamCounselors.length}
                </div>
              </div>
            )}
            <div className="p-3 rounded-[8px] border border-[var(--border-primary)] bg-[var(--bg-elevated)]">
              <div className="font-mono text-[10px] text-[var(--text-muted)] uppercase">Total Tasks</div>
              <div className="font-mono text-lg font-bold text-[var(--text-primary)] mt-0.5">
                {taskStats.total}
              </div>
            </div>
            <div className="p-3 rounded-[8px] border border-[var(--border-primary)] bg-[var(--bg-elevated)]">
              <div className="font-mono text-[10px] text-[var(--text-muted)] uppercase">Pending / Active</div>
              <div className="font-mono text-lg font-bold text-[var(--text-primary)] mt-0.5">
                {taskStats.pending}
              </div>
            </div>
            <div className="p-3 rounded-[8px] border border-[var(--border-primary)] bg-[var(--bg-elevated)]">
              <div className="font-mono text-[10px] text-[var(--text-muted)] uppercase">Completed</div>
              <div
                className="font-mono text-lg font-bold mt-0.5"
                style={{ color: 'var(--status-success-text)' }}
              >
                {taskStats.completed}
              </div>
            </div>
            <div className="p-3 rounded-[8px] border border-[var(--border-primary)] bg-[var(--bg-elevated)]">
              <div className="font-mono text-[10px] text-[var(--text-muted)] uppercase">Overdue</div>
              <div
                className="font-mono text-lg font-bold mt-0.5"
                style={{ color: taskStats.overdue > 0 ? 'var(--status-danger-text)' : 'var(--text-primary)' }}
              >
                {taskStats.overdue}
              </div>
            </div>
            <div className="p-3 rounded-[8px] border border-[var(--border-primary)] bg-[var(--bg-elevated)]">
              <div className="font-mono text-[10px] text-[var(--text-muted)] uppercase">Due &le; 3 Days</div>
              <div className="font-mono text-lg font-bold text-[var(--text-primary)] mt-0.5">
                {taskStats.upcomingSoon}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Assigned Counselor Tasks Board with Multi-Filter */}
      <section className="ciq-card overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-[var(--border-primary)] flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <ListTodo className="w-4 h-4 text-[var(--text-primary)] shrink-0" />
            <div>
              <h2 className="font-mono text-[15px] font-bold text-[var(--text-primary)]">
                {currentUserRole === 'counselor' ? 'My Assigned Tasks' : 'Counselor Task Queue'} ({scopedTasks.length})
              </h2>
              <p className="text-[12px] text-[var(--text-secondary)]">
                {currentUserRole === 'lead'
                  ? 'Assign and monitor tasks for counselors reporting directly to your team.'
                  : 'Filter assigned follow-ups and admission tasks by center, counselor, priority, status, and due date.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canAssignTasks && onCreateTask && (
              <button
                type="button"
                onClick={() => {
                  setTaskFormError(null);
                  setShowCreateTaskForm((v) => !v);
                }}
                className={`${showCreateTaskForm ? 'ciq-btn-secondary' : 'ciq-btn-primary'} !min-h-[32px] !px-3 !text-[11px]`}
              >
                {showCreateTaskForm ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                {showCreateTaskForm ? 'Close' : 'Assign Task'}
              </button>
            )}
            {centers.length > 0 && (
              <select
                aria-label="Filter tasks by center"
                value={taskCenterFilter}
                onChange={(e) => setTaskCenterFilter(e.target.value)}
                className="ciq-select !h-8 !text-[11px]"
              >
                <option value="all">All Centers</option>
                {centers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}

            {(currentUserRole === 'lead' ? myTeamCounselors : staffDirectory).length > 0 && (
              <select
                aria-label="Filter tasks by counselor"
                value={taskCounselorFilter}
                onChange={(e) => setTaskCounselorFilter(e.target.value)}
                className="ciq-select !h-8 !text-[11px]"
              >
                <option value="all">
                  {currentUserRole === 'lead' ? 'All Team Counselors' : 'All Staff'}
                </option>
                {(currentUserRole === 'lead' ? myTeamCounselors : staffDirectory).map((m) => (
                  <option key={m.uid} value={m.uid}>
                    {m.name}
                  </option>
                ))}
              </select>
            )}

            <select
              aria-label="Filter tasks by priority"
              value={taskPriorityFilter}
              onChange={(e) => setTaskPriorityFilter(e.target.value as 'all' | TaskPriority)}
              className="ciq-select !h-8 !text-[11px]"
            >
              <option value="all">All Priorities</option>
              <option value="urgent">Urgent</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>

            <select
              aria-label="Filter tasks by status"
              value={taskStatusFilter}
              onChange={(e) => setTaskStatusFilter(e.target.value as 'all' | TaskStatus)}
              className="ciq-select !h-8 !text-[11px]"
            >
              <option value="all">All Statuses</option>
              <option value="overdue">Overdue</option>
              <option value="pending">Pending</option>
              <option value="in_progress">In Progress</option>
              <option value="completed">Completed</option>
            </select>

            <input
              type="date"
              aria-label="Filter tasks by due date"
              value={taskDueFilter}
              onChange={(e) => setTaskDueFilter(e.target.value)}
              className="ciq-input !h-8 !text-[11px] w-auto"
            />
          </div>
        </div>

        {showCreateTaskForm && canAssignTasks && onCreateTask && (
          <form
            onSubmit={(e) => void handleCreateRadarTask(e)}
            className="p-4 sm:p-5 border-b border-[var(--border-primary)] bg-[var(--bg-elevated)] space-y-3"
          >
            {staffLoading && (
              <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Loading active team counselors...</span>
              </div>
            )}
            {staffError && (
              <div
                className="p-2.5 rounded-[8px] border text-xs"
                style={{
                  backgroundColor: 'var(--status-danger-bg)',
                  borderColor: 'var(--status-danger-border)',
                  color: 'var(--status-danger-text)',
                }}
              >
                {staffError}
              </div>
            )}
            {taskFormError && (
              <div
                className="p-2.5 rounded-[8px] border text-xs"
                style={{
                  backgroundColor: 'var(--status-danger-bg)',
                  borderColor: 'var(--status-danger-border)',
                  color: 'var(--status-danger-text)',
                }}
              >
                {taskFormError}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <div>
                <label className="block font-mono text-[11px] font-bold text-[var(--text-secondary)] mb-1">
                  Student / Lead *
                </label>
                <select
                  value={selectedTaskStudent?.id ?? ''}
                  onChange={(e) => setNewTaskStudentId(e.target.value)}
                  className="ciq-select w-full"
                >
                  {scopedStudents.length === 0 ? (
                    <option value="">No leads available in center</option>
                  ) : (
                    scopedStudents.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.campus})
                      </option>
                    ))
                  )}
                </select>
              </div>
              <div>
                <label className="block font-mono text-[11px] font-bold text-[var(--text-secondary)] mb-1">
                  {currentUserRole === 'lead' ? 'Team Counselor *' : 'Assign Staff *'}
                </label>
                <select
                  value={
                    newTaskAssigneeUid && eligibleTaskAssignees.some((m) => m.uid === newTaskAssigneeUid)
                      ? newTaskAssigneeUid
                      : eligibleTaskAssignees[0]?.uid ?? ''
                  }
                  disabled={eligibleTaskAssignees.length === 0}
                  onChange={(e) => setNewTaskAssigneeUid(e.target.value)}
                  className="ciq-select w-full"
                >
                  {eligibleTaskAssignees.length === 0 ? (
                    <option value="">
                      {currentUserRole === 'lead'
                        ? 'No reporting counselors assigned to your team'
                        : 'No active staff available in center'}
                    </option>
                  ) : (
                    eligibleTaskAssignees.map((m) => (
                      <option key={m.uid} value={m.uid}>
                        {m.name} — {m.role === 'lead' ? 'Team Lead' : 'Counselor'}
                      </option>
                    ))
                  )}
                </select>
              </div>
              <div>
                <label className="block font-mono text-[11px] font-bold text-[var(--text-secondary)] mb-1">
                  Priority
                </label>
                <select
                  value={newTaskPriority}
                  onChange={(e) => setNewTaskPriority(e.target.value as TaskPriority)}
                  className="ciq-select w-full"
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block font-mono text-[11px] font-bold text-[var(--text-secondary)] mb-1">
                  Task Title *
                </label>
                <input
                  type="text"
                  required
                  value={newTaskTitle}
                  onChange={(e) => setNewTaskTitle(e.target.value)}
                  placeholder="e.g., Follow up on scholarship application docs"
                  className="ciq-input w-full"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-mono text-[11px] font-bold text-[var(--text-secondary)] mb-1">
                    Due Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={newTaskDueDate}
                    onChange={(e) => setNewTaskDueDate(e.target.value)}
                    className="ciq-input w-full"
                  />
                </div>
                <div>
                  <label className="block font-mono text-[11px] font-bold text-[var(--text-secondary)] mb-1">
                    Due Time
                  </label>
                  <input
                    type="time"
                    value={newTaskDueTime}
                    onChange={(e) => setNewTaskDueTime(e.target.value)}
                    className="ciq-input w-full"
                  />
                </div>
              </div>
              <div className="sm:col-span-2 lg:col-span-3">
                <label className="block font-mono text-[11px] font-bold text-[var(--text-secondary)] mb-1">
                  Description / Instructions
                </label>
                <input
                  type="text"
                  value={newTaskDescription}
                  onChange={(e) => setNewTaskDescription(e.target.value)}
                  placeholder="Optional counselor instructions..."
                  className="ciq-input w-full"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="submit"
                disabled={creatingTask || eligibleTaskAssignees.length === 0 || !selectedTaskStudent}
                className="ciq-btn-primary !min-h-[34px] !px-4 !text-xs"
              >
                {creatingTask && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Create &amp; Assign Task
              </button>
            </div>
          </form>
        )}

        {scopedTasks.length === 0 ? (
          <div className="p-8 text-center text-[13px] text-[var(--text-secondary)]">
            No tasks match the active filters. Assign tasks inside any Student Profile dossier.
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-primary)]">
            {scopedTasks.map((task) => {
              const canEdit =
                canAssignTasks || (canManageTasks && task.assignedToUid === currentUserUid);
              const centerLabel =
                centers.find((c) => c.id === task.centerId)?.name ?? task.centerId;
              const isDone = task.status === 'completed';

              return (
                <div
                  key={task.id}
                  className="px-4 sm:px-6 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenStudentDossier(task.studentId)}
                        className={`text-[13px] font-semibold hover:underline text-left ${
                          isDone ? 'line-through text-[var(--text-muted)]' : 'text-[var(--text-primary)]'
                        }`}
                      >
                        {task.title}
                      </button>
                      <span className="font-mono text-[10px] uppercase px-1.5 py-0.5 rounded border border-[var(--border-primary)] bg-[var(--bg-secondary)]">
                        {task.priority}
                      </span>
                      <span
                        className="font-mono text-[10px] uppercase px-1.5 py-0.5 rounded border"
                        style={
                          task.status === 'overdue'
                            ? {
                                backgroundColor: 'var(--status-danger-bg)',
                                borderColor: 'var(--status-danger-border)',
                                color: 'var(--status-danger-text)',
                              }
                            : task.status === 'completed'
                              ? {
                                  backgroundColor: 'var(--status-success-bg)',
                                  borderColor: 'var(--status-success-border)',
                                  color: 'var(--status-success-text)',
                                }
                              : {
                                  backgroundColor: 'var(--bg-secondary)',
                                  borderColor: 'var(--border-primary)',
                                  color: 'var(--text-secondary)',
                                }
                        }
                      >
                        {task.status.replace('_', ' ')}
                      </span>
                    </div>
                    <div className="font-mono text-[11px] text-[var(--text-muted)] flex flex-wrap gap-x-3 gap-y-0.5">
                      <span>Student: {task.studentName}</span>
                      <span>Center: {centerLabel}</span>
                      <span>Assignee: {task.assignedToName}</span>
                      <span>
                        Due: {task.dueDate}
                        {task.dueTime ? ` ${task.dueTime}` : ''}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {onUpdateTask && canEdit && (
                      <select
                        aria-label={`Update status for ${task.title}`}
                        disabled={busyTaskId === task.id}
                        value={task.status}
                        onChange={async (e) => {
                          setBusyTaskId(task.id);
                          try {
                            await onUpdateTask(task.id, { status: e.target.value as TaskStatus });
                          } finally {
                            setBusyTaskId(null);
                          }
                        }}
                        className="ciq-select !h-8 !py-0 !text-[11px] font-mono w-auto"
                      >
                        <option value="pending">Pending</option>
                        <option value="in_progress">In Progress</option>
                        <option value="completed">Completed</option>
                        {task.status === 'overdue' && <option value="overdue">Overdue</option>}
                      </select>
                    )}
                    {onUpdateTask && canEdit && !isDone && (
                      <button
                        type="button"
                        disabled={busyTaskId === task.id}
                        onClick={async () => {
                          setBusyTaskId(task.id);
                          try {
                            await onUpdateTask(task.id, { status: 'completed' });
                          } finally {
                            setBusyTaskId(null);
                          }
                        }}
                        className="ciq-btn-secondary !min-h-[30px] !px-2.5 !text-[11px]"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Mark Completed
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onOpenStudentDossier(task.studentId)}
                      className="ciq-btn-ghost !min-h-[30px] !px-2.5 !text-[11px]"
                    >
                      Open Lead
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
