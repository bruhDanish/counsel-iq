import type {
  AppNotification,
  CallRecord,
  KnowledgeBaseItem,
  NotificationBucket,
  NotificationPriority,
  NotificationSettings,
  StudentProfile,
  TaskRecord,
} from '../types';

export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
  followUpHoursBefore: 24,
  deadlineDaysBefore: 7,
  urgentDeadlineHoursBefore: 24,
};

const IST_OFFSET_MS = 330 * 60 * 1000;

const MONTHS: Record<string, number> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

interface IstParts {
  year: number;
  month: number;
  day: number;
  hours: number;
  minutes: number;
}

export function toIstParts(date: Date): IstParts {
  const shifted = new Date(date.getTime() + IST_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth(),
    day: shifted.getUTCDate(),
    hours: shifted.getUTCHours(),
    minutes: shifted.getUTCMinutes(),
  };
}

function makeIstDate(year: number, month: number, day: number, hours = 18, minutes = 0): Date {
  return new Date(Date.UTC(year, month, day, hours, minutes, 0) - IST_OFFSET_MS);
}

function istDayIndex(date: Date): number {
  const p = toIstParts(date);
  return Math.floor(Date.UTC(p.year, p.month, p.day) / 86_400_000);
}

function clampStr(raw: string, maxLen: number, fallback = ''): string {
  const s = (raw || fallback).trim();
  if (!s) return fallback;
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

function slugifyIdPart(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48) || 'item';
}

function parseTimeOfDay(text: string): { hours: number; minutes: number } | null {
  const m12 = text.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i);
  if (m12) {
    let h = Number.parseInt(m12[1], 10);
    const min = m12[2] ? Number.parseInt(m12[2], 10) : 0;
    const meridiem = m12[3].toLowerCase();
    if (meridiem === 'pm' && h < 12) h += 12;
    if (meridiem === 'am' && h === 12) h = 0;
    return { hours: h, minutes: min };
  }
  const m24 = text.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  if (m24) {
    return {
      hours: Number.parseInt(m24[1], 10),
      minutes: Number.parseInt(m24[2], 10),
    };
  }
  return null;
}

/**
 * Parses explicit or relative date strings in consistent Asia/Kolkata (IST) time.
 */
export function parseCounselDate(raw: string, anchorDate: Date): Date | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  const anchorParts = toIstParts(anchorDate);
  const parsedTime = parseTimeOfDay(trimmed);

  // 1. ISO date: YYYY-MM-DD (optional HH:mm)
  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{2}):(\d{2}))?/);
  if (isoMatch) {
    const year = Number.parseInt(isoMatch[1], 10);
    const month = Number.parseInt(isoMatch[2], 10) - 1;
    const day = Number.parseInt(isoMatch[3], 10);
    const hours = isoMatch[4] ? Number.parseInt(isoMatch[4], 10) : (parsedTime?.hours ?? 23);
    const minutes = isoMatch[5] ? Number.parseInt(isoMatch[5], 10) : (parsedTime?.minutes ?? 59);
    return makeIstDate(year, month, day, hours, minutes);
  }

  // 2. Relative keywords
  if (lower.includes('yesterday') || lower.startsWith('overdue')) {
    return makeIstDate(
      anchorParts.year,
      anchorParts.month,
      anchorParts.day - 1,
      parsedTime?.hours ?? 17,
      parsedTime?.minutes ?? 0
    );
  }
  if (lower.includes('today') || lower.includes('immediate')) {
    return makeIstDate(
      anchorParts.year,
      anchorParts.month,
      anchorParts.day,
      parsedTime?.hours ?? (lower.includes('immediate') ? anchorParts.hours : 18),
      parsedTime?.minutes ?? (lower.includes('immediate') ? anchorParts.minutes : 0)
    );
  }
  if (lower.includes('tomorrow')) {
    return makeIstDate(
      anchorParts.year,
      anchorParts.month,
      anchorParts.day + 1,
      parsedTime?.hours ?? 11,
      parsedTime?.minutes ?? 0
    );
  }

  // 3. "Dec 11, 2026" or "Dec 6, 3:00 PM"
  const monthFirst = trimmed.match(
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:,?\s*(\d{4}))?/i
  );
  if (monthFirst) {
    const month = MONTHS[monthFirst[1].toLowerCase()];
    const day = Number.parseInt(monthFirst[2], 10);
    const year = monthFirst[3] ? Number.parseInt(monthFirst[3], 10) : anchorParts.year;
    if (month !== undefined && day >= 1 && day <= 31) {
      return makeIstDate(year, month, day, parsedTime?.hours ?? 23, parsedTime?.minutes ?? 59);
    }
  }

  // 4. "10 December 2026" or "12 Dec"
  const dayFirst = trimmed.match(
    /\b(\d{1,2})\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?:,?\s*(\d{4}))?/i
  );
  if (dayFirst) {
    const day = Number.parseInt(dayFirst[1], 10);
    const month = MONTHS[dayFirst[2].toLowerCase()];
    const year = dayFirst[3] ? Number.parseInt(dayFirst[3], 10) : anchorParts.year;
    if (month !== undefined && day >= 1 && day <= 31) {
      return makeIstDate(year, month, day, parsedTime?.hours ?? 23, parsedTime?.minutes ?? 59);
    }
  }

  return null;
}

