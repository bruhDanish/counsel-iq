import crypto from 'crypto';
import type {
  AppNotification,
  CallRecord,
  CenterRecord,
  KnowledgeBaseItem,
  LiveAssistResponse,
  StudentNote,
  StudentProfile,
  TaskPriority,
  TaskRecord,
  TaskStatus,
  UnifiedFollowupPlan,
} from '../src/types.js';
import type { DemoPersonaKey, DemoWorkspacePayload } from '../src/types/demo.js';
import type { VerifiedDemoSession } from './demoAuth.js';
import { DEMO_PERSONAS } from './demoAuth.js';

const DEMO_CENTERS_BASE: CenterRecord[] = [
  {
    id: 'demo_ctr_bengaluru',
    code: 'BLR',
    name: 'Bengaluru',
    location: 'Whitefield Demo Campus, Bengaluru',
    description: 'Fictional demo center for Postgraduate FinTech & Cloud admissions.',
    contactEmail: 'blr-demo@counseliq.example',
    contactPhone: '+91 80 5550 1101',
    status: 'active',
    adminUids: ['demo_u_admin'],
    userCount: 3,
    createdAt: '2026-11-01T09:00:00.000Z',
    updatedAt: '2026-12-01T09:00:00.000Z',
    createdBy: 'demo_u_super_admin',
  },
  {
    id: 'demo_ctr_lucknow',
    code: 'LKO',
    name: 'Lucknow',
    location: 'Gomti Nagar Demo Campus, Lucknow',
    description: 'Fictional demo center for BBA & Digital Management programs.',
    contactEmail: 'lko-demo@counseliq.example',
    contactPhone: '+91 522 5550 1102',
    status: 'active',
    adminUids: ['demo_u_admin'],
    userCount: 2,
    createdAt: '2026-11-01T09:00:00.000Z',
    updatedAt: '2026-12-01T09:00:00.000Z',
    createdBy: 'demo_u_super_admin',
  },
  {
    id: 'demo_ctr_noida',
    code: 'NOI',
    name: 'Noida',
    location: 'Sector 62 Demo Campus, Noida',
    description: 'Fictional demo center for B.Tech Computer Science & Lateral Entry.',
    contactEmail: 'noi-demo@counseliq.example',
    contactPhone: '+91 120 5550 1103',
    status: 'active',
    adminUids: ['demo_u_super_admin'],
    userCount: 2,
    createdAt: '2026-11-01T09:00:00.000Z',
    updatedAt: '2026-12-01T09:00:00.000Z',
    createdBy: 'demo_u_super_admin',
  },
  {
    id: 'demo_ctr_pune',
    code: 'PUN',
    name: 'Pune',
    location: 'Hinjewadi Demo Campus, Pune',
    description: 'Fictional demo center for B.Tech AI & Data Science and Product Design.',
    contactEmail: 'pun-demo@counseliq.example',
    contactPhone: '+91 20 5550 1104',
    status: 'active',
    adminUids: ['demo_u_super_admin'],
    userCount: 3,
    createdAt: '2026-11-01T09:00:00.000Z',
    updatedAt: '2026-12-01T09:00:00.000Z',
    createdBy: 'demo_u_super_admin',
  },
];

const DEMO_COUNSELORS_BASE: DemoWorkspacePayload['counselors'] = [
  {
    uid: 'demo_u_counselor',
    name: 'Meera Krishnan',
    email: 'meera.demo@counseliq.example',
    role: 'counselor',
    centerIds: ['demo_ctr_bengaluru', 'demo_ctr_pune'],
    designation: 'Admissions Counselor',
    teamLeadUid: 'demo_u_lead',
    teamLeadName: 'Neha Kapoor',
    status: 'active',
  },
  {
    uid: 'demo_u_counselor_2',
    name: 'Siddharth Bose',
    email: 'siddharth.demo@counseliq.example',
    role: 'counselor',
    centerIds: ['demo_ctr_lucknow', 'demo_ctr_noida'],
    designation: 'Admissions Counselor',
    teamLeadUid: null,
    teamLeadName: null,
    status: 'active',
  },
  {
    uid: 'demo_u_lead',
    name: 'Neha Kapoor',
    email: 'neha.demo@counseliq.example',
    role: 'lead',
    centerIds: ['demo_ctr_noida', 'demo_ctr_pune'],
    designation: 'Center Team Lead',
    status: 'active',
  },
  {
    uid: 'demo_u_admin',
    name: 'Arjun Sengupta',
    email: 'arjun.demo@counseliq.example',
    role: 'admin',
    centerIds: ['demo_ctr_bengaluru', 'demo_ctr_lucknow'],
    designation: 'Center Administrator',
    status: 'active',
  },
  {
    uid: 'demo_u_super_admin',
    name: 'Vikramaditya Rao',
    email: 'vikramaditya.demo@counseliq.example',
    role: 'super_admin',
    centerIds: [
      'demo_ctr_bengaluru',
      'demo_ctr_lucknow',
      'demo_ctr_noida',
      'demo_ctr_pune',
    ],
    designation: 'Platform Super Admin',
    status: 'active',
  },
];

