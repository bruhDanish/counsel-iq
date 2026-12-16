import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Bell,
  CalendarClock,
  Check,
  CheckCheck,
  Clock,
  ClipboardList,
  SlidersHorizontal,
} from 'lucide-react';
import type {
  AppNotification,
  NotificationBucket,
  NotificationSettings,
  StudentProfile,
} from '../types';
import { formatRelativeTime } from '../utils/notifications';

type NotificationFilter = 'all' | 'unread' | 'followup' | 'deadline' | 'overdue';

interface NotificationsViewProps {
  notifications: AppNotification[];
  students: StudentProfile[];
  settings: NotificationSettings;
  onUpdateSettings: (next: NotificationSettings) => void;
  onMarkAsRead: (notificationId: string) => void;
  onMarkAllAsRead: () => void;
  onOpenNotificationTarget: (notification: AppNotification) => void;
  deepLinkNotificationId?: string | null;
  deepLinkSeq?: number;
}

const BUCKET_META: Array<{ key: NotificationBucket; label: string }> = [
  { key: 'overdue', label: 'Overdue' },
  { key: 'today', label: 'Today' },
  { key: 'tomorrow', label: 'Tomorrow' },
  { key: 'upcoming', label: 'Upcoming' },
  { key: 'earlier', label: 'Earlier' },
];