export function formatIstDueLabel(date: Date, includeTime = true): string {
  const parts = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    ...(includeTime ? { hour: 'numeric', minute: '2-digit' } : {}),
  }).format(date);
  return parts;
}

export function formatRelativeTime(dueIso: string, now = new Date()): string {
  if (!dueIso) return 'Action needed';
  const target = new Date(dueIso);
  if (Number.isNaN(target.getTime())) return 'Scheduled';

  const diffMs = target.getTime() - now.getTime();
  const absMin = Math.round(Math.abs(diffMs) / 60_000);

  if (absMin < 1) return 'Due now';
  if (absMin < 60) {
    return diffMs < 0 ? `${absMin}m overdue` : `In ${absMin}m`;
  }
  const absHours = Math.round(absMin / 60);
  if (absHours < 48) {
    return diffMs < 0 ? `${absHours}h overdue` : `In ${absHours}h`;
  }
  const absDays = Math.round(absHours / 24);
  return diffMs < 0 ? `${absDays}d overdue` : `In ${absDays}d`;
}

function classifyBucket(dueDate: Date | null, now: Date, forceOverdue = false): NotificationBucket {
  if (forceOverdue) return 'overdue';
  if (!dueDate) return 'upcoming';
  if (dueDate.getTime() < now.getTime()) return 'overdue';

  const dayDiff = istDayIndex(dueDate) - istDayIndex(now);
  if (dayDiff < 0) return 'overdue';
  if (dayDiff === 0) return 'today';
  if (dayDiff === 1) return 'tomorrow';
  return 'upcoming';
}

function extractKbDeadline(kb: KnowledgeBaseItem, now: Date): { date: Date; rawLabel: string } | null {
  if (kb.category !== 'Admissions') return null;
  const deadlineMatch = kb.content.match(
    /deadline\s+is\s+((?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2}(?:,?\s*\d{4})?|\d{4}-\d{2}-\d{2}|\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*(?:,?\s*\d{4})?)/i
  );
  if (!deadlineMatch) return null;
  const parsed = parseCounselDate(deadlineMatch[1], now);
  if (!parsed) return null;
  return { date: parsed, rawLabel: deadlineMatch[1] };
}

