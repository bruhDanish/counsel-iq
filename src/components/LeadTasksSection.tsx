import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  ListTodo,
  Loader2,
  Plus,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  CenterRecord,
  StudentProfile,
  TaskPriority,
  TaskRecord,
  TaskStatus,
} from '../types';
import type { PlatformRole } from '../types/admin';
import type { StaffDirectoryMember } from '../services/workspaceApi';

interface LeadTasksSectionProps {
  student: StudentProfile;
  tasks: TaskRecord[];
  centers: CenterRecord[];
  staffDirectory: StaffDirectoryMember[];
  currentUserUid: string;
  currentUserRole: PlatformRole;
  canAssignTasks: boolean;
  canManageTasks: boolean;
  onCreateTask: (input: {
    title: string;
    description?: string;
    studentId: string;
    centerId?: string;
    assignedToUid: string;
    priority: TaskPriority;
    dueDate: string;
    dueTime?: string;
  }) => Promise<void>;
  onUpdateTask: (
    taskId: string,
    patch: {
      status?: TaskStatus;
      assignedToUid?: string;
      priority?: TaskPriority;
      dueDate?: string;
    }
  ) => Promise<void>;
  onDeleteTask?: (taskId: string) => Promise<void>;
}

const PRIORITY_STYLES: Record<TaskPriority, { bg: string; border: string; color: string }> = {
  urgent: {
    bg: 'var(--status-danger-bg)',
    border: 'var(--status-danger-border)',
    color: 'var(--status-danger-text)',
  },
  high: {
    bg: 'var(--status-warning-bg)',
    border: 'var(--status-warning-border)',
    color: 'var(--status-warning-text)',
  },
  medium: {
    bg: 'var(--bg-secondary)',
    border: 'var(--border-primary)',
    color: 'var(--text-primary)',
  },
  low: {
    bg: 'var(--bg-secondary)',
    border: 'var(--border-primary)',
    color: 'var(--text-secondary)',
  },
};