const DEMO_STUDENTS_BASE: StudentProfile[] = [
  {
    id: 'DEMO-STU-201',
    profileCategory: 'existing',
    name: 'Ishaan Kulkarni (Demo)',
    parentName: 'Deepak Kulkarni (Father)',
    phone: '+91 90000 10001',
    email: 'ishaan.demo@example.invalid',
    preferredCourse: 'B.Tech AI & Data Science',
    centerId: 'demo_ctr_pune',
    campus: 'Pune',
    assignedCounselorUid: 'demo_u_counselor',
    assignedCounselor: 'Meera Krishnan',
    ownerUid: 'demo_u_counselor',
    leadStatus: 'Warm',
    leadRationale: 'Scored 89% in PCM; comparing triple-sharing hostel and 9-month EMI.',
    preferredLanguage: 'Hinglish (English + Hindi)',
    studentSentiment: 'Positive',
    parentSentiment: 'Concerned',
    preCallBrief:
      'Demo profile: Qualifies for 20% merit scholarship slab. Parent wants hostel budget transparency and biometric security walk-through.',
    doNotPitch: ['International exchange add-on'],
    nextFollowUp: 'Tomorrow, 11:00 AM',
    applicationDeadline: '2026-12-20',
    atRiskFlag: false,
    atRiskReason: '',
  },
  {
    id: 'DEMO-STU-202',
    profileCategory: 'existing',
    name: 'Tara Subramanian (Demo)',
    parentName: 'Lakshmi Subramanian (Mother)',
    phone: '+91 90000 10002',
    email: 'tara.demo@example.invalid',
    preferredCourse: 'MBA Finance & FinTech',
    centerId: 'demo_ctr_bengaluru',
    campus: 'Bengaluru',
    assignedCounselorUid: 'demo_u_counselor',
    assignedCounselor: 'Meera Krishnan',
    ownerUid: 'demo_u_counselor',
    leadStatus: 'Hot',
    leadRationale: 'Ready to lock seat after confirming FinTech median CTC and loan terms.',
    preferredLanguage: 'English',
    studentSentiment: 'Positive',
    parentSentiment: 'Positive',
    preCallBrief:
      'Demo profile: Working analyst in Bengaluru seeking FinTech cohort details and SBI Scholar loan desk contact.',
    doNotPitch: ['Residential hostel'],
    nextFollowUp: 'Today, 4:00 PM',
    applicationDeadline: '2026-12-18',
    atRiskFlag: false,
    atRiskReason: '',
  },
  {
    id: 'DEMO-STU-203',
    profileCategory: 'existing',
    name: 'Kunal Saxena (Demo)',
    parentName: 'Pradeep Saxena (Father)',
    phone: '+91 90000 10003',
    email: 'kunal.demo@example.invalid',
    preferredCourse: 'B.Tech Computer Science',
    centerId: 'demo_ctr_noida',
    campus: 'Noida',
    assignedCounselorUid: 'demo_u_counselor_2',
    assignedCounselor: 'Siddharth Bose',
    ownerUid: 'demo_u_counselor_2',
    leadStatus: 'Warm',
    leadRationale: 'Evaluating Noida Sector 62 lateral entry cutoff vs rival colleges.',
    preferredLanguage: 'Hinglish (English + Hindi)',
    studentSentiment: 'Hesitant',
    parentSentiment: 'Concerned',
    preCallBrief:
      'Demo profile: 65% AICTE diploma applicant awaiting written lateral entry confirmation and Noida shuttle route map.',
    doNotPitch: ['First-year foundation brochure'],
    nextFollowUp: 'Overdue (Yesterday)',
    atRiskFlag: true,
    atRiskReason: 'Pending registrar confirmation past 24h demo SLA.',
  },
  {
    id: 'DEMO-STU-204',
    profileCategory: 'lead',
    name: 'Zoya Siddiqui (Demo)',
    parentName: 'Farhan Siddiqui (Father)',
    phone: '+91 90000 10004',
    email: 'zoya.demo@example.invalid',
    preferredCourse: 'BBA Digital Business',
    centerId: 'demo_ctr_lucknow',
    campus: 'Lucknow',
    assignedCounselorUid: 'demo_u_counselor_2',
    assignedCounselor: 'Siddharth Bose',
    ownerUid: 'demo_u_counselor_2',
    leadStatus: 'Hot',
    leadRationale: 'Parent requested scholarship slab verification for Lucknow cohort.',
    preferredLanguage: 'English',
    studentSentiment: 'Positive',
    parentSentiment: 'Neutral',
    preCallBrief:
      'Demo profile: Interested in performance marketing capstone tracks at Lucknow campus.',
    doNotPitch: ['Sales role generic brochures'],
    nextFollowUp: 'Tomorrow, 3:00 PM',
    applicationDeadline: '2026-12-22',
    atRiskFlag: false,
    atRiskReason: '',
  },
  {
    id: 'DEMO-STU-205',
    profileCategory: 'lead',
    name: 'Rhea Patwardhan (Demo)',
    parentName: 'Nitin Patwardhan (Father)',
    phone: '+91 90000 10005',
    email: 'rhea.demo@example.invalid',
    preferredCourse: 'B.Des Product Design',
    centerId: 'demo_ctr_pune',
    campus: 'Pune',
    assignedCounselorUid: 'demo_u_lead',
    assignedCounselor: 'Neha Kapoor',
    ownerUid: 'demo_u_lead',
    leadStatus: 'Warm',
    leadRationale: 'Requested weekend studio visit and girls hostel biometric walk-through.',
    preferredLanguage: 'English',
    studentSentiment: 'Positive',
    parentSentiment: 'Positive',
    preCallBrief:
      'Demo profile: Portfolio shortlisted for Pune design studio tour this Saturday.',
    doNotPitch: ['Engineering test prep'],
    nextFollowUp: 'Dec 19, 10:30 AM',
    atRiskFlag: false,
    atRiskReason: '',
  },
];