export function deriveEligibleNotifications(params: {
  students: StudentProfile[];
  calls: CallRecord[];
  knowledgeBase: KnowledgeBaseItem[];
  tasks?: TaskRecord[];
  settings: NotificationSettings;
  userId: string;
  now?: Date;
}): AppNotification[] {
  const { students, calls, knowledgeBase, tasks = [], settings, userId } = params;
  const now = params.now ?? new Date();
  const nowIso = now.toISOString();
  const studentMap = new Map(students.map((s) => [s.id, s]));
  const items: AppNotification[] = [];

  // 1. Student follow-ups & individual application deadlines
  for (const student of students) {
    if (student.nextFollowUp && student.nextFollowUp.trim()) {
      const parsedFollowUp = parseCounselDate(student.nextFollowUp, now);
      const explicitOverdue = student.nextFollowUp.toLowerCase().includes('overdue');
      const hoursUntil = parsedFollowUp ? (parsedFollowUp.getTime() - now.getTime()) / 3_600_000 : null;
      const isOverdue = explicitOverdue || (hoursUntil !== null && hoursUntil < 0);
      const isEligible =
        isOverdue ||
        (hoursUntil !== null && hoursUntil <= settings.followUpHoursBefore);

      if (isEligible) {
        const bucket = classifyBucket(parsedFollowUp, now, isOverdue);
        const dayDiff = parsedFollowUp ? istDayIndex(parsedFollowUp) - istDayIndex(now) : 0;

        let title = 'FOLLOW-UP DUE SOON';
        if (isOverdue) {
          title = 'OVERDUE FOLLOW-UP';
        } else if (dayDiff === 0) {
          title = 'FOLLOW-UP DUE TODAY';
        } else if (dayDiff === 1) {
          title = 'FOLLOW-UP DUE TOMORROW';
        }

        const priority: NotificationPriority = isOverdue
          ? 'urgent'
          : dayDiff === 0
            ? 'high'
            : 'medium';

        items.push({
          notificationId: clampStr(`followup__${student.id}__${slugifyIdPart(student.nextFollowUp)}`, 160),
          userId,
          studentId: clampStr(student.id, 100),
          studentName: clampStr(student.name, 120, 'Student'),
          relatedTaskId: clampStr(`nextFollowUp:${slugifyIdPart(student.nextFollowUp)}`, 160),
          type: isOverdue ? 'overdue' : 'followup',
          title: clampStr(title, 160),
          description: clampStr(`Follow up on ${student.preferredCourse} (${student.campus}) — ${student.nextFollowUp}.`, 500),
          dueAt: clampStr(parsedFollowUp ? parsedFollowUp.toISOString() : nowIso, 60),
          dueLabel: clampStr(parsedFollowUp ? formatIstDueLabel(parsedFollowUp) : student.nextFollowUp, 120),
          bucket,
          createdAt: clampStr(nowIso, 60),
          readAt: null,
          status: 'unread',
          priority,
          actionLabel: isOverdue ? 'View Follow-up' : 'View Student',
        });
      }
    }

    if (student.applicationDeadline && student.applicationDeadline.trim()) {
      const parsedDeadline = parseCounselDate(student.applicationDeadline, now);
      if (parsedDeadline) {
        const hoursUntil = (parsedDeadline.getTime() - now.getTime()) / 3_600_000;
        const daysUntil = hoursUntil / 24;
        const isOverdue = hoursUntil < 0;

        if (isOverdue || daysUntil <= settings.deadlineDaysBefore) {
          const isUrgentWindow = !isOverdue && hoursUntil <= settings.urgentDeadlineHoursBefore;
          const bucket = classifyBucket(parsedDeadline, now, isOverdue);
          items.push({
            notificationId: clampStr(`deadline__${student.id}__${slugifyIdPart(student.applicationDeadline)}`, 160),
            userId,
            studentId: clampStr(student.id, 100),
            studentName: clampStr(student.name, 120, 'Student'),
            relatedTaskId: clampStr(`applicationDeadline:${slugifyIdPart(student.applicationDeadline)}`, 160),
            type: isOverdue ? 'overdue' : 'deadline',
            title: isOverdue
              ? 'APPLICATION DEADLINE PASSED'
              : isUrgentWindow
                ? 'APPLICATION DEADLINE IN 24H'
                : 'APPLICATION DEADLINE APPROACHING',
            description: clampStr(`${student.preferredCourse} (${student.campus}) admission deadline.`, 500),
            dueAt: clampStr(parsedDeadline.toISOString(), 60),
            dueLabel: clampStr(formatIstDueLabel(parsedDeadline, false), 120),
            bucket,
            createdAt: clampStr(nowIso, 60),
            readAt: null,
            status: 'unread',
            priority: isOverdue || isUrgentWindow ? 'urgent' : 'high',
            actionLabel: 'View Student',
          });
        }
      }
    }

    // Important pending escalation tasks already represented by atRiskFlag
    if (student.atRiskFlag && student.atRiskReason.trim()) {
      items.push({
        notificationId: clampStr(`task__${student.id}__at_risk`, 160),
        userId,
        studentId: clampStr(student.id, 100),
        studentName: clampStr(student.name, 120, 'Student'),
        relatedTaskId: 'atRiskEscalation',
        type: 'task',
        title: 'AT-RISK ESCALATION PENDING',
        description: clampStr(student.atRiskReason, 500, 'At-risk student requires attention.'),
        dueAt: clampStr(nowIso, 60),
        dueLabel: 'Immediate intervention',
        bucket: 'today',
        createdAt: clampStr(nowIso, 60),
        readAt: null,
        status: 'unread',
        priority: 'urgent',
        actionLabel: 'View Student',
      });
    }
  }

  // 2. Call commitments (skip Completed tasks!)
  for (const call of calls) {
    const student = studentMap.get(call.studentId);
    if (!student) continue;

    const callAnchor = parseCounselDate(call.date, now) ?? now;
    for (const cm of call.commitments) {
      if (cm.status === 'Completed') continue;

      const cmAnchor = parseCounselDate(cm.createdAt, callAnchor) ?? callAnchor;
      const parsedDeadline = parseCounselDate(cm.deadline, cmAnchor);
      const isPast = parsedDeadline ? parsedDeadline.getTime() < now.getTime() : false;
      const isOverdue = cm.status === 'Overdue' || isPast;
      const hoursUntil = parsedDeadline ? (parsedDeadline.getTime() - now.getTime()) / 3_600_000 : null;

      // Only generate active notifications for overdue commitments or commitments within configured window
      const withinWindow =
        hoursUntil === null || hoursUntil <= settings.deadlineDaysBefore * 24;
      if (!isOverdue && !withinWindow) continue;

      const bucket = classifyBucket(parsedDeadline, now, isOverdue);
      items.push({
        notificationId: clampStr(`commitment__${call.id}__${cm.id}`, 160),
        userId,
        studentId: clampStr(student.id, 100),
        studentName: clampStr(student.name, 120, 'Student'),
        relatedTaskId: clampStr(cm.id, 160, 'commitment'),
        type: isOverdue ? 'overdue' : 'task',
        title: isOverdue ? 'OVERDUE FOLLOW-UP' : 'PENDING ADMISSIONS TASK',
        description: clampStr(`${cm.owner} commitment: ${cm.promise}`, 500, 'Pending counselor commitment.'),
        dueAt: parsedDeadline ? clampStr(parsedDeadline.toISOString(), 60) : '',
        dueLabel: clampStr(parsedDeadline ? formatIstDueLabel(parsedDeadline) : cm.deadline, 120),
        bucket,
        createdAt: clampStr(nowIso, 60),
        readAt: null,
        status: 'unread',
        priority: isOverdue ? 'urgent' : hoursUntil !== null && hoursUntil <= settings.followUpHoursBefore ? 'high' : 'medium',
        actionLabel: 'View Follow-up',
      });
    }
  }

  // 3. Institutional admission deadlines from Knowledge Base (e.g., NAT Phase 2 deadline)
  for (const kb of knowledgeBase) {
    const extracted = extractKbDeadline(kb, now);
    if (!extracted) continue;

    const hoursUntil = (extracted.date.getTime() - now.getTime()) / 3_600_000;
    const daysUntil = hoursUntil / 24;
    if (hoursUntil < -24 || daysUntil > settings.deadlineDaysBefore) continue;

    const isOverdue = hoursUntil < 0;
    const isUrgent = !isOverdue && hoursUntil <= settings.urgentDeadlineHoursBefore;

    const matchingStudents = students.filter((st) => {
      const campusMatch = kb.campus === 'All Campuses' || st.campus === kb.campus;
      // Avoid duplicating if student already has their own explicit deadline for the same date
      const hasOwnDeadline = Boolean(st.applicationDeadline?.trim());
      return campusMatch && !hasOwnDeadline && st.leadStatus !== 'Cold';
    });

    for (const student of matchingStudents) {
      const bucket = classifyBucket(extracted.date, now, isOverdue);
      items.push({
        notificationId: clampStr(`kb_deadline__${student.id}__${kb.id}__${slugifyIdPart(extracted.rawLabel)}`, 160),
        userId,
        studentId: clampStr(student.id, 100),
        studentName: clampStr(student.name, 120, 'Student'),
        relatedTaskId: clampStr(kb.id, 160, 'kb'),
        type: isOverdue ? 'overdue' : 'deadline',
        title: isOverdue
          ? 'APPLICATION DEADLINE PASSED'
          : isUrgent
            ? 'APPLICATION DEADLINE IN 24H'
            : 'APPLICATION DEADLINE APPROACHING',
        description: clampStr(`${kb.title} (${student.preferredCourse})`, 500),
        dueAt: clampStr(extracted.date.toISOString(), 60),
        dueLabel: clampStr(formatIstDueLabel(extracted.date, false), 120),
        bucket,
        createdAt: clampStr(nowIso, 60),
        readAt: null,
        status: 'unread',
        priority: isOverdue || isUrgent ? 'urgent' : 'high',
        actionLabel: 'View Student',
      });
    }
  }

  // 4. Assigned Counselor Tasks
  for (const task of tasks) {
    if (task.status === 'completed') continue;
    const dueParsed = parseCounselDate(
      task.dueTime ? `${task.dueDate} ${task.dueTime}` : task.dueDate,
      now
    );
    const hoursUntil = dueParsed ? (dueParsed.getTime() - now.getTime()) / 3_600_000 : null;
    const isOverdue = task.status === 'overdue' || (hoursUntil !== null && hoursUntil < 0);
    const isWithinWindow =
      isOverdue || (hoursUntil !== null && hoursUntil <= Math.max(settings.followUpHoursBefore, 72));
    if (!isWithinWindow) continue;

    const bucket = classifyBucket(dueParsed, now, isOverdue);
    const priority: NotificationPriority = isOverdue
      ? 'urgent'
      : task.priority === 'urgent' || task.priority === 'high'
        ? task.priority
        : 'medium';

    items.push({
      notificationId: clampStr(`task__${task.id}`, 160),
      userId,
      studentId: clampStr(task.studentId, 100),
      studentName: clampStr(task.studentName || 'Student', 120, 'Student'),
      relatedTaskId: clampStr(`task:${task.id}`, 160),
      centerId: task.centerId,
      type: isOverdue ? 'overdue' : 'task_assigned',
      title: clampStr(
        isOverdue ? `OVERDUE TASK: ${task.title}` : `TASK DUE: ${task.title}`,
        160
      ),
      description: clampStr(
        `Assigned to ${task.assignedToName} (${task.priority} priority)${task.description ? ` — ${task.description}` : ''}`,
        500
      ),
      dueAt: clampStr(dueParsed ? dueParsed.toISOString() : nowIso, 60),
      dueLabel: clampStr(
        dueParsed ? formatIstDueLabel(dueParsed, Boolean(task.dueTime)) : task.dueDate,
        120
      ),
      bucket,
      createdAt: clampStr(task.createdAt || nowIso, 60),
      readAt: null,
      status: 'unread',
      priority,
      actionLabel: 'View Lead Tasks',
    });
  }

  return items;
}