export default function NotificationsView({
  notifications,
  students,
  settings,
  onUpdateSettings,
  onMarkAsRead,
  onMarkAllAsRead,
  onOpenNotificationTarget,
  deepLinkNotificationId,
  deepLinkSeq,
}: NotificationsViewProps) {
  const [filter, setFilter] = useState<NotificationFilter>('all');
  const [showSettings, setShowSettings] = useState(false);

  useEffect(() => {
    if (!deepLinkSeq || !deepLinkNotificationId) return;
    setFilter('all');
    const timer = window.setTimeout(() => {
      document.getElementById(`notif-card-${deepLinkNotificationId}`)?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [deepLinkNotificationId, deepLinkSeq]);

  const studentIds = useMemo(() => new Set(students.map((s) => s.id)), [students]);

  const unreadCount = useMemo(
    () => notifications.filter((n) => n.status === 'unread').length,
    [notifications]
  );

  const filteredNotifications = useMemo(() => {
    return notifications.filter((item) => {
      if (filter === 'unread') return item.status === 'unread';
      if (filter === 'followup') {
        return (
          item.type === 'followup' ||
          item.type === 'task' ||
          item.type === 'task_assigned' ||
          item.type === 'task_reassigned' ||
          item.type === 'task_completed'
        );
      }
      if (filter === 'deadline') return item.type === 'deadline';
      if (filter === 'overdue') return item.type === 'overdue' || item.bucket === 'overdue';
      return true;
    });
  }, [notifications, filter]);

  const grouped = useMemo(() => {
    return BUCKET_META.map((bucket) => ({
      ...bucket,
      items: filteredNotifications.filter((n) => n.bucket === bucket.key),
    })).filter((group) => group.items.length > 0);
  }, [filteredNotifications]);

  const getTypeIcon = (item: AppNotification) => {
    if (item.type === 'overdue' || item.bucket === 'overdue') {
      return <AlertTriangle className="w-4 h-4 shrink-0" style={{ color: 'var(--status-danger-text)' }} />;
    }
    if (item.type === 'deadline') {
      return <CalendarClock className="w-4 h-4 shrink-0" style={{ color: 'var(--status-warning-text)' }} />;
    }
    if (
      item.type === 'task' ||
      item.type === 'task_assigned' ||
      item.type === 'task_reassigned' ||
      item.type === 'task_completed'
    ) {
      return <ClipboardList className="w-4 h-4 shrink-0 text-[var(--text-primary)]" />;
    }
    return <Clock className="w-4 h-4 shrink-0 text-[var(--text-primary)]" />;
  };

  const getPriorityBadgeStyle = (item: AppNotification) => {
    if (item.type === 'overdue' || item.priority === 'urgent') {
      return {
        backgroundColor: 'var(--status-danger-bg)',
        borderColor: 'var(--status-danger-border)',
        color: 'var(--status-danger-text)',
      };
    }
    if (item.priority === 'high') {
      return {
        backgroundColor: 'var(--status-warning-bg)',
        borderColor: 'var(--status-warning-border)',
        color: 'var(--status-warning-text)',
      };
    }
    return {
      backgroundColor: 'var(--bg-secondary)',
      borderColor: 'var(--border-primary)',
      color: 'var(--text-secondary)',
    };
  };

  return (
    <div className="space-y-6">
      {/* Header Card */}
      <section className="ciq-card overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-[var(--border-primary)] flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-[8px] bg-[var(--bg-secondary)] border border-[var(--border-primary)] flex items-center justify-center shrink-0">
              <Bell className="w-4 h-4 text-[var(--text-primary)]" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-mono text-[16px] font-bold text-[var(--text-primary)]">
                  Notifications
                </h2>
                <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-primary)] tabular-nums">
                  {unreadCount} unread
                </span>
              </div>
              <p className="text-[12px] text-[var(--text-secondary)] mt-0.5">
                Live reminders derived from student follow-ups, admission deadlines, and open counselor commitments (IST).
              </p>
            </div>
          </div>

          <div className="w-full sm:w-auto flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowSettings((v) => !v)}
              className="ciq-btn-secondary flex-1 sm:flex-initial !min-h-[36px] !px-3"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
              Thresholds
            </button>
            <button
              type="button"
              onClick={onMarkAllAsRead}
              disabled={unreadCount === 0}
              className="ciq-btn-primary flex-1 sm:flex-initial !min-h-[36px] !px-3"
            >
              <CheckCheck className="w-3.5 h-3.5 shrink-0" />
              Mark all as read
            </button>
          </div>
        </div>

        {/* Optional Notification Timing Settings */}
        {showSettings && (
          <div className="px-4 sm:px-6 py-4 bg-[var(--bg-elevated)] border-b border-[var(--border-primary)] grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label
                htmlFor="notif-followup-hours"
                className="block font-mono text-[11px] font-bold text-[var(--text-secondary)] mb-1"
              >
                Follow-up Reminder Window
              </label>
              <select
                id="notif-followup-hours"
                value={settings.followUpHoursBefore}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    followUpHoursBefore: Number(e.target.value),
                  })
                }
                className="ciq-select w-full"
              >
                <option value={12}>12 hours before</option>
                <option value={24}>24 hours before (Default)</option>
                <option value={48}>48 hours before</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="notif-deadline-days"
                className="block font-mono text-[11px] font-bold text-[var(--text-secondary)] mb-1"
              >
                Deadline Reminder Window
              </label>
              <select
                id="notif-deadline-days"
                value={settings.deadlineDaysBefore}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    deadlineDaysBefore: Number(e.target.value),
                  })
                }
                className="ciq-select w-full"
              >
                <option value={3}>3 days before</option>
                <option value={7}>7 days before (Default)</option>
                <option value={14}>14 days before</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="notif-urgent-hours"
                className="block font-mono text-[11px] font-bold text-[var(--text-secondary)] mb-1"
              >
                Urgent Deadline Escalation
              </label>
              <select
                id="notif-urgent-hours"
                value={settings.urgentDeadlineHoursBefore}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    urgentDeadlineHoursBefore: Number(e.target.value),
                  })
                }
                className="ciq-select w-full"
              >
                <option value={12}>12 hours before</option>
                <option value={24}>24 hours before (Default)</option>
                <option value={48}>48 hours before</option>
              </select>
            </div>
          </div>
        )}

        {/* Filter Bar */}
        <div className="px-4 sm:px-6 py-3 bg-[var(--bg-card)] flex flex-wrap items-center justify-between gap-3">
          <div className="ciq-segment w-full sm:w-auto" role="tablist" aria-label="Notification filters">
            {(
              [
                ['all', 'All'],
                ['unread', 'Unread'],
                ['followup', 'Follow-ups'],
                ['deadline', 'Deadlines'],
                ['overdue', 'Overdue'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={filter === key}
                data-active={filter === key}
                onClick={() => setFilter(key)}
                className="ciq-segment-btn"
              >
                {label}
              </button>
            ))}
          </div>

          <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
            Showing {filteredNotifications.length} of {notifications.length} active reminders
          </span>
        </div>
      </section>

      {/* Notification Groups */}
      {grouped.length === 0 ? (
        <div className="ciq-card px-6 py-12 text-center space-y-2">
          <Bell className="w-6 h-6 text-[var(--text-muted)] mx-auto" />
          <div className="font-mono text-[14px] font-bold text-[var(--text-primary)]">
            No notifications match this view
          </div>
          <p className="text-[13px] text-[var(--text-secondary)] max-w-md mx-auto">
            Completed tasks are automatically cleared. New reminders appear when student follow-ups, admission deadlines, or open commitments enter your reminder window.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {grouped.map((group) => (
            <section key={group.key} className="ciq-card overflow-hidden">
              <div className="px-5 py-3 border-b border-[var(--border-primary)] bg-[var(--bg-elevated)] flex items-center justify-between">
                <h3 className="font-mono text-[12px] font-bold uppercase tracking-[0.06em] text-[var(--text-primary)]">
                  {group.label}
                </h3>
                <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                  {group.items.length}
                </span>
              </div>

              <div className="divide-y divide-[var(--border-primary)]">
                {group.items.map((item) => {
                  const isUnread = item.status === 'unread';
                  const studentAvailable = studentIds.has(item.studentId);
                  const isHighlighted = deepLinkNotificationId === item.notificationId;
                  return (
                    <div
                      key={item.notificationId}
                      id={`notif-card-${item.notificationId}`}
                      className={`px-4 sm:px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 transition-colors ${
                        isHighlighted
                          ? 'bg-[var(--bg-secondary)] ring-1 ring-inset ring-[var(--border-strong)]'
                          : isUnread
                          ? 'bg-[var(--bg-card)]'
                          : 'bg-[var(--bg-elevated)] opacity-85'
                      }`}
                    >
                      <div
                        onClick={() => onOpenNotificationTarget(item)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onOpenNotificationTarget(item);
                          }
                        }}
                        className="flex items-start gap-3 min-w-0 flex-1 text-left cursor-pointer group"
                      >
                        <div className="mt-0.5 w-8 h-8 rounded-[8px] bg-[var(--bg-secondary)] border border-[var(--border-primary)] flex items-center justify-center shrink-0">
                          {getTypeIcon(item)}
                        </div>

                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            {isUnread && (
                              <span
                                className="w-2 h-2 rounded-full bg-[var(--btn-primary-bg)] shrink-0"
                                aria-label="Unread notification"
                              />
                            )}
                            <span
                              className="font-mono text-[11px] font-bold px-2 py-0.5 rounded border max-w-full [overflow-wrap:anywhere]"
                              style={getPriorityBadgeStyle(item)}
                            >
                              {item.title}
                            </span>
                            <span className="font-semibold text-[13px] text-[var(--text-primary)] group-hover:underline [overflow-wrap:anywhere]">
                              {item.studentName}
                            </span>
                            {!studentAvailable && (
                              <span className="font-mono text-[10px] text-[var(--text-muted)]">
                                (Student record unavailable)
                              </span>
                            )}
                          </div>

                          <p className="text-[13px] text-[var(--text-secondary)] leading-relaxed [overflow-wrap:anywhere]">
                            {item.description}
                          </p>

                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
                            <span>Due: {item.dueLabel}</span>
                            <span aria-hidden="true">·</span>
                            <span>{formatRelativeTime(item.dueAt)}</span>
                            <span aria-hidden="true">·</span>
                            <span>{isUnread ? 'Unread' : 'Read'}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto sm:justify-end shrink-0 sm:self-center">
                        {isUnread && (
                          <button
                            type="button"
                            onClick={() => onMarkAsRead(item.notificationId)}
                            className="ciq-btn-ghost !min-h-[34px] !px-2.5 !text-[11px]"
                            title="Mark as read"
                          >
                            <Check className="w-3.5 h-3.5 shrink-0" />
                            Mark read
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onOpenNotificationTarget(item)}
                          disabled={!studentAvailable}
                          className="ciq-btn-secondary flex-1 sm:flex-initial !min-h-[34px] !px-3 !text-[11px]"
                        >
                          {item.actionLabel}
                          <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