const DEMO_CALLS_BASE: CallRecord[] = [
  {
    id: 'DEMO-CALL-301',
    studentId: 'DEMO-STU-201',
    counselorUid: 'demo_u_counselor',
    counselorName: 'Meera Krishnan',
    centerId: 'demo_ctr_pune',
    campus: 'Pune',
    date: '2026-12-14 15:20',
    durationSec: 392,
    source: 'Live Co-Pilot',
    transcript:
      'Counselor: Welcome Mr. Kulkarni and Ishaan! For Pune B.Tech AI, annual tuition is INR 2,45,000.\nParent: With 89% in Class 12 PCM, what scholarship and triple-sharing hostel cost applies?\nCounselor: Ishaan qualifies for a 20% merit tuition waiver, and triple-sharing non-AC hostel with mess is INR 88,000 per year.',
    detectedLanguage: 'Hinglish (English + Hindi)',
    summaryBullets: [
      'Confirmed 20% merit scholarship eligibility based on 89% Class 12 PCM.',
      'Shared triple-sharing non-AC hostel fee (INR 88,000/yr) and zero-cost EMI plan.',
    ],
    studentInterests: ['GenAI Labs', 'Robotics Electives'],
    concernsAndObjections: [
      {
        topic: 'Combined Tuition + Hostel Budget',
        detail: 'Father prefers lower-cost non-AC hostel with transparent EMI schedule.',
        severity: 'medium',
      },
    ],
    pendingQueries: ['Send itemized fee + EMI schedule on WhatsApp'],
    commitments: [
      {
        id: 'DEMO-CMT-1',
        owner: 'Counselor',
        promise: 'Send Pune AI scholarship breakdown & EMI schedule',
        deadline: 'Today, 6:00 PM',
        status: 'Pending',
        createdAt: '2026-12-14 15:25',
      },
    ],
    leadTemperature: 'Warm',
    leadRationale: 'High student intent; financial clarity resolves father’s objection.',
    studentSentiment: 'Positive',
    parentSentiment: 'Concerned',
    talkToListenRatio: 46,
    empathyScore: 89,
    checklistCoveredCount: 5,
    checklistTotalCount: 5,
    followupRecommendations: {
      bestTimeToCall: 'Tomorrow at 11:00 AM',
      openingTalkingPoints: ['Review zero-cost EMI sheet', 'Confirm Saturday Pune tour pass'],
      avoidMentioning: ['International exchange add-ons'],
    },
    whatsappDraft: 'Demo recap: Sharing your itemized 20% scholarship & EMI plan for Pune AI.',
    emailDraft: {
      subject: 'Demo Recap — Pune B.Tech AI Fee & Scholarship Breakdown',
      body: 'Dear Mr. Kulkarni and Ishaan,\n\nPlease find the demo scholarship and hostel summary.',
    },
    atRiskFlag: false,
    atRiskReason: '',
  },
  {
    id: 'DEMO-CALL-302',
    studentId: 'DEMO-STU-203',
    counselorUid: 'demo_u_counselor_2',
    counselorName: 'Siddharth Bose',
    centerId: 'demo_ctr_noida',
    campus: 'Noida',
    date: '2026-12-13 17:10',
    durationSec: 445,
    source: 'Uploaded Recording',
    transcript:
      'Parent: Siddharth, Kunal has 65% in AICTE Computer Engineering diploma. Will he get direct 2nd-year B.Tech CS admission at Noida?\nCounselor: Yes sir, our AICTE lateral entry cutoff is 60% aggregate with a bridge math module in Semester 3.',
    detectedLanguage: 'English',
    summaryBullets: [
      'Confirmed 65% AICTE diploma meets 60% Noida lateral entry eligibility cutoff.',
      'Explained Noida Sector 62 shuttle safety protocols.',
    ],
    studentInterests: ['B.Tech CS Lateral Entry', 'Noida Campus'],
    concernsAndObjections: [
      {
        topic: 'Lateral Entry Written Confirmation',
        detail: 'Parent waiting for registrar confirmation email before competing college deadlines.',
        severity: 'high',
      },
    ],
    pendingQueries: ['Email official lateral entry eligibility letter'],
    commitments: [
      {
        id: 'DEMO-CMT-2',
        owner: 'Counselor',
        promise: 'Dispatch Noida lateral entry registrar confirmation email',
        deadline: 'Overdue (Dec 14)',
        status: 'Overdue',
        createdAt: '2026-12-13 17:20',
      },
    ],
    leadTemperature: 'Warm',
    leadRationale: 'Eligible candidate awaiting formal registrar letter.',
    studentSentiment: 'Hesitant',
    parentSentiment: 'Concerned',
    talkToListenRatio: 64,
    empathyScore: 71,
    checklistCoveredCount: 3,
    checklistTotalCount: 5,
    followupRecommendations: {
      bestTimeToCall: 'Immediate priority today',
      openingTalkingPoints: ['Confirm 60% cutoff clearance', 'Schedule Noida Sector 62 HOD tour'],
      avoidMentioning: ['First-year foundation hostel package'],
    },
    whatsappDraft: 'Demo recap: Confirming 2nd-year lateral entry eligibility at Noida Sector 62.',
    emailDraft: {
      subject: 'Demo Recap — Noida B.Tech CS Lateral Entry Confirmation',
      body: 'Dear Mr. Saxena and Kunal,\n\nConfirming lateral entry eligibility.',
    },
    atRiskFlag: true,
    atRiskReason: 'Overdue written lateral entry confirmation commitment.',
  },
];