export default function LeadTasksSection({
  student,
  tasks,
  centers,
  staffDirectory,
  currentUserUid,
  currentUserRole,
  canAssignTasks,
  canManageTasks,
  onCreateTask,
  onUpdateTask,
  onDeleteTask,
}: LeadTasksSectionProps) {
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [assignedToUid, setAssignedToUid] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [dueDate, setDueDate] = useState(() => {
    const tomorrow = new Date(Date.now() + 86_400_000);
    return tomorrow.toISOString().slice(0, 10);
  });
  const [dueTime, setDueTime] = useState('11:00');
  const [submitting, setSubmitting] = useState(false);
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const studentCenterId = useMemo(() => {
    if (student.centerId) return student.centerId;
    const match = centers.find(
      (c) => c.name.toLowerCase() === student.campus.trim().toLowerCase()
    );
    return match?.id ?? '';
  }, [student.centerId, student.campus, centers]);

  const eligibleStaff = useMemo(() => {
    const active = staffDirectory.filter((m) => m.status === 'active');
    const centerScoped = studentCenterId
      ? active.filter(
          (m) => m.role === 'super_admin' || m.centerIds.includes(studentCenterId)
        )
      : active;

    if (currentUserRole === 'lead') {
      return centerScoped.filter(
        (m) => m.role === 'counselor' && m.teamLeadUid === currentUserUid
      );
    }

    return centerScoped.filter((m) => m.role === 'counselor' || m.role === 'lead');
  }, [staffDirectory, studentCenterId, currentUserRole, currentUserUid]);

  const studentTasks = useMemo(
    () =>
      tasks
        .filter((t) => t.studentId === student.id)
        .sort((a, b) => {
          const rank = (s: TaskStatus) =>
            s === 'overdue' ? 0 : s === 'in_progress' ? 1 : s === 'pending' ? 2 : 3;
          const rDiff = rank(a.status) - rank(b.status);
          if (rDiff !== 0) return rDiff;
          return a.dueDate.localeCompare(b.dueDate);
        }),
    [tasks, student.id]
  );

  const effectiveDefaultAssignee =
    (assignedToUid && eligibleStaff.some((s) => s.uid === assignedToUid) ? assignedToUid : '') ||
    eligibleStaff.find((s) => s.uid === student.assignedCounselorUid)?.uid ||
    eligibleStaff.find((s) => s.name === student.assignedCounselor)?.uid ||
    eligibleStaff[0]?.uid ||
    '';

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !dueDate.trim()) {
      setErrorMsg('Task title and due date are required.');
      return;
    }
    if (!effectiveDefaultAssignee) {
      setErrorMsg('Select a counselor or staff member to assign this task.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    try {
      await onCreateTask({
        title: title.trim(),
        description: description.trim() || undefined,
        studentId: student.id,
        centerId: studentCenterId || undefined,
        assignedToUid: effectiveDefaultAssignee,
        priority,
        dueDate: dueDate.trim(),
        dueTime: dueTime.trim() || undefined,
      });
      setTitle('');
      setDescription('');
      setPriority('medium');
      setShowCreateForm(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to assign task.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusChange = async (task: TaskRecord, status: TaskStatus) => {
    setBusyTaskId(task.id);
    setErrorMsg(null);
    try {
      await onUpdateTask(task.id, { status });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update task status.');
    } finally {
      setBusyTaskId(null);
    }
  };

  const handleReassign = async (task: TaskRecord, nextUid: string) => {
    if (!nextUid || nextUid === task.assignedToUid) return;
    setBusyTaskId(task.id);
    setErrorMsg(null);
    try {
      await onUpdateTask(task.id, { assignedToUid: nextUid });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to reassign task.');
    } finally {
      setBusyTaskId(null);
    }
  };

  const handleDelete = async (taskId: string) => {
    if (!onDeleteTask) return;
    setBusyTaskId(taskId);
    setErrorMsg(null);
    try {
      await onDeleteTask(taskId);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to delete task.');
    } finally {
      setBusyTaskId(null);
    }
  };

  const canModifyTask = (task: TaskRecord) => {
    if (currentUserRole === 'viewer') return false;
    if (canAssignTasks) return true;
    return canManageTasks && task.assignedToUid === currentUserUid;
  };

  return (
    <div className="p-4 sm:p-6 border-b border-[var(--border-primary)] space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <ListTodo className="w-4 h-4 text-[var(--text-primary)] shrink-0" />
          <h3 className="font-mono text-[14px] font-bold text-[var(--text-primary)]">
            Assigned Tasks &amp; Follow-Ups ({studentTasks.length})
          </h3>
        </div>

        {canAssignTasks && (
          <button
            type="button"
            onClick={() => {
              setErrorMsg(null);
              setShowCreateForm((v) => !v);
            }}
            className={`${showCreateForm ? 'ciq-btn-secondary' : 'ciq-btn-primary'} !min-h-[32px] !px-3 !text-[11px]`}
          >
            {showCreateForm ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            {showCreateForm ? 'Cancel' : 'Assign Task'}
          </button>
        )}
      </div>

      {errorMsg && (
        <div
          className="px-3 py-2 rounded-[8px] border text-[12px]"
          style={{
            backgroundColor: 'var(--status-danger-bg)',
            borderColor: 'var(--status-danger-border)',
            color: 'var(--status-danger-text)',
          }}
        >
          {errorMsg}
        </div>
      )}

      {showCreateForm && canAssignTasks && (
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="p-4 rounded-[8px] border border-[var(--border-primary)] bg-[var(--bg-elevated)] space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="sm:col-span-2">
              <label
                htmlFor="lead-task-title"
                className="block font-mono text-[11px] font-bold text-[var(--text-secondary)] mb-1"
              >
                Task Title *
              </label>
              <input
                id="lead-task-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Verify CUET & Class XII marksheet before round close"
                className="ciq-input w-full"
              />
            </div>

            <div>
              <label
                htmlFor="lead-task-assignee"
                className="block font-mono text-[11px] font-bold text-[var(--text-secondary)] mb-1"
              >
                Assign Counselor *
              </label>
              <select
                id="lead-task-assignee"
                value={effectiveDefaultAssignee}
                disabled={eligibleStaff.length === 0}
                onChange={(e) => setAssignedToUid(e.target.value)}
                className="ciq-select w-full"
              >
                {eligibleStaff.length === 0 ? (
                  <option value="">
                    {currentUserRole === 'lead'
                      ? 'No reporting counselors assigned to your team'
                      : 'No active counselors available in this center'}
                  </option>
                ) : (
                  eligibleStaff.map((staff) => (
                    <option key={staff.uid} value={staff.uid}>
                      {staff.name} ({staff.role === 'lead' ? 'Team Lead' : 'Counselor'})
                    </option>
                  ))
                )}
              </select>
              {eligibleStaff.length === 0 && (
                <p className="text-[11px] mt-1" style={{ color: 'var(--status-warning-text)' }}>
                  {currentUserRole === 'lead'
                    ? 'Ask an Admin to assign active counselors under your Team Lead account in Admin → Team Hierarchy.'
                    : 'No active counselors belong to this student’s center.'}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="lead-task-priority"
                className="block font-mono text-[11px] font-bold text-[var(--text-secondary)] mb-1"
              >
                Priority
              </label>
              <select
                id="lead-task-priority"
                value={priority}
                onChange={(e) => setPriority(e.target.value as TaskPriority)}
                className="ciq-select w-full"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label
                htmlFor="lead-task-due-date"
                className="block font-mono text-[11px] font-bold text-[var(--text-secondary)] mb-1"
              >
                Due Date *
              </label>
              <input
                id="lead-task-due-date"
                type="date"
                required
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="ciq-input w-full"
              />
            </div>

            <div>
              <label
                htmlFor="lead-task-due-time"
                className="block font-mono text-[11px] font-bold text-[var(--text-secondary)] mb-1"
              >
                Due Time (IST)
              </label>
              <input
                id="lead-task-due-time"
                type="time"
                value={dueTime}
                onChange={(e) => setDueTime(e.target.value)}
                className="ciq-input w-full"
              />
            </div>

            <div>
              <label
                htmlFor="lead-task-desc"
                className="block font-mono text-[11px] font-bold text-[var(--text-secondary)] mb-1"
              >
                Notes / Instructions
              </label>
              <input
                id="lead-task-desc"
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Context for counselor..."
                className="ciq-input w-full"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="submit"
              disabled={submitting || !effectiveDefaultAssignee}
              className="ciq-btn-primary !min-h-[34px] !px-4 !text-[12px]"
            >
              {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Create &amp; Notify Counselor
            </button>
          </div>
        </form>
      )}

      {studentTasks.length === 0 ? (
        <div className="py-5 px-4 text-center border border-dashed border-[var(--border-primary)] rounded-[8px] text-[12px] text-[var(--text-secondary)]">
          No tasks assigned for {student.name} yet.
        </div>
      ) : (
        <div className="space-y-2.5">
          {studentTasks.map((task) => {
            const pStyle = PRIORITY_STYLES[task.priority] ?? PRIORITY_STYLES.medium;
            const isCompleted = task.status === 'completed';
            const isOverdue = task.status === 'overdue';
            const editable = canModifyTask(task);
            const busy = busyTaskId === task.id;

            return (
              <div
                key={task.id}
                className="p-3.5 rounded-[8px] border border-[var(--border-primary)] bg-[var(--bg-elevated)] flex flex-col md:flex-row md:items-center md:justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`text-[13px] font-semibold [overflow-wrap:anywhere] ${
                        isCompleted ? 'line-through text-[var(--text-muted)]' : 'text-[var(--text-primary)]'
                      }`}
                    >
                      {task.title}
                    </span>
                    <span
                      className="font-mono text-[10px] font-bold uppercase px-1.5 py-0.5 rounded border"
                      style={{
                        backgroundColor: pStyle.bg,
                        borderColor: pStyle.border,
                        color: pStyle.color,
                      }}
                    >
                      {task.priority}
                    </span>
                    {isOverdue && (
                      <span
                        className="font-mono text-[10px] font-bold uppercase px-1.5 py-0.5 rounded border inline-flex items-center gap-1"
                        style={{
                          backgroundColor: 'var(--status-danger-bg)',
                          borderColor: 'var(--status-danger-border)',
                          color: 'var(--status-danger-text)',
                        }}
                      >
                        <AlertTriangle className="w-3 h-3" />
                        Overdue
                      </span>
                    )}
                    {isCompleted && (
                      <span
                        className="font-mono text-[10px] font-bold uppercase px-1.5 py-0.5 rounded border inline-flex items-center gap-1"
                        style={{
                          backgroundColor: 'var(--status-success-bg)',
                          borderColor: 'var(--status-success-border)',
                          color: 'var(--status-success-text)',
                        }}
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        Completed
                      </span>
                    )}
                  </div>

                  {task.description && (
                    <p className="text-[12px] text-[var(--text-secondary)] [overflow-wrap:anywhere]">
                      {task.description}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11px] text-[var(--text-muted)]">
                    <span className="inline-flex items-center gap-1">
                      <UserCheck className="w-3 h-3" />
                      Assigned to: <strong className="text-[var(--text-primary)]">{task.assignedToName}</strong>
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="w-3 h-3" />
                      Due {task.dueDate}
                      {task.dueTime ? ` at ${task.dueTime}` : ''}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      By {task.createdByName}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {editable && (
                    <select
                      aria-label={`Status for ${task.title}`}
                      disabled={busy}
                      value={task.status}
                      onChange={(e) => void handleStatusChange(task, e.target.value as TaskStatus)}
                      className="ciq-select !h-8 !py-1 !text-[11px] font-mono"
                    >
                      <option value="pending">Pending</option>
                      <option value="in_progress">In Progress</option>
                      <option value="completed">Completed</option>
                      {isOverdue && <option value="overdue">Overdue</option>}
                    </select>
                  )}

                  {canAssignTasks && eligibleStaff.length > 0 && (
                    <select
                      aria-label={`Reassign ${task.title}`}
                      disabled={busy}
                      value={task.assignedToUid}
                      onChange={(e) => void handleReassign(task, e.target.value)}
                      className="ciq-select !h-8 !py-1 !text-[11px] font-mono max-w-[165px]"
                    >
                      {eligibleStaff.map((s) => (
                        <option key={s.uid} value={s.uid}>
                          Reassign: {s.name}
                        </option>
                      ))}
                    </select>
                  )}

                  {editable && !isCompleted && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleStatusChange(task, 'completed')}
                      className="ciq-btn-secondary !min-h-[30px] !px-2.5 !text-[11px]"
                      title="Mark task completed"
                    >
                      {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
                      Done
                    </button>
                  )}

                  {canAssignTasks && onDeleteTask && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDelete(task.id)}
                      className="ciq-btn-ghost !min-h-[30px] !px-2 text-[var(--text-muted)] hover:text-[var(--status-danger-text)]"
                      title="Delete task"
                      aria-label={`Delete task ${task.title}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
