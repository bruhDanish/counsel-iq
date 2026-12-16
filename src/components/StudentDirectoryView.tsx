import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Loader2,
  PhoneCall,
  Plus,
  RefreshCw,
  Search,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  APPROVED_CAMPUSES,
  campusToCenterId,
  type CallRecord,
  type Campus,
  type CenterRecord,
  type CounselorProfile,
  type LeadTemperature,
  type StudentProfile,
  type TaskPriority,
  type TaskRecord,
  type TaskStatus,
  type UnifiedFollowupPlan,
} from '../types';
import type { PlatformRole } from '../types/admin';
import type { StaffDirectoryMember } from '../services/workspaceApi';
import { generateUnifiedFollowupPlan } from '../services/api';
import LeadTasksSection from './LeadTasksSection';

interface StudentDirectoryViewProps {
  students: StudentProfile[];
  calls: CallRecord[];
  counselors: CounselorProfile[];
  centers?: CenterRecord[];
  activeCenterId?: string;
  tasks?: TaskRecord[];
  staffDirectory?: StaffDirectoryMember[];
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
      dueDate?: string;
    }
  ) => Promise<void>;
  onDeleteTask?: (taskId: string) => Promise<void>;
  selectedStudentId: string;
  onSelectStudent: (studentId: string) => void;
  onAddStudent: (student: Omit<StudentProfile, 'id'>) => void;
  onStartLiveCallForStudent: (studentId: string) => void;
  onToggleCommitmentStatus: (callId: string, commitmentId: string) => void;
  deepLinkCallId?: string | null;
  deepLinkSeq?: number;
  highlightTerm?: string | null;
}