const DEMO_TASKS_BASE: TaskRecord[] = [
  {
    id: 'DEMO-TASK-1',
    title: 'Send Pune AI scholarship breakdown & EMI schedule',
    description: 'Share 20% merit waiver math + Axis 9-month zero-cost EMI flyer with father.',
    studentId: 'DEMO-STU-201',
    studentName: 'Ishaan Kulkarni (Demo)',
    centerId: 'demo_ctr_pune',
    centerName: 'Pune',
    assignedToUid: 'demo_u_counselor',
    assignedToName: 'Meera Krishnan',
    createdByUid: 'demo_u_lead',
    createdByName: 'Neha Kapoor',
    priority: 'high',
    dueDate: '2026-12-17',
    dueTime: '17:00',
    status: 'pending',
    createdAt: '2026-12-15T09:00:00.000Z',
    updatedAt: '2026-12-15T09:00:00.000Z',
  },
  {
    id: 'DEMO-TASK-2',
    title: 'Share SBI Scholar Loan contact with Tara',
    description: 'Connect MBA FinTech applicant with Bengaluru loan desk officer.',
    studentId: 'DEMO-STU-202',
    studentName: 'Tara Subramanian (Demo)',
    centerId: 'demo_ctr_bengaluru',
    centerName: 'Bengaluru',
    assignedToUid: 'demo_u_counselor',
    assignedToName: 'Meera Krishnan',
    createdByUid: 'demo_u_admin',
    createdByName: 'Arjun Sengupta',
    priority: 'urgent',
    dueDate: '2026-12-16',
    dueTime: '18:00',
    status: 'in_progress',
    createdAt: '2026-12-15T10:00:00.000Z',
    updatedAt: '2026-12-16T08:00:00.000Z',
  },
  {
    id: 'DEMO-TASK-3',
    title: 'Issue Noida lateral entry registrar eligibility mail',
    description: 'Urgent confirmation for 65% AICTE diploma candidate Kunal Saxena.',
    studentId: 'DEMO-STU-203',
    studentName: 'Kunal Saxena (Demo)',
    centerId: 'demo_ctr_noida',
    centerName: 'Noida',
    assignedToUid: 'demo_u_counselor_2',
    assignedToName: 'Siddharth Bose',
    createdByUid: 'demo_u_lead',
    createdByName: 'Neha Kapoor',
    priority: 'urgent',
    dueDate: '2026-12-14',
    dueTime: '16:00',
    status: 'overdue',
    createdAt: '2026-12-13T12:00:00.000Z',
    updatedAt: '2026-12-14T16:30:00.000Z',
  },
  {
    id: 'DEMO-TASK-4',
    title: 'Confirm Lucknow BBA Phase 2 scholarship waiver',
    description: 'Verify NAT fee waiver eligibility and schedule parent walkthrough.',
    studentId: 'DEMO-STU-204',
    studentName: 'Zoya Siddiqui (Demo)',
    centerId: 'demo_ctr_lucknow',
    centerName: 'Lucknow',
    assignedToUid: 'demo_u_counselor_2',
    assignedToName: 'Siddharth Bose',
    createdByUid: 'demo_u_admin',
    createdByName: 'Arjun Sengupta',
    priority: 'medium',
    dueDate: '2026-12-19',
    dueTime: '14:00',
    status: 'pending',
    createdAt: '2026-12-15T11:30:00.000Z',
    updatedAt: '2026-12-15T11:30:00.000Z',
  },
];

const DEMO_KB_BASE: KnowledgeBaseItem[] = [
  {
    id: 'DEMO-KB-01',
    centerId: 'demo_ctr_pune',
    campus: 'Pune',
    category: 'Fees',
    title: 'Pune B.Tech AI & Hostel Fee Card (Demo)',
    content:
      'Demo KB: Tuition INR 2,45,000/year. Triple-sharing non-AC hostel INR 88,000/year; AC twin-sharing INR 1,18,000/year. 9-month zero-cost EMI available.',
    updatedAt: '2026-12-01',
  },
  {
    id: 'DEMO-KB-02',
    centerId: 'demo_ctr_bengaluru',
    campus: 'Bengaluru',
    category: 'Placements',
    title: 'Bengaluru MBA FinTech Placements & Loan Desk (Demo)',
    content:
      'Demo KB: 94.6% placement rate, 11.4 LPA median CTC. Pre-approved SBI Scholar & HDFC Credila coverage up to 100% of tuition.',
    updatedAt: '2026-12-02',
  },
  {
    id: 'DEMO-KB-03',
    centerId: 'demo_ctr_noida',
    campus: 'Noida',
    category: 'Admissions',
    title: 'Noida B.Tech Lateral Entry & Shuttle Policy (Demo)',
    content:
      'Demo KB: AICTE 3-year diploma holders with >= 60% aggregate qualify for direct 2nd-year lateral entry. GPS-tracked shuttles across Noida Sector 62.',
    updatedAt: '2026-12-03',
  },
  {
    id: 'DEMO-KB-04',
    centerId: 'demo_ctr_lucknow',
    campus: 'Lucknow',
    category: 'Scholarships',
    title: 'Lucknow BBA Merit Scholarship & NAT Dates (Demo)',
    content:
      'Demo KB: 85–89.9% Class 12 qualifies for 20% waiver; 90%+ qualifies for 35% waiver. Phase 2 NAT runs Dec 14–16.',
    updatedAt: '2026-12-04',
  },
];

const DEMO_NOTES_BASE: Record<string, StudentNote> = {
  'DEMO-STU-201': {
    noteId: 'primary',
    studentId: 'DEMO-STU-201',
    content: 'Demo note: Father prefers INR 88K triple-sharing non-AC wing. Send Axis EMI table.',
    createdAt: '2026-12-14T15:30:00.000Z',
    updatedAt: '2026-12-14T15:35:00.000Z',
    createdBy: 'demo_u_counselor',
    updatedBy: 'demo_u_counselor',
  },
  'DEMO-STU-203': {
    noteId: 'primary',
    studentId: 'DEMO-STU-203',
    content: 'Demo note: Kunal confirmed 65% diploma aggregate; prioritize registrar mail today.',
    createdAt: '2026-12-13T17:30:00.000Z',
    updatedAt: '2026-12-13T17:32:00.000Z',
    createdBy: 'demo_u_counselor_2',
    updatedBy: 'demo_u_counselor_2',
  },
};