export function reconcileNotifications(
  derived: AppNotification[],
  stored: AppNotification[]
): {
  active: AppNotification[];
  upserts: AppNotification[];
  resolveIds: string[];
} {
  const storedById = new Map(stored.map((item) => [item.notificationId, item]));
  const derivedIds = new Set(derived.map((item) => item.notificationId));
  const upserts: AppNotification[] = [];
  const active: AppNotification[] = [];

  for (const item of derived) {
    const existing = storedById.get(item.notificationId);
    if (!existing) {
      upserts.push(item);
      active.push(item);
      continue;
    }

    const nextStatus = existing.status === 'resolved' ? 'unread' : existing.status;
    const nextReadAt = nextStatus === 'read' ? existing.readAt : null;

    const merged: AppNotification = {
      ...item,
      createdAt: existing.createdAt,
      readAt: nextReadAt,
      status: nextStatus,
    };

    const changed =
      existing.status !== merged.status ||
      existing.title !== merged.title ||
      existing.description !== merged.description ||
      existing.dueAt !== merged.dueAt ||
      existing.dueLabel !== merged.dueLabel ||
      existing.bucket !== merged.bucket ||
      existing.priority !== merged.priority ||
      existing.type !== merged.type ||
      existing.studentName !== merged.studentName;

    if (changed) {
      upserts.push(merged);
    }
    active.push(merged);
  }

  const resolveIds: string[] = [];
  for (const existing of stored) {
    if (!derivedIds.has(existing.notificationId) && existing.status !== 'resolved') {
      resolveIds.push(existing.notificationId);
    }
  }

  // Sort by bucket priority: overdue -> today -> tomorrow -> upcoming -> earlier, then priority, then dueAt
  const bucketRank: Record<NotificationBucket, number> = {
    overdue: 0,
    today: 1,
    tomorrow: 2,
    upcoming: 3,
    earlier: 4,
  };
  const priorityRank: Record<NotificationPriority, number> = {
    urgent: 0,
    high: 1,
    medium: 2,
    low: 3,
  };

  active.sort((a, b) => {
    if (a.status !== b.status) return a.status === 'unread' ? -1 : 1;
    const bDiff = bucketRank[a.bucket] - bucketRank[b.bucket];
    if (bDiff !== 0) return bDiff;
    const pDiff = priorityRank[a.priority] - priorityRank[b.priority];
    if (pDiff !== 0) return pDiff;
    return a.dueAt.localeCompare(b.dueAt);
  });

  return { active, upserts, resolveIds };
}
