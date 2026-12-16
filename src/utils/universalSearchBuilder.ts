import {
  SEARCH_CATEGORY_LABELS,
  SEARCH_CATEGORY_ORDER,
  type SearchAdminSection,
  type SearchCategory,
  type SearchCategoryCount,
  type SearchNavTab,
  type SearchResponse,
  type SearchResultItem,
} from '../types/search.js';
import type {
  AppNotification,
  CallRecord,
  CenterRecord,
  KnowledgeBaseItem,
  StudentNote,
  StudentProfile,
  TaskRecord,
} from '../types.js';
import { buildExcerpt, evaluateRecordMatch } from './searchMatcher.js';

export interface SearchableUserRecord {
  uid: string;
  name: string;
  email: string;
  role: string;
  institutionId: string | null;
  institutionName?: string | null;
  isDisabled?: boolean;
}

export interface SearchableInstitutionRecord {
  id: string;
  name: string;
  code: string;
  campuses?: string[];
  status?: string;
}

export interface SearchDatasetInput {
  query: string;
  category?: SearchCategory;
  limit: number;
  offset: number;
  actor: {
    role: string;
    institutionId: string | null;
    canAccessAdmin: boolean;
    canViewUsers: boolean;
    canViewInstitutions: boolean;
    canViewAuditLogs?: boolean;
  };
  students: StudentProfile[];
  notes: Array<StudentNote & { studentName?: string }>;
  calls: CallRecord[];
  tasks?: TaskRecord[];
  centers?: CenterRecord[];
  notifications: AppNotification[];
  knowledgeBase: KnowledgeBaseItem[];
  users?: SearchableUserRecord[];
  institutions?: SearchableInstitutionRecord[];
}

interface ModuleDefinition {
  id: SearchNavTab;
  title: string;
  subtitle: string;
  keywords: string;
  badge: string;
  adminOnly?: boolean;
  adminSection?: SearchAdminSection;
}

const MODULE_DEFINITIONS: ModuleDefinition[] = [
  {
    id: 'copilot',
    title: 'Live Co-Pilot',
    subtitle: 'Real-time dual-channel AI call co-pilot, live mic transcription, and objection handling.',
    keywords: 'live copilot workspace call simulator transcript mic assistant pre-call brief',
    badge: 'WORKSPACE',
  },
  {
    id: 'recording',
    title: 'Analyze Recording',
    subtitle: 'Upload pre-recorded counseling calls for Gemini transcription, summary, and coaching feedback.',
    keywords: 'analyze recording upload audio mp3 wav m4a transcript call review',
    badge: 'WORKSPACE',
  },
  {
    id: 'students',
    title: 'Student Profiles',
    subtitle: 'Manage prospective leads, active student dossiers, pre-call plans, and call histories.',
    keywords: 'student profiles leads crm dossier contact history admission deadline',
    badge: 'STUDENT MGMT',
  },
  {
    id: 'radar',
    title: 'Success Radar',
    subtitle: 'Track counselor commitments, follow-up deadlines, pending promises, and at-risk students.',
    keywords: 'success radar tasks promises commitments follow-ups at risk overdue',
    badge: 'STUDENT MGMT',
  },
  {
    id: 'analytics',
    title: 'Centre Intelligence',
    subtitle: 'Cross-campus analytics, objection trends, and verified institutional knowledge base.',
    keywords: 'centre intelligence analytics objections campus metrics knowledge base fees hostel',
    badge: 'INTELLIGENCE',
  },
  {
    id: 'blueprint',
    title: 'FastAPI Blueprint',
    subtitle: 'Backend architecture reference, API routes, and counselor playbook documentation.',
    keywords: 'fastapi blueprint architecture api backend endpoints docs',
    badge: 'INTELLIGENCE',
  },
  {
    id: 'notifications',
    title: 'Notifications',
    subtitle: 'Review approaching deadlines, overdue follow-ups, and counselor reminder thresholds.',
    keywords: 'notifications alerts deadlines reminders follow-ups overdue',
    badge: 'ACTIVITY',
  },
  {
    id: 'admin',
    title: 'Admin Dashboard',
    subtitle: 'Platform administration, user access, institutions, invitations, permissions, and audit logs.',
    keywords: 'admin dashboard super admin users roles permissions institutions invitations audit logs',
    badge: 'ADMIN',
    adminOnly: true,
    adminSection: 'overview',
  },
];