interface EphemeralDemoSessionState {
  expiresAt: number;
  addedCenters: CenterRecord[];
  addedLeads: StudentProfile[];
  leadUpdates: Record<string, Partial<StudentProfile>>;
  addedTasks: TaskRecord[];
  taskUpdates: Record<string, Partial<TaskRecord>>;
  addedNotifications: AppNotification[];
}

const sessionOverlays = new Map<string, EphemeralDemoSessionState>();

function getOrCreateOverlay(sid: string, exp: number): EphemeralDemoSessionState {
  // Periodic pruning to cap memory footprint cleanly
  if (sessionOverlays.size > 150) {
    const now = Date.now();
    for (const [k, v] of sessionOverlays.entries()) {
      if (v.expiresAt < now) sessionOverlays.delete(k);
    }
  }
  let existing = sessionOverlays.get(sid);
  if (!existing) {
    existing = {
      expiresAt: exp,
      addedCenters: [],
      addedLeads: [],
      leadUpdates: {},
      addedTasks: [],
      taskUpdates: {},
      addedNotifications: [],
    };
    sessionOverlays.set(sid, existing);
  }
  return existing;
}

function getPersonaUid(personaKey: DemoPersonaKey): string {
  switch (personaKey) {
    case 'counselor':
      return 'demo_u_counselor';
    case 'admin':
      return 'demo_u_admin';
    case 'lead':
      return 'demo_u_lead';
    case 'super_admin':
      return 'demo_u_super_admin';
  }
}

export function getScopedDemoWorkspace(session: VerifiedDemoSession): DemoWorkspacePayload {
  const overlay = getOrCreateOverlay(session.sid, session.exp);
  const allCenters = [...DEMO_CENTERS_BASE, ...overlay.addedCenters];
  const centerIdsSet = new Set(
    session.role === 'super_admin' ? allCenters.map((c) => c.id) : session.centerIds
  );

  const visibleCenters = allCenters.filter((c) => centerIdsSet.has(c.id));
  const actorDemoUid = getPersonaUid(session.personaKey);

  const allLeads = [...DEMO_STUDENTS_BASE, ...overlay.addedLeads].map((st) => ({
    ...st,
    ...(overlay.leadUpdates[st.id] ?? {}),
  }));
  const visibleStudents = allLeads.filter((st) => {
    const cid = st.centerId ?? '';
    if (!centerIdsSet.has(cid)) return false;
    if (session.role === 'counselor') {
      return st.assignedCounselorUid === actorDemoUid || st.ownerUid === actorDemoUid;
    }
    return true;
  });

  const visibleStudentIds = new Set(visibleStudents.map((s) => s.id));
  const visibleCalls = DEMO_CALLS_BASE.filter(
    (c) => centerIdsSet.has(c.centerId ?? '') && visibleStudentIds.has(c.studentId)
  );

  const mergedTasks = [...DEMO_TASKS_BASE, ...overlay.addedTasks].map((t) => ({
    ...t,
    ...(overlay.taskUpdates[t.id] ?? {}),
  }));
  const visibleTasks = mergedTasks.filter((t) => {
    if (!centerIdsSet.has(t.centerId)) return false;
    if (session.role === 'counselor') {
      return t.assignedToUid === actorDemoUid || t.createdByUid === actorDemoUid;
    }
    if (session.role === 'lead') {
      const myReportUids = new Set(
        DEMO_COUNSELORS_BASE.filter(
          (c) => c.role === 'counselor' && c.teamLeadUid === actorDemoUid
        ).map((c) => c.uid)
      );
      return (
        t.assignedToUid === actorDemoUid ||
        t.createdByUid === actorDemoUid ||
        t.teamLeadUid === actorDemoUid ||
        myReportUids.has(t.assignedToUid)
      );
    }
    return true;
  });

  const visibleCounselors = DEMO_COUNSELORS_BASE.filter((c) => {
    if (session.role === 'super_admin') return true;
    return c.centerIds.some((cid) => centerIdsSet.has(cid));
  });

  const visibleKb = DEMO_KB_BASE.filter(
    (k) => k.campus === 'All Campuses' || centerIdsSet.has(k.centerId ?? '')
  );

  const taskNotifs: AppNotification[] = visibleTasks
    .filter((t) => t.status !== 'completed')
    .map((t) => ({
      notificationId: `demo_notif_${t.id}`,
      userId: actorDemoUid,
      centerId: t.centerId,
      studentId: t.studentId,
      studentName: t.studentName,
      relatedTaskId: t.id,
      type: t.status === 'overdue' ? 'overdue' : 'task_assigned',
      title: t.status === 'overdue' ? `OVERDUE TASK — ${t.title}` : `DEMO TASK — ${t.title}`,
      description: `${t.description} (Assigned to ${t.assignedToName}, ${t.centerName})`,
      dueAt: `${t.dueDate}T${t.dueTime || '18:00'}:00.000Z`,
      dueLabel: t.dueTime ? `${t.dueDate} · ${t.dueTime}` : t.dueDate,
      bucket: t.status === 'overdue' ? 'overdue' : 'upcoming',
      createdAt: t.createdAt,
      readAt: null,
      status: 'unread',
      priority: t.priority,
      actionLabel: 'View Task',
    }));

  const notesByStudent: Record<string, StudentNote> = {};
  for (const sid of visibleStudentIds) {
    if (DEMO_NOTES_BASE[sid]) {
      notesByStudent[sid] = DEMO_NOTES_BASE[sid];
    }
  }

  return {
    persona: session.persona,
    centers: visibleCenters,
    counselors: visibleCounselors,
    students: visibleStudents,
    calls: visibleCalls,
    tasks: visibleTasks,
    notifications: [...overlay.addedNotifications, ...taskNotifs],
    knowledgeBase: visibleKb,
    notesByStudent,
  };
}