function getStudentCategory(student: StudentProfile, callCount: number): 'existing' | 'lead' {
  if (student.profileCategory) return student.profileCategory;
  return callCount > 0 ? 'existing' : 'lead';
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function StudentDirectoryView({
  students,
  calls,
  counselors,
  centers,
  activeCenterId,
  tasks = [],
  staffDirectory = [],
  currentUserUid = '',
  currentUserRole = 'counselor',
  canAssignTasks = false,
  canManageTasks = true,
  onCreateTask,
  onUpdateTask,
  onDeleteTask,
  selectedStudentId,
  onSelectStudent,
  onAddStudent,
  onStartLiveCallForStudent,
  onToggleCommitmentStatus,
  deepLinkCallId,
  deepLinkSeq,
  highlightTerm,
}: StudentDirectoryViewProps) {
  const availableCenters = useMemo(() => {
    if (centers && centers.length > 0) {
      return centers.filter((c) => c.status === 'active');
    }
    return APPROVED_CAMPUSES.map((name) => ({
      id: campusToCenterId(name),
      name,
    }));
  }, [centers]);

  const [searchQuery, setSearchQuery] = useState('');
  const [tempFilter, setTempFilter] = useState<'All' | LeadTemperature>('All');
  const [campusFilter, setCampusFilter] = useState<'All' | Campus>('All');
  const [expandedCallId, setExpandedCallId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    if (!deepLinkSeq || !deepLinkCallId) return;
    setExpandedCallId(deepLinkCallId);
    const timer = window.setTimeout(() => {
      const el = document.getElementById(`call-record-${deepLinkCallId}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [deepLinkCallId, deepLinkSeq]);

  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [formCategory, setFormCategory] = useState<'lead' | 'existing'>('lead');
  const [formName, setFormName] = useState('');
  const [formParentName, setFormParentName] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formCourse, setFormCourse] = useState('');
  const [formCampus, setFormCampus] = useState<Campus>('Pune');
  const [formCounselor, setFormCounselor] = useState(counselors[0]?.name ?? 'Ananya Sharma');
  const [formLeadStatus, setFormLeadStatus] = useState<LeadTemperature>('Warm');
  const [formLanguage, setFormLanguage] = useState('English');
  const [formNextFollowUp, setFormNextFollowUp] = useState('Tomorrow, 11:00 AM');
  const [formDeadline, setFormDeadline] = useState('');
  const [formBrief, setFormBrief] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const [aiPlanByStudent, setAiPlanByStudent] = useState<Record<string, UnifiedFollowupPlan>>({});
  const [isGeneratingPlan, setIsGeneratingPlan] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);

  const callCountByStudent = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of calls) {
      map.set(c.studentId, (map.get(c.studentId) ?? 0) + 1);
    }
    return map;
  }, [calls]);

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return students.filter((st) => {
      if (
        activeCenterId &&
        activeCenterId !== 'all' &&
        (st.centerId || campusToCenterId(st.campus)) !== activeCenterId
      ) {
        return false;
      }
      if (tempFilter !== 'All' && st.leadStatus !== tempFilter) return false;
      if (campusFilter !== 'All' && st.campus !== campusFilter) return false;
      if (!q) return true;
      return (
        st.name.toLowerCase().includes(q) ||
        st.preferredCourse.toLowerCase().includes(q) ||
        st.parentName.toLowerCase().includes(q) ||
        st.assignedCounselor.toLowerCase().includes(q) ||
        st.campus.toLowerCase().includes(q)
      );
    });
  }, [students, searchQuery, tempFilter, campusFilter, activeCenterId]);

  const { newLeads, existingStudents } = useMemo(() => {
    const leads: StudentProfile[] = [];
    const existing: StudentProfile[] = [];
    for (const st of filteredStudents) {
      const cat = getStudentCategory(st, callCountByStudent.get(st.id) ?? 0);
      if (cat === 'lead') leads.push(st);
      else existing.push(st);
    }
    return { newLeads: leads, existingStudents: existing };
  }, [filteredStudents, callCountByStudent]);

  const openAddModal = (defaultCategory: 'lead' | 'existing') => {
    setFormCategory(defaultCategory);
    setFormError(null);
    const preferredCenter =
      (activeCenterId && activeCenterId !== 'all'
        ? availableCenters.find((c) => c.id === activeCenterId)
        : undefined) ?? availableCenters[0];
    if (preferredCenter) {
      setFormCampus(preferredCenter.name);
    }
    setIsAddModalOpen(true);
  };

  const resetForm = () => {
    setFormName('');
    setFormParentName('');
    setFormPhone('');
    setFormEmail('');
    setFormCourse('');
    const defaultCenter =
      (activeCenterId && activeCenterId !== 'all'
        ? availableCenters.find((c) => c.id === activeCenterId)
        : undefined) ?? availableCenters[0];
    setFormCampus(defaultCenter?.name ?? 'Pune');
    setFormCounselor(counselors[0]?.name ?? 'Ananya Sharma');
    setFormLeadStatus('Warm');
    setFormLanguage('English');
    setFormNextFollowUp('Tomorrow, 11:00 AM');
    setFormDeadline('');
    setFormBrief('');
    setFormError(null);
  };

  const handleCreateStudentSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!formName.trim() || !formCourse.trim()) {
      setFormError('Student name and preferred course are required.');
      return;
    }

    const matchedCenter = availableCenters.find(
      (c) => c.name.toLowerCase() === formCampus.trim().toLowerCase()
    );

    onAddStudent({
      profileCategory: formCategory,
      name: formName.trim(),
      parentName: formParentName.trim() || 'Not specified',
      phone: formPhone.trim() || '+91 —',
      email: formEmail.trim() || '—',
      preferredCourse: formCourse.trim(),
      campus: formCampus,
      centerId: matchedCenter?.id ?? campusToCenterId(formCampus),
      assignedCounselor: formCounselor,
      leadStatus: formLeadStatus,
      leadRationale:
        formCategory === 'lead'
          ? 'Newly added enquiry/lead awaiting initial counseling discovery.'
          : 'Existing student profile added to admissions workspace.',
      preferredLanguage: formLanguage.trim() || 'English',
      studentSentiment: 'Neutral',
      parentSentiment: formParentName.trim() ? 'Neutral' : 'Not Present',
      preCallBrief:
        formBrief.trim() ||
        `${formCategory === 'lead' ? 'New enquiry' : 'Existing student'} interested in ${formCourse.trim()} at ${formCampus} campus.`,
      doNotPitch: [],
      nextFollowUp: formNextFollowUp.trim() || 'Tomorrow, 11:00 AM',
      ...(formDeadline.trim() ? { applicationDeadline: formDeadline.trim() } : {}),
      atRiskFlag: false,
      atRiskReason: '',
    });

    resetForm();
    setIsAddModalOpen(false);
  };

  const activeStudent =
    students.find((s) => s.id === selectedStudentId) ?? filteredStudents[0] ?? students[0];

  const studentCalls = useMemo(
    () =>
      calls
        .filter((c) => c.studentId === activeStudent?.id)
        .sort((a, b) => b.date.localeCompare(a.date)),
    [calls, activeStudent]
  );

  const activePlan = activeStudent ? aiPlanByStudent[activeStudent.id] : undefined;

  const handleSynthesizeBrief = async () => {
    if (!activeStudent) return;
    setIsGeneratingPlan(true);
    setPlanError(null);
    try {
      const plan = await generateUnifiedFollowupPlan({
        student: activeStudent,
        calls: studentCalls,
      });
      setAiPlanByStudent((prev) => ({ ...prev, [activeStudent.id]: plan }));
    } catch (err) {
      setPlanError(err instanceof Error ? err.message : 'Unable to generate unified pre-call brief.');
    } finally {
      setIsGeneratingPlan(false);
    }
  };

  const handleCopy = (text: string, id: string) => {
    navigator.clipboard.writeText(text).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1600);
  };

  const getStatusStyle = (status: LeadTemperature) => {
    if (status === 'Hot') return { color: 'var(--status-success-text)' };
    if (status === 'Warm') return { color: 'var(--status-warning-text)' };
    return { color: 'var(--text-secondary)' };
  };

  return (
    <div className="space-y-6">
      {/* Filter & Search Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 sm:gap-4">
        <div className="relative w-full lg:flex-1 lg:max-w-md min-w-0">
          <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search student, parent, course, or counselor..."
            className="ciq-input w-full pl-9"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 min-w-0">
          <div className="ciq-segment w-full sm:w-auto grid grid-cols-4 sm:inline-flex">
            {(['All', 'Hot', 'Warm', 'Cold'] as const).map((status) => (
              <button
                key={status}
                type="button"
                data-active={tempFilter === status}
                onClick={() => setTempFilter(status)}
                className="ciq-segment-btn"
              >
                {status}
              </button>
            ))}
          </div>

          <select
            value={campusFilter}
            onChange={(e) => setCampusFilter(e.target.value as 'All' | Campus)}
            aria-label="Filter by campus"
            className="ciq-select flex-1 sm:flex-initial min-w-0"
          >
            <option value="All">All Centers</option>
            {availableCenters.map((c) => (
              <option key={c.id} value={c.name}>
                {c.name} Center
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => openAddModal('lead')}
            className="ciq-btn-primary w-full sm:w-auto"
          >
            <Plus className="w-4 h-4 shrink-0" />
            Add Student / Lead
          </button>
        </div>
      </div>

      {/* Add Student / Enquiry Lead Modal */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-3 sm:p-4">
          <div className="ciq-card-elevated w-full max-w-xl max-h-[90dvh] overflow-y-auto">
            <div className="px-4 sm:px-6 py-4 border-b border-[var(--border-primary)] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-[var(--text-primary)]" />
                <h2 className="font-mono text-[15px] font-bold text-[var(--text-primary)]">
                  Add New Student or Enquiry / Lead
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsAddModalOpen(false)}
                aria-label="Close modal"
                className="ciq-btn-ghost !px-2"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateStudentSubmit} className="p-4 sm:p-6 space-y-4">
              <div>
                <span className="block font-mono text-[12px] font-bold text-[var(--text-secondary)] mb-1.5">
                  Section / Record Type
                </span>
                <div className="ciq-segment">
                  <button
                    type="button"
                    data-active={formCategory === 'lead'}
                    onClick={() => setFormCategory('lead')}
                    className="ciq-segment-btn"
                  >
                    New Enquiry / Lead
                  </button>
                  <button
                    type="button"
                    data-active={formCategory === 'existing'}
                    onClick={() => setFormCategory('existing')}
                    className="ciq-segment-btn"
                  >
                    Existing Student
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label htmlFor="add-stu-name" className="block font-mono text-[11px] font-bold text-[var(--text-secondary)] mb-1">
                    Student Name *
                  </label>
                  <input
                    id="add-stu-name"
                    type="text"
                    required
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder="e.g., Ishaan Verma"
                    className="ciq-input w-full"
                  />
                </div>
                <div>
                  <label htmlFor="add-stu-parent" className="block font-mono text-[11px] font-bold text-[var(--text-secondary)] mb-1">
                    Parent / Guardian Name
                  </label>
                  <input
                    id="add-stu-parent"
                    type="text"
                    value={formParentName}
                    onChange={(e) => setFormParentName(e.target.value)}
                    placeholder="e.g., Priya Verma (Mother)"
                    className="ciq-input w-full"
                  />
                </div>
                <div>
                  <label htmlFor="add-stu-phone" className="block font-mono text-[11px] font-bold text-[var(--text-secondary)] mb-1">
                    Phone Number
                  </label>
                  <input
                    id="add-stu-phone"
                    type="text"
                    value={formPhone}
                    onChange={(e) => setFormPhone(e.target.value)}
                    placeholder="+91 98XXX XXXXX"
                    className="ciq-input w-full"
                  />
                </div>
                <div>
                  <label htmlFor="add-stu-email" className="block font-mono text-[11px] font-bold text-[var(--text-secondary)] mb-1">
                    Email Address
                  </label>
                  <input
                    id="add-stu-email"
                    type="email"
                    value={formEmail}
                    onChange={(e) => setFormEmail(e.target.value)}
                    placeholder="student@example.com"
                    className="ciq-input w-full"
                  />
                </div>
                <div>
                  <label htmlFor="add-stu-course" className="block font-mono text-[11px] font-bold text-[var(--text-secondary)] mb-1">
                    Preferred Course *
                  </label>
                  <input
                    id="add-stu-course"
                    type="text"
                    required
                    value={formCourse}
                    onChange={(e) => setFormCourse(e.target.value)}
                    placeholder="e.g., B.Tech AI & Data Science"
                    className="ciq-input w-full"
                  />
                </div>
                <div>
                  <label htmlFor="add-stu-campus" className="block font-mono text-[11px] font-bold text-[var(--text-secondary)] mb-1">
                    Campus
                  </label>
                  <select
                    id="add-stu-campus"
                    value={formCampus}
                    onChange={(e) => setFormCampus(e.target.value as Campus)}
                    className="ciq-select w-full"
                  >
                    {availableCenters.map((c) => (
                      <option key={c.id} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="add-stu-counselor" className="block font-mono text-[11px] font-bold text-[var(--text-secondary)] mb-1">
                    Assigned Counselor
                  </label>
                  <select
                    id="add-stu-counselor"
                    value={formCounselor}
                    onChange={(e) => setFormCounselor(e.target.value)}
                    className="ciq-select w-full"
                  >
                    {counselors.map((c) => (
                      <option key={c.name} value={c.name}>
                        {c.name} ({c.campus})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="add-stu-temp" className="block font-mono text-[11px] font-bold text-[var(--text-secondary)] mb-1">
                    Lead Temperature
                  </label>
                  <select
                    id="add-stu-temp"
                    value={formLeadStatus}
                    onChange={(e) => setFormLeadStatus(e.target.value as LeadTemperature)}
                    className="ciq-select w-full"
                  >
                    <option value="Hot">Hot</option>
                    <option value="Warm">Warm</option>
                    <option value="Cold">Cold</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="add-stu-lang" className="block font-mono text-[11px] font-bold text-[var(--text-secondary)] mb-1">
                    Preferred Language
                  </label>
                  <input
                    id="add-stu-lang"
                    type="text"
                    value={formLanguage}
                    onChange={(e) => setFormLanguage(e.target.value)}
                    placeholder="English / Hinglish"
                    className="ciq-input w-full"
                  />
                </div>
                <div>
                  <label htmlFor="add-stu-followup" className="block font-mono text-[11px] font-bold text-[var(--text-secondary)] mb-1">
                    Next Follow-Up
                  </label>
                  <input
                    id="add-stu-followup"
                    type="text"
                    value={formNextFollowUp}
                    onChange={(e) => setFormNextFollowUp(e.target.value)}
                    placeholder="Tomorrow, 11:00 AM"
                    className="ciq-input w-full"
                  />
                </div>
                <div>
                  <label htmlFor="add-stu-deadline" className="block font-mono text-[11px] font-bold text-[var(--text-secondary)] mb-1">
                    Application Deadline (Optional)
                  </label>
                  <input
                    id="add-stu-deadline"
                    type="date"
                    value={formDeadline}
                    onChange={(e) => setFormDeadline(e.target.value)}
                    className="ciq-input w-full"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="add-stu-brief" className="block font-mono text-[11px] font-bold text-[var(--text-secondary)] mb-1">
                  Enquiry Notes / Pre-Call Brief
                </label>
                <textarea
                  id="add-stu-brief"
                  rows={3}
                  value={formBrief}
                  onChange={(e) => setFormBrief(e.target.value)}
                  placeholder="Key academic background, scholarship eligibility, hostel/budget notes..."
                  className="ciq-input w-full !h-auto py-2.5"
                />
              </div>

              {formError && (
                <div
                  className="px-3 py-2 rounded-[8px] border text-[12px]"
                  style={{
                    backgroundColor: 'var(--status-danger-bg)',
                    borderColor: 'var(--status-danger-border)',
                    color: 'var(--status-danger-text)',
                  }}
                >
                  {formError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[var(--border-primary)]">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="ciq-btn-secondary"
                >
                  Cancel
                </button>
                <button type="submit" className="ciq-btn-primary">
                  <Plus className="w-3.5 h-3.5" />
                  Save {formCategory === 'lead' ? 'New Lead' : 'Existing Student'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Two Sections: New Enquiry / Leads & Existing Students */}
      <div className="space-y-6">
        {(
          [
            {
              key: 'lead' as const,
              title: 'New Enquiry / Leads',
              subtitle: 'Fresh incoming enquiries and prospective students awaiting first call or conversion.',
              icon: UserPlus,
              items: newLeads,
              emptyLabel: 'No new enquiry/leads match the current filters.',
              addLabel: 'Add New Lead',
            },
            {
              key: 'existing' as const,
              title: 'Existing Students',
              subtitle: 'Active students and previously counseled applicants with ongoing dossiers.',
              icon: Users,
              items: existingStudents,
              emptyLabel: 'No existing students match the current filters.',
              addLabel: 'Add Existing Student',
            },
          ] as const
        ).map((section) => {
          const SectionIcon = section.icon;
          return (
            <section key={section.key} className="ciq-card overflow-hidden">
              <div className="px-4 sm:px-5 py-3.5 border-b border-[var(--border-primary)] bg-[var(--bg-elevated)] flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                  <SectionIcon className="w-4 h-4 text-[var(--text-secondary)] shrink-0 mt-0.5 sm:mt-0" />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-mono text-[15px] font-bold text-[var(--text-primary)]">
                        {section.title}
                      </h2>
                      <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-[var(--bg-secondary)] text-[var(--text-primary)] border border-[var(--border-primary)] tabular-nums">
                        {section.items.length}
                      </span>
                    </div>
                    <p className="text-[12px] text-[var(--text-secondary)]">{section.subtitle}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => openAddModal(section.key)}
                  className="ciq-btn-secondary w-full sm:w-auto !min-h-[34px] !px-3"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  {section.addLabel}
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[var(--border-primary)] bg-[var(--bg-elevated)] font-mono text-[11px] font-bold text-[var(--text-secondary)]">
                      <th className="py-3 px-4">Student &amp; Parent</th>
                      <th className="py-3 px-4">Preferred Course</th>
                      <th className="py-3 px-4">Campus</th>
                      <th className="py-3 px-4">Lead Status</th>
                      <th className="py-3 px-4">Sentiment Split</th>
                      <th className="py-3 px-4 text-right">Calls</th>
                      <th className="py-3 px-4 text-right">Next Follow-Up</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-primary)] text-[13px]">
                    {section.items.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-6 text-center text-[var(--text-secondary)]">
                          {section.emptyLabel}
                        </td>
                      </tr>
                    ) : (
                      section.items.map((st) => {
                        const callCount = callCountByStudent.get(st.id) ?? 0;
                        const isSelected = st.id === activeStudent?.id;
                        return (
                          <tr
                            key={st.id}
                            onClick={() => onSelectStudent(st.id)}
                            className={`cursor-pointer transition-colors ${
                              isSelected
                                ? 'bg-[var(--bg-secondary)]'
                                : 'hover:bg-[var(--bg-elevated)]'
                            }`}
                          >
                            <td className="py-3 px-4">
                              <div className="font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                                <span>{st.name}</span>
                                {st.atRiskFlag && (
                                  <AlertTriangle
                                    className="w-3.5 h-3.5 shrink-0"
                                    style={{ color: 'var(--status-danger-text)' }}
                                    aria-label="At-risk student"
                                  />
                                )}
                              </div>
                              <div className="text-[12px] text-[var(--text-secondary)] mt-0.5">
                                {st.parentName}
                              </div>
                            </td>
                            <td className="py-3 px-4 text-[var(--text-primary)]">{st.preferredCourse}</td>
                            <td className="py-3 px-4 text-[var(--text-secondary)]">{st.campus}</td>
                            <td className="py-3 px-4 font-mono text-[12px] font-bold" style={getStatusStyle(st.leadStatus)}>
                              {st.leadStatus}
                            </td>
                            <td className="py-3 px-4 text-[12px] text-[var(--text-secondary)]">
                              Student: {st.studentSentiment} · Parent: {st.parentSentiment}
                            </td>
                            <td className="py-3 px-4 text-right font-mono text-[12px] tabular-nums text-[var(--text-primary)]">
                              {callCount}
                            </td>
                            <td
                              className="py-3 px-4 text-right font-mono text-[12px] tabular-nums"
                              style={
                                st.nextFollowUp.toLowerCase().includes('overdue')
                                  ? { color: 'var(--status-danger-text)', fontWeight: 700 }
                                  : { color: 'var(--text-secondary)' }
                              }
                            >
                              {st.nextFollowUp}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          );
        })}
      </div>

      {/* Selected Student Dossier */}
      {activeStudent && (
        <section className="ciq-card overflow-hidden">
          <div className="px-4 sm:px-6 py-4 border-b border-[var(--border-primary)] flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline gap-2.5">
                <h2 className="font-mono text-[18px] font-bold text-[var(--text-primary)] [overflow-wrap:anywhere]">
                  {activeStudent.name}
                </h2>
                <span className="text-[13px] text-[var(--text-secondary)] [overflow-wrap:anywhere]">
                  {activeStudent.preferredCourse} · {activeStudent.campus} · Assigned to {activeStudent.assignedCounselor}
                </span>
              </div>
              <p className="font-mono text-[11px] text-[var(--text-muted)] mt-1 tabular-nums [overflow-wrap:anywhere]">
                {activeStudent.phone} · {activeStudent.email} · Preferred language: {activeStudent.preferredLanguage}
              </p>
            </div>
            <div className="w-full lg:w-auto flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleSynthesizeBrief}
                disabled={isGeneratingPlan}
                className="ciq-btn-secondary flex-1 sm:flex-initial"
              >
                {isGeneratingPlan ? (
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                ) : (
                  <RefreshCw className="w-4 h-4 shrink-0" />
                )}
                {isGeneratingPlan ? 'Synthesizing...' : 'Refresh Multi-Call Brief'}
              </button>
              <button
                type="button"
                onClick={() => onStartLiveCallForStudent(activeStudent.id)}
                className="ciq-btn-primary flex-1 sm:flex-initial"
              >
                <PhoneCall className="w-4 h-4 shrink-0" />
                Open in Live Co-Pilot
              </button>
            </div>
          </div>

          {activeStudent.atRiskFlag && (
            <div
              className="px-6 py-3 border-b flex items-start gap-2.5 text-[13px]"
              style={{
                backgroundColor: 'var(--status-danger-bg)',
                borderColor: 'var(--status-danger-border)',
                color: 'var(--status-danger-text)',
              }}
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <span className="font-mono text-[12px] font-bold">Active Escalation:</span>{' '}
                {activeStudent.atRiskReason}
              </div>
            </div>
          )}

          {planError && (
            <div
              className="px-6 py-2.5 border-b text-[13px]"
              style={{
                backgroundColor: 'var(--status-danger-bg)',
                borderColor: 'var(--status-danger-border)',
                color: 'var(--status-danger-text)',
              }}
            >
              {planError}
            </div>
          )}

          {/* 30-Second Pre-Call Brief & Next Call Plan */}
          <div className="px-4 sm:px-6 py-5 border-b border-[var(--border-primary)] bg-[var(--bg-elevated)] grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 space-y-2 min-w-0">
              <div className="font-mono text-[12px] font-bold text-[var(--text-primary)]">
                30-Second Pre-Call Context {activePlan ? '· Synthesized across call history' : ''}
              </div>
              <p className="text-[14px] text-[var(--text-primary)] leading-relaxed">
                {activePlan ? activePlan.thirtySecondBrief : activeStudent.preCallBrief}
              </p>
              <div className="text-[13px] text-[var(--text-secondary)] pt-1">
                <span className="font-mono text-[12px] font-bold text-[var(--text-primary)]">
                  Lead Temperature:
                </span>{' '}
                <span className="font-mono font-bold" style={getStatusStyle(activeStudent.leadStatus)}>
                  {activeStudent.leadStatus}
                </span>{' '}
                — {activeStudent.leadRationale}
              </div>
            </div>

            <div className="lg:col-span-5 space-y-2.5 lg:border-l lg:border-[var(--border-primary)] lg:pl-6 min-w-0">
              <div className="font-mono text-[12px] font-bold text-[var(--text-primary)]">
                Next Call Talking Points {activePlan ? `· ${activePlan.recommendedWindow}` : ''}
              </div>
              <ol className="space-y-1.5 text-[13px] text-[var(--text-primary)]">
                {(
                  activePlan?.priorityTalkingPoints ??
                  studentCalls[0]?.followupRecommendations.openingTalkingPoints ?? [
                    'Confirm course fit and scholarship eligibility.',
                    'Address parent budget or campus logistics questions.',
                  ]
                ).map((pt, idx) => (
                  <li key={idx} className="flex items-baseline gap-2">
                    <span className="font-mono text-[11px] text-[var(--text-secondary)] font-bold">
                      0{idx + 1}.
                    </span>
                    <span>{pt}</span>
                  </li>
                ))}
              </ol>
              {(activePlan?.doNotPitch ?? activeStudent.doNotPitch).length > 0 && (
                <div
                  className="pt-2 border-t border-[var(--border-primary)] text-[13px]"
                  style={{ color: 'var(--status-warning-text)' }}
                >
                  <span className="font-mono text-[11px] font-bold">Do not pitch:</span>{' '}
                  {(activePlan?.doNotPitch ?? activeStudent.doNotPitch).join(' · ')}
                </div>
              )}
            </div>
          </div>

          {onCreateTask && onUpdateTask && (
            <LeadTasksSection
              student={activeStudent}
              tasks={tasks}
              centers={centers ?? []}
              staffDirectory={staffDirectory}
              currentUserUid={currentUserUid}
              currentUserRole={currentUserRole}
              canAssignTasks={canAssignTasks}
              canManageTasks={canManageTasks}
              onCreateTask={onCreateTask}
              onUpdateTask={onUpdateTask}
              onDeleteTask={onDeleteTask}
            />
          )}

          {/* Chronological Call Timeline */}
          <div className="p-4 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-mono text-[14px] font-bold text-[var(--text-primary)]">
                Chronological Call History ({studentCalls.length})
              </h3>
              <span className="text-[12px] text-[var(--text-secondary)]">
                Click any commitment to mark completed
              </span>
            </div>

            {studentCalls.length === 0 ? (
              <div className="py-10 text-center border border-dashed border-[var(--border-primary)] rounded-[8px]">
                <p className="font-mono text-[13px] font-bold text-[var(--text-primary)]">
                  No calls logged for {activeStudent.name} yet
                </p>
                <p className="text-[13px] text-[var(--text-secondary)] mt-1">
                  Start a Live Co-Pilot session or upload a past recording to populate structured remarks.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[var(--border-primary)] border border-[var(--border-primary)] rounded-[8px]">
                {studentCalls.map((call) => {
                  const isExpanded = expandedCallId === call.id;
                  const isHighlightedCall = Boolean(
                    deepLinkCallId === call.id && highlightTerm?.trim()
                  );
                  return (
                    <div
                      key={call.id}
                      id={`call-record-${call.id}`}
                      className={`p-4 sm:p-5 space-y-4 transition-colors ${
                        isHighlightedCall ? 'bg-[var(--bg-elevated)] ring-1 ring-inset ring-[var(--border-strong)]' : ''
                      }`}
                    >
                      <div className="flex flex-wrap items-baseline justify-between gap-3">
                        <div className="min-w-0">
                          <div className="font-mono text-[13px] font-bold text-[var(--text-primary)] [overflow-wrap:anywhere]">
                            {call.date} · {call.counselorName}
                          </div>
                          <div className="font-mono text-[11px] text-[var(--text-muted)] tabular-nums mt-0.5 [overflow-wrap:anywhere]">
                            {call.source} · {formatDuration(call.durationSec)} · {call.detectedLanguage} · Talk ratio{' '}
                            {call.talkToListenRatio}% · Empathy {call.empathyScore}/100
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleCopy(call.whatsappDraft, call.id)}
                            className="ciq-btn-ghost !min-h-[30px] !px-2.5 !text-[11px]"
                          >
                            {copiedId === call.id ? (
                              <Check className="w-3.5 h-3.5" style={{ color: 'var(--status-success-text)' }} />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            {copiedId === call.id ? 'WhatsApp Copied' : 'Copy WhatsApp Recap'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setExpandedCallId(isExpanded ? null : call.id)}
                            className="ciq-btn-ghost !min-h-[30px] !px-2.5 !text-[11px]"
                          >
                            {isExpanded ? 'Hide Transcript' : 'View Transcript'}
                            {isExpanded ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>

                      <ul className="space-y-1 text-[14px] text-[var(--text-primary)]">
                        {call.summaryBullets.map((b, i) => (
                          <li key={i} className="flex items-baseline gap-2">
                            <span className="text-[var(--text-muted)]">·</span>
                            <span>{b}</span>
                          </li>
                        ))}
                      </ul>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-[var(--border-primary)]">
                        <div className="space-y-1.5">
                          <div className="font-mono text-[12px] font-bold text-[var(--text-secondary)]">
                            Commitments
                          </div>
                          {call.commitments.length > 0 ? (
                            <div className="space-y-1.5">
                              {call.commitments.map((cm) => {
                                const done = cm.status === 'Completed';
                                return (
                                  <button
                                    key={cm.id}
                                    type="button"
                                    onClick={() => onToggleCommitmentStatus(call.id, cm.id)}
                                    className="w-full text-left flex items-start gap-2 text-[13px] hover:bg-[var(--bg-elevated)] py-1 px-1.5 -mx-1.5 rounded transition-colors"
                                  >
                                    <span
                                      className="mt-0.5 w-4 h-4 rounded-[4px] border flex items-center justify-center shrink-0"
                                      style={
                                        done
                                          ? {
                                              backgroundColor: 'var(--btn-primary-bg)',
                                              borderColor: 'var(--btn-primary-bg)',
                                              color: 'var(--btn-primary-text)',
                                            }
                                          : cm.status === 'Overdue'
                                            ? {
                                                borderColor: 'var(--status-danger-border)',
                                                backgroundColor: 'var(--status-danger-bg)',
                                              }
                                            : {
                                                borderColor: 'var(--border-input)',
                                                backgroundColor: 'var(--bg-card)',
                                              }
                                      }
                                    >
                                      {done && <Check className="w-2.5 h-2.5" />}
                                    </span>
                                    <span
                                      className={
                                        done
                                          ? 'line-through text-[var(--text-muted)]'
                                          : 'text-[var(--text-primary)]'
                                      }
                                    >
                                      <span className="font-medium">{cm.owner}:</span> {cm.promise}{' '}
                                      <span
                                        className="font-mono text-[11px] tabular-nums"
                                        style={
                                          cm.status === 'Overdue'
                                            ? { color: 'var(--status-danger-text)', fontWeight: 700 }
                                            : { color: 'var(--text-muted)' }
                                        }
                                      >
                                        ({cm.status} · {cm.deadline})
                                      </span>
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          ) : (
                            <p className="text-[12px] text-[var(--text-secondary)]">None logged.</p>
                          )}
                        </div>

                        <div className="space-y-1.5">
                          <div className="font-mono text-[12px] font-bold text-[var(--text-secondary)]">
                            Concerns &amp; Pending Queries
                          </div>
                          {call.concernsAndObjections.map((ob, idx) => (
                            <div key={idx} className="text-[13px] text-[var(--text-secondary)]">
                              <span className="font-medium text-[var(--text-primary)]">{ob.topic}:</span>{' '}
                              {ob.detail}
                            </div>
                          ))}
                          {call.pendingQueries.map((pq, idx) => (
                            <div
                              key={`pq-${idx}`}
                              className="text-[13px]"
                              style={{ color: 'var(--status-warning-text)' }}
                            >
                              Pending query: {pq}
                            </div>
                          ))}
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="pt-3 border-t border-[var(--border-primary)]">
                          <div className="font-mono text-[12px] font-bold text-[var(--text-secondary)] mb-2">
                            Full Call Transcript
                          </div>
                          <pre className="whitespace-pre-wrap font-sans text-[13px] text-[var(--text-primary)] bg-[var(--bg-elevated)] border border-[var(--border-primary)] rounded-[8px] p-3.5 leading-relaxed">
                            {call.transcript}
                          </pre>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