export function searchWorkspaceDataset(input: SearchDatasetInput): SearchResponse {
  const startedAt = Date.now();
  const { query, category, limit, offset, actor } = input;
  const studentById = new Map<string, StudentProfile>();
  for (const st of input.students) {
    studentById.set(st.id, st);
  }

  const allMatches: SearchResultItem[] = [];

  // 1. Students & Leads
  for (const st of input.students) {
    const match = evaluateRecordMatch(query, [
      { name: 'id', value: st.id, kind: 'id' },
      { name: 'name', value: st.name, kind: 'primary' },
      { name: 'email', value: st.email, kind: 'contact' },
      { name: 'phone', value: st.phone, kind: 'contact' },
      { name: 'parentName', value: st.parentName, kind: 'meta' },
      { name: 'preferredCourse', value: st.preferredCourse, kind: 'meta' },
      { name: 'campus', value: st.campus, kind: 'meta' },
      { name: 'leadStatus', value: st.leadStatus, kind: 'meta' },
      { name: 'assignedCounselor', value: st.assignedCounselor, kind: 'meta' },
      { name: 'preferredLanguage', value: st.preferredLanguage, kind: 'meta' },
      { name: 'preCallBrief', value: st.preCallBrief, kind: 'body' },
      { name: 'leadRationale', value: st.leadRationale, kind: 'body' },
    ]);
    if (!match) continue;

    const categoryLabel = st.profileCategory === 'lead' ? 'Lead' : 'Student';
    const snippetText =
      match.matchedField === 'preCallBrief' || match.matchedField === 'leadRationale'
        ? buildExcerpt(match.matchedSnippetSource, query)
        : st.preCallBrief
        ? buildExcerpt(st.preCallBrief, query, 120)
        : undefined;

    allMatches.push({
      id: `student:${st.id}`,
      category: 'students',
      title: st.name,
      subtitle: `${st.id} · ${st.preferredCourse} · ${st.campus}`,
      snippet: snippetText,
      badge: `${categoryLabel} · ${st.leadStatus}`,
      meta: [st.email, st.assignedCounselor].filter(Boolean).join(' · '),
      score: match.score,
      matchedField: match.matchedField,
      target: {
        tab: 'students',
        studentId: st.id,
        highlightTerm: query,
      },
    });

    // Derive Application Deadline hit if deadline is present and matches query or student name
    if (st.applicationDeadline) {
      const deadlineMatch = evaluateRecordMatch(query, [
        { name: 'title', value: `Application Deadline — ${st.name}`, kind: 'primary' },
        { name: 'deadline', value: st.applicationDeadline, kind: 'meta' },
        { name: 'course', value: st.preferredCourse, kind: 'meta' },
        { name: 'studentId', value: st.id, kind: 'id' },
      ]);
      if (deadlineMatch) {
        allMatches.push({
          id: `deadline:student:${st.id}`,
          category: 'deadlines',
          title: `Application Deadline — ${st.name}`,
          subtitle: `${st.preferredCourse} · ${st.campus}`,
          snippet: `Deadline: ${st.applicationDeadline} (${st.leadStatus} priority)`,
          badge: 'DEADLINE',
          meta: st.applicationDeadline,
          score: Math.max(120, deadlineMatch.score - 35),
          matchedField: deadlineMatch.matchedField,
          target: {
            tab: 'students',
            studentId: st.id,
            highlightTerm: query,
          },
        });
      }
    }
  }

  // 2. Student-wise Notes
  for (const note of input.notes) {
    if (!note.content || !note.content.trim()) continue;
    const linkedStudent = studentById.get(note.studentId);
    const resolvedName = note.studentName || linkedStudent?.name || note.studentId;
    const match = evaluateRecordMatch(query, [
      { name: 'noteId', value: note.noteId, kind: 'id' },
      { name: 'studentId', value: note.studentId, kind: 'id' },
      { name: 'studentName', value: resolvedName, kind: 'meta' },
      { name: 'content', value: note.content, kind: 'body' },
    ]);
    if (!match) continue;

    allMatches.push({
      id: `note:${note.studentId}:${note.noteId}`,
      category: 'notes',
      title: `Counselor Notes — ${resolvedName}`,
      subtitle: `${note.studentId}${linkedStudent?.preferredCourse ? ` · ${linkedStudent.preferredCourse}` : ''}`,
      snippet: buildExcerpt(note.content, query, 145),
      badge: 'NOTEPAD',
      meta: note.updatedAt ? `Updated ${note.updatedAt.slice(0, 10)}` : undefined,
      score: match.score,
      matchedField: match.matchedField,
      target: {
        tab: 'students',
        studentId: note.studentId,
        openNotepad: true,
        highlightTerm: query,
      },
    });
  }

  // 3. Calls, Recordings & Embedded Tasks / Commitments
  for (const call of input.calls) {
    const linkedStudent = studentById.get(call.studentId);
    const studentName = linkedStudent?.name || call.studentId;
    const transcriptCombined = typeof call.transcript === 'string' ? call.transcript : '';
    const summaryCombined = (call.summaryBullets ?? []).join(' · ');
    const pendingCombined = (call.pendingQueries ?? []).join(' · ');
    const concernsCombined = (call.concernsAndObjections ?? [])
      .map((c) => `${c.topic}: ${c.detail}`)
      .join(' · ');
    const interestsCombined = (call.studentInterests ?? []).join(' · ');

    const callMatch = evaluateRecordMatch(query, [
      { name: 'id', value: call.id, kind: 'id' },
      { name: 'studentId', value: call.studentId, kind: 'id' },
      { name: 'studentName', value: studentName, kind: 'meta' },
      { name: 'title', value: `Call with ${studentName} (${call.source})`, kind: 'primary' },
      { name: 'date', value: call.date, kind: 'meta' },
      { name: 'counselorName', value: call.counselorName, kind: 'meta' },
      { name: 'campus', value: call.campus, kind: 'meta' },
      { name: 'detectedLanguage', value: call.detectedLanguage, kind: 'meta' },
      { name: 'studentInterests', value: interestsCombined, kind: 'meta' },
      { name: 'summaryBullets', value: summaryCombined, kind: 'body' },
      { name: 'pendingQueries', value: pendingCombined, kind: 'body' },
      { name: 'concernsAndObjections', value: concernsCombined, kind: 'body' },
      { name: 'transcript', value: transcriptCombined, kind: 'body' },
    ]);

    if (callMatch) {
      let snippetSource = summaryCombined || pendingCombined || concernsCombined || transcriptCombined;
      if (callMatch.matchedField === 'transcript') {
        const lines = transcriptCombined.split(/\r?\n/).filter(Boolean);
        const matchingLine = lines.find((line) =>
          evaluateRecordMatch(query, [{ name: 'turn', value: line, kind: 'body' }])
        );
        if (matchingLine) {
          snippetSource = matchingLine;
        }
      } else if (callMatch.matchedField === 'pendingQueries') {
        snippetSource = pendingCombined;
      } else if (callMatch.matchedField === 'concernsAndObjections') {
        snippetSource = concernsCombined;
      }

      allMatches.push({
        id: `call:${call.id}`,
        category: 'calls',
        title: `${studentName} — ${call.source}`,
        subtitle: `${call.date} · ${call.counselorName} · ${call.campus}`,
        snippet: snippetSource ? buildExcerpt(snippetSource, query, 145) : undefined,
        badge: call.atRiskFlag ? 'AT RISK CALL' : call.detectedLanguage,
        meta: `${call.id} · ${Math.max(1, Math.round((call.durationSec || 60) / 60))}m`,
        score: callMatch.score,
        matchedField: callMatch.matchedField,
        target: {
          tab: 'students',
          studentId: call.studentId,
          callId: call.id,
          highlightTerm: query,
        },
      });
    }

    // Embedded commitments -> Tasks & Follow-ups
    for (const cm of call.commitments ?? []) {
      const taskMatch = evaluateRecordMatch(query, [
        { name: 'id', value: cm.id, kind: 'id' },
        { name: 'promise', value: cm.promise, kind: 'primary' },
        { name: 'studentName', value: studentName, kind: 'meta' },
        { name: 'studentId', value: call.studentId, kind: 'id' },
        { name: 'owner', value: cm.owner, kind: 'meta' },
        { name: 'deadline', value: cm.deadline, kind: 'meta' },
        { name: 'status', value: cm.status, kind: 'meta' },
      ]);
      if (!taskMatch) continue;

      const isCompleted = String(cm.status).toLowerCase() === 'completed';
      allMatches.push({
        id: `task:${call.id}:${cm.id}`,
        category: 'tasks',
        title: cm.promise,
        subtitle: `Student: ${studentName} · Owner: ${cm.owner}`,
        snippet: `Due: ${cm.deadline} · Status: ${String(cm.status).toUpperCase()}`,
        badge: isCompleted ? 'COMPLETED' : 'TASK',
        meta: cm.deadline,
        score: taskMatch.score,
        matchedField: taskMatch.matchedField,
        target: {
          tab: 'students',
          studentId: call.studentId,
          callId: call.id,
          commitmentId: cm.id,
          highlightTerm: query,
        },
      });
    }

    // Follow-up recommendations window if present
    if (call.followupRecommendations?.bestTimeToCall) {
      const fuMatch = evaluateRecordMatch(query, [
        {
          name: 'followUp',
          value: `Follow-up call (${call.followupRecommendations.bestTimeToCall}) — ${studentName}`,
          kind: 'primary',
        },
        {
          name: 'talkingPoints',
          value: (call.followupRecommendations.openingTalkingPoints ?? []).join(' · '),
          kind: 'body',
        },
        { name: 'studentId', value: call.studentId, kind: 'id' },
      ]);
      if (fuMatch) {
        allMatches.push({
          id: `followup:${call.id}`,
          category: 'tasks',
          title: `Follow-up Plan — ${studentName}`,
          subtitle: `Recommended: ${call.followupRecommendations.bestTimeToCall}`,
          snippet: buildExcerpt(
            (call.followupRecommendations.openingTalkingPoints ?? []).join(' · '),
            query,
            135
          ),
          badge: 'FOLLOW-UP',
          meta: call.date,
          score: Math.max(100, fuMatch.score - 25),
          matchedField: fuMatch.matchedField,
          target: {
            tab: 'students',
            studentId: call.studentId,
            callId: call.id,
            highlightTerm: query,
          },
        });
      }
    }
  }

  // 3b. Standalone Tasks & Assignments
  for (const t of input.tasks ?? []) {
    const taskMatch = evaluateRecordMatch(query, [
      { name: 'id', value: t.id, kind: 'id' },
      { name: 'title', value: t.title, kind: 'primary' },
      { name: 'description', value: t.description, kind: 'body' },
      { name: 'studentName', value: t.studentName, kind: 'meta' },
      { name: 'studentId', value: t.studentId, kind: 'id' },
      { name: 'assignedToName', value: t.assignedToName, kind: 'meta' },
      { name: 'centerName', value: t.centerName, kind: 'meta' },
      { name: 'priority', value: t.priority, kind: 'meta' },
      { name: 'status', value: t.status, kind: 'meta' },
      { name: 'dueDate', value: t.dueDate, kind: 'meta' },
    ]);
    if (!taskMatch) continue;

    allMatches.push({
      id: `assigned-task:${t.id}`,
      category: 'tasks',
      title: t.title,
      subtitle: `${t.studentName} · ${t.centerName} · Assigned to ${t.assignedToName}`,
      snippet: `Due ${t.dueDate}${t.dueTime ? ` ${t.dueTime}` : ''} · Priority: ${t.priority.toUpperCase()}`,
      badge: t.status.replace('_', ' ').toUpperCase(),
      meta: t.dueDate,
      score: taskMatch.score + 15,
      matchedField: taskMatch.matchedField,
      target: {
        tab: 'students',
        studentId: t.studentId,
        highlightTerm: query,
      },
    });
  }

  // 3c. Authorized Counseling Centers
  for (const ctr of input.centers ?? []) {
    const ctrMatch = evaluateRecordMatch(query, [
      { name: 'id', value: ctr.id, kind: 'id' },
      { name: 'code', value: ctr.code, kind: 'id' },
      { name: 'name', value: ctr.name, kind: 'primary' },
      { name: 'location', value: ctr.location, kind: 'meta' },
      { name: 'description', value: ctr.description, kind: 'body' },
    ]);
    if (!ctrMatch) continue;

    allMatches.push({
      id: `center:${ctr.id}`,
      category: 'resources',
      title: `${ctr.name} Center (${ctr.code})`,
      subtitle: ctr.location,
      snippet: ctr.description || undefined,
      badge: ctr.status === 'inactive' ? 'INACTIVE CENTER' : 'CENTER',
      score: ctrMatch.score,
      matchedField: ctrMatch.matchedField,
      target: {
        tab: 'students',
        highlightTerm: ctr.name,
      },
    });
  }

  // 4. Persisted Notifications & Deadlines
  for (const n of input.notifications) {
    const notifId = n.notificationId;
    const notifMatch = evaluateRecordMatch(query, [
      { name: 'notificationId', value: notifId, kind: 'id' },
      { name: 'title', value: n.title, kind: 'primary' },
      { name: 'studentName', value: n.studentName, kind: 'meta' },
      { name: 'studentId', value: n.studentId, kind: 'id' },
      { name: 'type', value: n.type.replace(/_/g, ' '), kind: 'meta' },
      { name: 'dueLabel', value: n.dueLabel, kind: 'meta' },
      { name: 'priority', value: n.priority, kind: 'meta' },
      { name: 'description', value: n.description, kind: 'body' },
    ]);
    if (!notifMatch) continue;

    allMatches.push({
      id: `notif:${notifId}`,
      category: 'deadlines',
      title: n.title,
      subtitle: `${n.studentName} · ${n.dueLabel}`,
      snippet: buildExcerpt(n.description, query, 130),
      badge: n.readAt ? 'READ' : n.priority.toUpperCase(),
      meta: n.dueLabel,
      score: notifMatch.score,
      matchedField: notifMatch.matchedField,
      target: {
        tab: 'notifications',
        studentId: n.studentId,
        notificationId: notifId,
        highlightTerm: query,
      },
    });
  }

  // 5. Navigation & Dashboard Modules (Permission Filtered)
  for (const mod of MODULE_DEFINITIONS) {
    if (mod.adminOnly && !actor.canAccessAdmin) continue;
    const navMatch = evaluateRecordMatch(query, [
      { name: 'id', value: mod.id, kind: 'id' },
      { name: 'title', value: mod.title, kind: 'primary' },
      { name: 'subtitle', value: mod.subtitle, kind: 'meta' },
      { name: 'keywords', value: mod.keywords, kind: 'body' },
    ]);
    if (!navMatch) continue;

    allMatches.push({
      id: `nav:${mod.id}`,
      category: 'navigation',
      title: mod.title,
      subtitle: mod.subtitle,
      badge: mod.badge,
      meta: 'Module',
      score: navMatch.score - 15,
      matchedField: navMatch.matchedField,
      target: {
        tab: mod.id,
        adminSection: mod.adminSection,
        highlightTerm: query,
      },
    });
  }

  // Admin sub-sections for authorized admins
  if (actor.canAccessAdmin) {
    const adminSubsections: Array<{
      section: SearchAdminSection;
      title: string;
      keywords: string;
      allowed: boolean;
    }> = [
      {
        section: 'users',
        title: 'Admin · User Management',
        keywords: 'manage users add invite disable delete counselors',
        allowed: actor.canViewUsers,
      },
      {
        section: 'institutions',
        title: 'Admin · Institutions Directory',
        keywords: 'institutions campuses college centres isolation',
        allowed: actor.canViewInstitutions,
      },
      {
        section: 'audit',
        title: 'Admin · Activity Audit Logs',
        keywords: 'audit logs activity security history promotions',
        allowed: Boolean(actor.canViewAuditLogs),
      },
    ];
    for (const sub of adminSubsections) {
      if (!sub.allowed) continue;
      const m = evaluateRecordMatch(query, [
        { name: 'title', value: sub.title, kind: 'primary' },
        { name: 'keywords', value: sub.keywords, kind: 'body' },
      ]);
      if (!m) continue;
      allMatches.push({
        id: `nav:admin:${sub.section}`,
        category: 'navigation',
        title: sub.title,
        subtitle: 'Open Super Admin console section',
        badge: 'ADMIN',
        score: m.score - 25,
        matchedField: m.matchedField,
        target: {
          tab: 'admin',
          adminSection: sub.section,
          highlightTerm: query,
        },
      });
    }
  }

  // 6. Knowledge Base & Authorized Admin Resources (Users / Institutions)
  for (const kb of input.knowledgeBase) {
    const kbMatch = evaluateRecordMatch(query, [
      { name: 'id', value: kb.id, kind: 'id' },
      { name: 'title', value: kb.title, kind: 'primary' },
      { name: 'campus', value: kb.campus, kind: 'meta' },
      { name: 'category', value: kb.category, kind: 'meta' },
      { name: 'content', value: kb.content, kind: 'body' },
    ]);
    if (!kbMatch) continue;

    allMatches.push({
      id: `kb:${kb.id}`,
      category: 'resources',
      title: kb.title,
      subtitle: `${kb.campus} · ${kb.category}`,
      snippet: buildExcerpt(kb.content, query, 140),
      badge: 'KNOWLEDGE BASE',
      meta: kb.updatedAt,
      score: kbMatch.score,
      matchedField: kbMatch.matchedField,
      target: {
        tab: 'analytics',
        kbCampus: kb.campus,
        highlightTerm: query,
      },
    });
  }

  if (actor.canAccessAdmin && actor.canViewInstitutions && input.institutions) {
    for (const inst of input.institutions) {
      // Strictly enforce institution boundary for non-super_admin
      if (
        actor.role !== 'super_admin' &&
        actor.institutionId &&
        inst.id !== actor.institutionId
      ) {
        continue;
      }
      const instMatch = evaluateRecordMatch(query, [
        { name: 'id', value: inst.id, kind: 'id' },
        { name: 'code', value: inst.code, kind: 'id' },
        { name: 'name', value: inst.name, kind: 'primary' },
        { name: 'campuses', value: (inst.campuses ?? []).join(' '), kind: 'meta' },
      ]);
      if (!instMatch) continue;

      allMatches.push({
        id: `inst:${inst.id}`,
        category: 'resources',
        title: inst.name,
        subtitle: `Code: ${inst.code}${inst.campuses?.length ? ` · ${(inst.campuses ?? []).join(', ')}` : ''}`,
        badge: inst.status === 'inactive' ? 'INACTIVE INST' : 'INSTITUTION',
        score: instMatch.score,
        matchedField: instMatch.matchedField,
        target: {
          tab: 'admin',
          adminSection: 'institutions',
          adminSearchTerm: inst.name,
          highlightTerm: query,
        },
      });
    }
  }

  if (actor.canAccessAdmin && actor.canViewUsers && input.users) {
    for (const u of input.users) {
      // Non-super_admin admins only see users in their own institution
      if (
        actor.role !== 'super_admin' &&
        actor.institutionId &&
        u.institutionId !== actor.institutionId
      ) {
        continue;
      }
      const userMatch = evaluateRecordMatch(query, [
        { name: 'uid', value: u.uid, kind: 'id' },
        { name: 'name', value: u.name, kind: 'primary' },
        { name: 'email', value: u.email, kind: 'contact' },
        { name: 'role', value: u.role, kind: 'meta' },
        { name: 'institutionName', value: u.institutionName ?? u.institutionId ?? '', kind: 'meta' },
      ]);
      if (!userMatch) continue;

      allMatches.push({
        id: `user:${u.uid}`,
        category: 'resources',
        title: u.name || u.email,
        subtitle: `${u.email} · ${u.role.replace('_', ' ')}`,
        badge: u.isDisabled ? 'DISABLED USER' : 'PLATFORM USER',
        meta: u.institutionName || u.institutionId || undefined,
        score: userMatch.score,
        matchedField: userMatch.matchedField,
        target: {
          tab: 'admin',
          adminSection: 'users',
          adminSearchTerm: u.email || u.name,
          highlightTerm: query,
        },
      });
    }
  }

  // Sort globally by relevance score descending, then title alphabetically
  allMatches.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));

  // Category counts across full matched set
  const countMap = new Map<SearchCategory, number>();
  for (const cat of SEARCH_CATEGORY_ORDER) {
    countMap.set(cat, 0);
  }
  for (const item of allMatches) {
    countMap.set(item.category, (countMap.get(item.category) ?? 0) + 1);
  }
  const categoryCounts: SearchCategoryCount[] = SEARCH_CATEGORY_ORDER.map((cat) => ({
    category: cat,
    label: SEARCH_CATEGORY_LABELS[cat],
    count: countMap.get(cat) ?? 0,
  })).filter((entry) => entry.count > 0);

  const filtered = category
    ? allMatches.filter((item) => item.category === category)
    : allMatches;

  const safeOffset = Math.max(0, offset);
  const safeLimit = Math.min(Math.max(1, limit), 50);
  const pageItems = filtered.slice(safeOffset, safeOffset + safeLimit);

  return {
    query,
    totalCount: filtered.length,
    returnedCount: pageItems.length,
    hasMore: safeOffset + pageItems.length < filtered.length,
    offset: safeOffset,
    limit: safeLimit,
    tookMs: Date.now() - startedAt,
    categoryCounts,
    results: pageItems,
  };
}