export function createDemoCenterInSession(
  session: VerifiedDemoSession,
  input: { name: string; code: string; location: string; description?: string; contactEmail?: string }
): CenterRecord {
  if (session.role !== 'super_admin') {
    throw new Error('DEMO_FORBIDDEN: Only the Demo Super Admin persona can create demo centers.');
  }
  const overlay = getOrCreateOverlay(session.sid, session.exp);
  const id = `demo_ctr_${crypto.randomBytes(3).toString('hex')}`;
  const now = new Date().toISOString();
  const created: CenterRecord = {
    id,
    code: input.code.trim().toUpperCase(),
    name: input.name.trim(),
    location: input.location.trim(),
    description: input.description?.trim() ?? 'Demo center created during Visitor exploration.',
    contactEmail: input.contactEmail?.trim() ?? 'demo-center@counseliq.example',
    contactPhone: '+91 11 5550 9900',
    status: 'active',
    adminUids: ['demo_u_super_admin'],
    userCount: 1,
    createdAt: now,
    updatedAt: now,
    createdBy: 'demo_u_super_admin',
  };
  overlay.addedCenters.push(created);
  return created;
}

export function createDemoLeadInSession(
  session: VerifiedDemoSession,
  input: {
    name: string;
    preferredCourse: string;
    centerId: string;
    phone: string;
    leadStatus: 'Hot' | 'Warm' | 'Cold';
    assignedCounselorUid?: string;
    parentName?: string;
    email?: string;
    preferredLanguage?: string;
    nextFollowUp?: string;
    preCallBrief?: string;
    applicationDeadline?: string;
    profileCategory?: 'existing' | 'lead';
  }
): StudentProfile {
  const workspace = getScopedDemoWorkspace(session);
  const targetCenter = workspace.centers.find((c) => c.id === input.centerId);
  if (!targetCenter) {
    throw new Error('DEMO_FORBIDDEN: Selected center is outside this demo persona’s scope.');
  }
  const overlay = getOrCreateOverlay(session.sid, session.exp);
  const actorUid = getPersonaUid(session.personaKey);
  let assignedUid = actorUid;
  let assignedName = session.persona.displayName;
  let assignedRole = session.role;

  if (input.assignedCounselorUid?.trim()) {
    const candidate = DEMO_COUNSELORS_BASE.find((c) => c.uid === input.assignedCounselorUid?.trim());
    if (candidate) {
      if (
        session.role === 'lead' &&
        candidate.uid !== actorUid &&
        (candidate.role !== 'counselor' || candidate.teamLeadUid !== actorUid)
      ) {
        throw new Error('DEMO_FORBIDDEN: Team Lead can only assign leads to themselves or their reporting team.');
      }
      if (session.role === 'counselor' && candidate.uid !== actorUid) {
        throw new Error('DEMO_FORBIDDEN: Demo Counselor cannot assign leads to another staff member.');
      }
      assignedUid = candidate.uid;
      assignedName = candidate.name;
      assignedRole = candidate.role;
    }
  }

  const nowIso = new Date().toISOString();
  const lead: StudentProfile = {
    id: `DEMO-STU-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
    profileCategory: input.profileCategory ?? 'lead',
    name: input.name.trim().endsWith('(Demo)') ? input.name.trim() : `${input.name.trim()} (Demo)`,
    parentName: input.parentName?.trim() || 'Demo Guardian',
    phone: input.phone.trim(),
    email: input.email?.trim() || 'visitor.lead@example.invalid',
    preferredCourse: input.preferredCourse.trim(),
    centerId: targetCenter.id,
    campus: targetCenter.name,
    assignedCounselorUid: assignedUid,
    assignedCounselor: assignedName,
    assignedToRole: assignedRole,
    assignedByUid: actorUid,
    assignedAt: nowIso,
    ownerUid: actorUid,
    leadStatus: input.leadStatus,
    leadRationale: '',
    preferredLanguage: input.preferredLanguage?.trim() || 'English',
    studentSentiment: 'Neutral',
    parentSentiment: 'Not Present',
    preCallBrief: input.preCallBrief?.trim() || '',
    doNotPitch: [],
    nextFollowUp: input.nextFollowUp?.trim() || 'Tomorrow, 11:00 AM',
    ...(input.applicationDeadline?.trim() ? { applicationDeadline: input.applicationDeadline.trim() } : {}),
    atRiskFlag: false,
    atRiskReason: '',
  };
  overlay.addedLeads.push(lead);
  return lead;
}

export function updateDemoLeadInSession(
  session: VerifiedDemoSession,
  leadId: string,
  patch: Partial<{
    name: string;
    parentName: string;
    phone: string;
    email: string;
    preferredCourse: string;
    centerId: string;
    assignedCounselorUid: string;
    leadStatus: 'Hot' | 'Warm' | 'Cold';
    preferredLanguage: string;
    nextFollowUp: string;
    applicationDeadline: string;
  }>
): StudentProfile {
  const workspace = getScopedDemoWorkspace(session);
  const existing = workspace.students.find((s) => s.id === leadId);
  if (!existing) {
    throw new Error('DEMO_FORBIDDEN: Lead is not accessible in this demo session.');
  }
  const nextCenterId = patch.centerId ?? existing.centerId ?? workspace.centers[0]?.id ?? 'demo_ctr_pune';
  const targetCenter = workspace.centers.find((c) => c.id === nextCenterId);
  if (!targetCenter) {
    throw new Error('DEMO_FORBIDDEN: Selected center is outside this demo persona’s scope.');
  }
  const overlay = getOrCreateOverlay(session.sid, session.exp);
  const actorUid = getPersonaUid(session.personaKey);
  const nextPatch: Partial<StudentProfile> = {
    ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
    ...(patch.parentName !== undefined ? { parentName: patch.parentName.trim() } : {}),
    ...(patch.phone !== undefined ? { phone: patch.phone.trim() } : {}),
    ...(patch.email !== undefined ? { email: patch.email.trim() } : {}),
    ...(patch.preferredCourse !== undefined ? { preferredCourse: patch.preferredCourse.trim() } : {}),
    centerId: targetCenter.id,
    campus: targetCenter.name,
    ...(patch.leadStatus !== undefined ? { leadStatus: patch.leadStatus } : {}),
    ...(patch.preferredLanguage !== undefined ? { preferredLanguage: patch.preferredLanguage.trim() } : {}),
    ...(patch.nextFollowUp !== undefined ? { nextFollowUp: patch.nextFollowUp.trim() } : {}),
    ...(patch.applicationDeadline !== undefined ? { applicationDeadline: patch.applicationDeadline.trim() } : {}),
  };

  if (patch.assignedCounselorUid?.trim() && patch.assignedCounselorUid.trim() !== existing.assignedCounselorUid) {
    const candidate = DEMO_COUNSELORS_BASE.find((c) => c.uid === patch.assignedCounselorUid?.trim());
    if (!candidate) {
      throw new Error('DEMO_NOT_FOUND: Selected demo staff member was not found.');
    }
    if (
      session.role === 'lead' &&
      candidate.uid !== actorUid &&
      (candidate.role !== 'counselor' || candidate.teamLeadUid !== actorUid)
    ) {
      throw new Error('DEMO_FORBIDDEN: Team Lead can only assign leads to themselves or their reporting team.');
    }
    if (session.role === 'counselor' && candidate.uid !== actorUid) {
      throw new Error('DEMO_FORBIDDEN: Demo Counselor cannot reassign leads to another staff member.');
    }
    nextPatch.assignedCounselorUid = candidate.uid;
    nextPatch.assignedCounselor = candidate.name;
    nextPatch.assignedToRole = candidate.role;
    nextPatch.assignedByUid = actorUid;
    nextPatch.assignedAt = new Date().toISOString();
  }

  overlay.leadUpdates[leadId] = {
    ...(overlay.leadUpdates[leadId] ?? {}),
    ...nextPatch,
  };
  return { ...existing, ...overlay.leadUpdates[leadId] };
}

export function createDemoTaskInSession(
  session: VerifiedDemoSession,
  input: {
    title: string;
    description: string;
    studentId: string;
    centerId?: string;
    assignedToUid: string;
    priority: TaskPriority;
    dueDate: string;
    dueTime?: string;
  }
): TaskRecord {
  const workspace = getScopedDemoWorkspace(session);
  const lead = workspace.students.find((s) => s.id === input.studentId);
  if (!lead) {
    throw new Error('DEMO_FORBIDDEN: Target student is outside this demo persona’s access.');
  }
  const canAssignOthers = session.role === 'super_admin' || session.role === 'admin' || session.role === 'lead';
  const actorUid = getPersonaUid(session.personaKey);
  if (!canAssignOthers && input.assignedToUid !== actorUid) {
    throw new Error('DEMO_FORBIDDEN: Demo Counselor persona can only create self-assigned tasks.');
  }
  const assignee = DEMO_COUNSELORS_BASE.find((c) => c.uid === input.assignedToUid);
  if (!assignee) {
    throw new Error('DEMO_NOT_FOUND: Demo assignee not found.');
  }
  if (session.role === 'lead' && (assignee.role !== 'counselor' || assignee.teamLeadUid !== actorUid)) {
    throw new Error('DEMO_FORBIDDEN: Team Lead can assign tasks only to counselors reporting to their team.');
  }

  const centerId = input.centerId || lead.centerId || workspace.centers[0]?.id || 'demo_ctr_pune';
  const center = workspace.centers.find((c) => c.id === centerId);
  if (!center) {
    throw new Error('DEMO_FORBIDDEN: Center is outside this demo persona’s scope.');
  }

  const overlay = getOrCreateOverlay(session.sid, session.exp);
  const now = new Date().toISOString();
  const task: TaskRecord = {
    id: `DEMO-TASK-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
    title: input.title.trim(),
    description: input.description.trim(),
    studentId: lead.id,
    studentName: lead.name,
    centerId: center.id,
    centerName: center.name,
    assignedToUid: assignee.uid,
    assignedToName: assignee.name,
    teamLeadUid: assignee.teamLeadUid ?? (session.role === 'lead' ? actorUid : null),
    createdByUid: actorUid,
    createdByName: session.persona.displayName,
    priority: input.priority,
    dueDate: input.dueDate,
    dueTime: input.dueTime,
    status: 'pending',
    createdAt: now,
    updatedAt: now,
  };
  overlay.addedTasks.push(task);
  return task;
}

export function updateDemoTaskInSession(
  session: VerifiedDemoSession,
  taskId: string,
  patch: { status?: TaskStatus; assignedToUid?: string; priority?: TaskPriority }
): TaskRecord {
  const workspace = getScopedDemoWorkspace(session);
  const existing = workspace.tasks.find((t) => t.id === taskId);
  if (!existing) {
    throw new Error('DEMO_FORBIDDEN: Task not found in this demo persona’s scope.');
  }
  const canAssign = session.role === 'super_admin' || session.role === 'admin' || session.role === 'lead';
  if (patch.assignedToUid && !canAssign) {
    throw new Error('DEMO_FORBIDDEN: Demo Counselor cannot reassign tasks.');
  }
  const overlay = getOrCreateOverlay(session.sid, session.exp);
  const nextPatch: Partial<TaskRecord> = {
    updatedAt: new Date().toISOString(),
  };
  if (patch.status) nextPatch.status = patch.status;
  if (patch.priority) nextPatch.priority = patch.priority;
  if (patch.assignedToUid) {
    const assignee = DEMO_COUNSELORS_BASE.find((c) => c.uid === patch.assignedToUid);
    if (assignee) {
      nextPatch.assignedToUid = assignee.uid;
      nextPatch.assignedToName = assignee.name;
    }
  }
  overlay.taskUpdates[taskId] = {
    ...(overlay.taskUpdates[taskId] ?? {}),
    ...nextPatch,
  };
  return { ...existing, ...overlay.taskUpdates[taskId] };
}

/**
 * Produces deterministic, verified Knowledge Base cue cards from the isolated Demo KB
 * without invoking production user data or leaking secrets.
 */
export function buildDemoLiveAssist(
  session: VerifiedDemoSession,
  transcriptLines: Array<{ speaker: string; text: string }>
): LiveAssistResponse {
  const workspace = getScopedDemoWorkspace(session);
  const combined = transcriptLines.map((l) => l.text.toLowerCase()).join(' ');

  const matchedCards = workspace.knowledgeBase
    .filter((kb) => {
      const words = `${kb.title} ${kb.category} ${kb.content}`.toLowerCase();
      return (
        (combined.includes('fee') && words.includes('fee')) ||
        (combined.includes('hostel') && words.includes('hostel')) ||
        (combined.includes('scholarship') && words.includes('scholarship')) ||
        (combined.includes('loan') && words.includes('loan')) ||
        (combined.includes('lateral') && words.includes('lateral')) ||
        (combined.includes('placement') && words.includes('placement'))
      );
    })
    .slice(0, 3)
    .map((kb) => ({
      title: kb.title,
      verifiedAnswer: kb.content,
      sourceRef: `${kb.id} · ${kb.campus}`,
    }));

  if (matchedCards.length === 0 && workspace.knowledgeBase[0]) {
    matchedCards.push({
      title: workspace.knowledgeBase[0].title,
      verifiedAnswer: workspace.knowledgeBase[0].content,
      sourceRef: `${workspace.knowledgeBase[0].id} · ${workspace.knowledgeBase[0].campus}`,
    });
  }

  const hasBudgetConcern =
    combined.includes('budget') || combined.includes('cost') || combined.includes('refund');

  const coveredChecklistIds: string[] = [];
  if (combined.includes('fee') || combined.includes('tuition')) coveredChecklistIds.push('fees');
  if (combined.includes('scholarship') || combined.includes('waiver'))
    coveredChecklistIds.push('scholarship');
  if (combined.includes('nat') || combined.includes('deadline')) coveredChecklistIds.push('entrance');
  if (combined.includes('placement') || combined.includes('ctc'))
    coveredChecklistIds.push('placements');
  if (combined.includes('tomorrow') || combined.includes('saturday') || combined.includes('follow'))
    coveredChecklistIds.push('next_step');

  return {
    cueCards: matchedCards,
    objectionAlert: {
      detected: hasBudgetConcern,
      category: hasBudgetConcern ? 'Budget / Refund Sensitivity' : 'None',
      severity: hasBudgetConcern ? 'medium' : 'low',
      signal: hasBudgetConcern
        ? 'Visitor demo transcript mentioned tuition/hostel budget or refund concern.'
        : '',
      suggestedCounter: hasBudgetConcern
        ? 'Present the 20% merit scholarship slab and 9-month zero-cost EMI option from verified demo KB.'
        : '',
    },
    coveredChecklistIds,
    detectedLanguage: combined.includes('hai') || combined.includes('kya') ? 'Hinglish' : 'English',
  };
}

export function buildDemoFollowupPlan(
  session: VerifiedDemoSession,
  studentId: string
): UnifiedFollowupPlan {
  const workspace = getScopedDemoWorkspace(session);
  const student = workspace.students.find((s) => s.id === studentId);
  if (!student) {
    throw new Error('DEMO_FORBIDDEN: Student record is outside this demo persona’s access.');
  }
  const studentCalls = workspace.calls
    .filter((c) => c.studentId === student.id)
    .sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')));

  if (studentCalls.length === 0) {
    throw new Error('NO_CALL_HISTORY: Not enough call history to generate a brief.');
  }

  const latest = studentCalls[0];
  const briefBullets = studentCalls.flatMap((c) => c.summaryBullets).slice(0, 3);
  const talkingPoints = latest.followupRecommendations.openingTalkingPoints.slice(0, 5);
  const unresolvedBlockers = studentCalls.flatMap((c) => c.pendingQueries).slice(0, 5);
  const doNotPitch = Array.from(
    new Set([
      ...(student.doNotPitch ?? []),
      ...studentCalls.flatMap((c) => c.followupRecommendations.avoidMentioning),
    ])
  ).slice(0, 5);

  return {
    thirtySecondBrief:
      briefBullets.join(' ') || `${student.name} (${student.preferredCourse} · ${student.campus})`,
    priorityTalkingPoints: talkingPoints,
    unresolvedBlockers,
    doNotPitch,
    recommendedWindow: latest.followupRecommendations.bestTimeToCall || student.nextFollowUp || 'Scheduled follow-up',
  };
}
