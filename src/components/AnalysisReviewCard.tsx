import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  Copy,
  Loader2,
  Mail,
  MessageSquare,
  RotateCcw,
  Save,
} from 'lucide-react';
import type { CallAnalysisResult, StudentProfile } from '../types';
import { compareTranscriptNamesWithStudent } from '../utils/analysisNameAdapter';

interface AnalysisReviewCardProps {
  analysis: CallAnalysisResult;
  student: StudentProfile;
  students?: StudentProfile[];
  transcript?: string;
  isUpdatingForStudent?: boolean;
  onSelectStudentId?: (studentId: string) => void;
  onViewProfile?: (studentId: string) => void;
  durationSec: number;
  source: 'Live Co-Pilot' | 'Uploaded Recording';
  onSave: (editedAnalysis: CallAnalysisResult) => void;
  onDiscard: () => void;
  saved: boolean;
}

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function AnalysisReviewCard({
  analysis,
  student,
  students,
  transcript,
  isUpdatingForStudent = false,
  onSelectStudentId,
  onViewProfile,
  durationSec,
  source,
  onSave,
  onDiscard,
  saved,
}: AnalysisReviewCardProps) {
  const [summaryText, setSummaryText] = useState(analysis.summaryBullets.join('\n'));
  const [whatsappText, setWhatsappText] = useState(analysis.whatsappDraft);
  const [emailSubject, setEmailSubject] = useState(analysis.emailDraft.subject);
  const [emailBody, setEmailBody] = useState(analysis.emailDraft.body);
  const [draftTab, setDraftTab] = useState<'whatsapp' | 'email'>('whatsapp');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    setSummaryText(analysis.summaryBullets.join('\n'));
    setWhatsappText(analysis.whatsappDraft);
    setEmailSubject(analysis.emailDraft.subject);
    setEmailBody(analysis.emailDraft.body);
  }, [analysis]);

  const leadOptions = (students ?? []).filter((s) => s.profileCategory === 'lead');
  const existingOptions = (students ?? []).filter((s) => s.profileCategory !== 'lead');
  const nameComparison = compareTranscriptNamesWithStudent(transcript ?? '', student, students ?? []);

  const handleCopy = (text: string, key: string) => {
    navigator.clipboard.writeText(text).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const handleConfirmSave = () => {
    const cleanedBullets = summaryText
      .split('\n')
      .map((line) => line.replace(/^[-•*]\s*/, '').trim())
      .filter(Boolean);

    onSave({
      ...analysis,
      summaryBullets: cleanedBullets.length > 0 ? cleanedBullets : analysis.summaryBullets,
      whatsappDraft: whatsappText,
      emailDraft: { subject: emailSubject, body: emailBody },
    });
  };

  const tempStyle =
    analysis.leadTemperature === 'Hot'
      ? { color: 'var(--status-success-text)' }
      : analysis.leadTemperature === 'Warm'
        ? { color: 'var(--status-warning-text)' }
        : { color: 'var(--text-secondary)' };

  return (
    <section className="ciq-card overflow-hidden">
      {/* Header strip */}
      <div className="px-4 sm:px-6 py-4 border-b border-[var(--border-primary)] flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-mono text-[16px] font-bold text-[var(--text-primary)] [overflow-wrap:anywhere]">
              Post-Call Structured Analysis — {student.name}
            </h3>
            <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-[var(--bg-secondary)] text-[var(--text-secondary)] border border-[var(--border-primary)]">
              {student.profileCategory === 'lead' ? 'New Enquiry / Lead' : 'Existing Student'}
            </span>
          </div>
          <p className="font-mono text-[11px] text-[var(--text-muted)] mt-0.5 tabular-nums">
            {source} · Duration {formatDuration(durationSec)} · Language: {analysis.detectedLanguage}
          </p>
          {transcript && (
            <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
              <span
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border font-mono font-bold"
                style={
                  nameComparison.status === 'matched'
                    ? {
                        backgroundColor: 'var(--status-success-bg)',
                        borderColor: 'var(--status-success-border)',
                        color: 'var(--status-success-text)',
                      }
                    : nameComparison.status === 'mismatch'
                      ? {
                          backgroundColor: 'var(--status-warning-bg)',
                          borderColor: 'var(--status-warning-border)',
                          color: 'var(--status-warning-text)',
                        }
                      : {
                          backgroundColor: 'var(--bg-secondary)',
                          borderColor: 'var(--border-primary)',
                          color: 'var(--text-secondary)',
                        }
                }
              >
                {nameComparison.message}
              </span>
              {isUpdatingForStudent && (
                <span className="inline-flex items-center gap-1 font-mono text-[var(--text-primary)] font-bold">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  Updating analysis for {student.name}...
                </span>
              )}
            </div>
          )}
        </div>
        <div className="w-full xl:w-auto flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2.5 min-w-0">
          {students && students.length > 0 && onSelectStudentId && (
            <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2 min-w-0 w-full sm:w-auto">
              <label
                htmlFor="review-target-student"
                className="font-mono text-[12px] font-bold text-[var(--text-secondary)] whitespace-nowrap"
              >
                Save to:
              </label>
              <select
                id="review-target-student"
                value={student.id}
                onChange={(e) => onSelectStudentId(e.target.value)}
                className="ciq-select w-full sm:w-auto sm:max-w-[260px] min-w-0"
              >
                {leadOptions.length > 0 && (
                  <optgroup label="New Enquiry / Leads">
                    {leadOptions.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.name} — {st.preferredCourse} ({st.campus})
                      </option>
                    ))}
                  </optgroup>
                )}
                {existingOptions.length > 0 && (
                  <optgroup label="Existing Students">
                    {existingOptions.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.name} — {st.preferredCourse} ({st.campus})
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </div>
          )}

          {!saved ? (
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <button
                type="button"
                onClick={onDiscard}
                className="ciq-btn-secondary flex-1 sm:flex-initial"
              >
                <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                Discard
              </button>
              <button
                type="button"
                onClick={handleConfirmSave}
                className="ciq-btn-primary flex-1 sm:flex-initial"
              >
                <Save className="w-3.5 h-3.5 shrink-0" />
                Save Call Analysis to {student.name}
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2.5">
              <span
                className="inline-flex items-center gap-1.5 font-mono text-[12px] font-bold"
                style={{ color: 'var(--status-success-text)' }}
              >
                <Check className="w-4 h-4 shrink-0" />
                Saved to {student.name}&apos;s Profile
              </span>
              {onViewProfile && (
                <button
                  type="button"
                  onClick={() => onViewProfile(student.id)}
                  className="ciq-btn-secondary !min-h-[34px] !px-3"
                >
                  View Profile
                  <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Key Signal Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-primary)] border-b border-[var(--border-primary)] bg-[var(--bg-elevated)]">
        <div className="px-4 sm:px-6 py-4 min-w-0">
          <div className="font-mono text-[11px] text-[var(--text-muted)]">Lead Temperature</div>
          <div className="font-mono text-[15px] font-bold mt-1" style={tempStyle}>
            {analysis.leadTemperature}
          </div>
          <p className="text-[12px] text-[var(--text-secondary)] mt-1 leading-snug [overflow-wrap:anywhere]">
            {analysis.leadRationale}
          </p>
        </div>
        <div className="px-4 sm:px-6 py-4 min-w-0">
          <div className="font-mono text-[11px] text-[var(--text-muted)]">Sentiment Split</div>
          <div className="font-mono text-[14px] font-bold text-[var(--text-primary)] mt-1">
            Student: {analysis.studentSentiment}
          </div>
          <div className="text-[12px] text-[var(--text-secondary)] mt-1">
            Parent: {analysis.parentSentiment}
          </div>
        </div>
        <div className="px-4 sm:px-6 py-4 min-w-0">
          <div className="font-mono text-[11px] text-[var(--text-muted)]">Counselor Talk Ratio</div>
          <div className="font-mono text-[14px] font-bold text-[var(--text-primary)] mt-1 tabular-nums">
            {analysis.talkToListenRatio}% / {Math.max(0, 100 - analysis.talkToListenRatio)}%
          </div>
          <div className="text-[12px] text-[var(--text-secondary)] mt-1">
            {analysis.talkToListenRatio > 65
              ? 'High talk share — allow more discovery time'
              : 'Balanced discovery pacing'}
          </div>
        </div>
        <div className="px-4 sm:px-6 py-4 min-w-0">
          <div className="font-mono text-[11px] text-[var(--text-muted)]">Empathy &amp; Discovery</div>
          <div className="font-mono text-[14px] font-bold text-[var(--text-primary)] mt-1 tabular-nums">
            {analysis.empathyScore} / 100
          </div>
          <div className="text-[12px] text-[var(--text-secondary)] mt-1">
            {analysis.atRiskFlag
              ? 'Escalation flagged for Student Success'
              : 'No retention friction detected'}
          </div>
        </div>
      </div>

      {analysis.atRiskFlag && (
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
            <span className="font-mono text-[12px] font-bold">Student Success Escalation Flag:</span>{' '}
            {analysis.atRiskReason}
          </div>
        </div>
      )}

      {/* Main 2-column Structured Remarks + Follow-up Generator */}
      <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-primary)]">
        {/* Left: Structured CRM Remarks */}
        <div className="lg:col-span-7 p-4 sm:p-6 space-y-6 min-w-0">
          <div>
            <div className="flex items-center justify-between mb-2">
              <label
                htmlFor="summary-editor"
                className="font-mono text-[13px] font-bold text-[var(--text-primary)]"
              >
                Standardized English CRM Summary
              </label>
              <span className="font-mono text-[11px] text-[var(--text-muted)]">
                Editable before saving
              </span>
            </div>
            <textarea
              id="summary-editor"
              rows={4}
              value={summaryText}
              onChange={(e) => setSummaryText(e.target.value)}
              disabled={saved}
              className="ciq-input w-full !h-auto py-2.5 leading-relaxed text-[14px] disabled:opacity-75"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-3 border-t border-[var(--border-primary)]">
            <div>
              <h4 className="font-mono text-[13px] font-bold text-[var(--text-primary)] mb-2">
                Student Interests
              </h4>
              {analysis.studentInterests.length > 0 ? (
                <ul className="space-y-1.5 text-[14px] text-[var(--text-primary)]">
                  {analysis.studentInterests.map((item, i) => (
                    <li key={i} className="flex items-baseline gap-2">
                      <span className="text-[var(--text-muted)]">·</span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[13px] text-[var(--text-secondary)]">None explicitly extracted.</p>
              )}
            </div>

            <div>
              <h4 className="font-mono text-[13px] font-bold text-[var(--text-primary)] mb-2">
                Pending Queries
              </h4>
              {analysis.pendingQueries.length > 0 ? (
                <ul className="space-y-1.5 text-[14px] text-[var(--text-primary)]">
                  {analysis.pendingQueries.map((q, i) => (
                    <li key={i} className="flex items-baseline gap-2">
                      <span style={{ color: 'var(--status-warning-text)' }}>·</span>
                      <span>{q}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[13px] text-[var(--text-secondary)]">
                  All questions answered on the call.
                </p>
              )}
            </div>
          </div>

          <div className="pt-4 border-t border-[var(--border-primary)]">
            <h4 className="font-mono text-[13px] font-bold text-[var(--text-primary)] mb-2.5">
              Concerns &amp; Objections
            </h4>
            {analysis.concernsAndObjections.length > 0 ? (
              <div className="divide-y divide-[var(--border-primary)]">
                {analysis.concernsAndObjections.map((c, idx) => (
                  <div key={idx} className="py-2.5 flex items-start justify-between gap-4">
                    <div>
                      <div className="text-[14px] font-medium text-[var(--text-primary)]">
                        {c.topic}
                      </div>
                      <p className="text-[13px] text-[var(--text-secondary)] mt-0.5">{c.detail}</p>
                    </div>
                    <span
                      className="font-mono text-[11px] font-bold shrink-0"
                      style={
                        c.severity === 'high'
                          ? { color: 'var(--status-danger-text)' }
                          : c.severity === 'medium'
                            ? { color: 'var(--status-warning-text)' }
                            : { color: 'var(--text-muted)' }
                      }
                    >
                      {c.severity === 'high' ? 'High priority' : c.severity === 'medium' ? 'Medium' : 'Low'}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[13px] text-[var(--text-secondary)]">No major objections raised.</p>
            )}
          </div>

          <div className="pt-4 border-t border-[var(--border-primary)]">
            <h4 className="font-mono text-[13px] font-bold text-[var(--text-primary)] mb-2.5">
              Commitments Made
            </h4>
            {analysis.commitmentsMade.length > 0 ? (
              <div className="divide-y divide-[var(--border-primary)]">
                {analysis.commitmentsMade.map((cm, idx) => (
                  <div key={idx} className="py-2.5 flex items-baseline justify-between gap-4 text-[14px]">
                    <div>
                      <span className="font-semibold text-[var(--text-primary)]">{cm.owner}:</span>{' '}
                      <span className="text-[var(--text-secondary)]">{cm.promise}</span>
                    </div>
                    <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)] shrink-0">
                      Due {cm.deadline}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[13px] text-[var(--text-secondary)]">
                No explicit commitments detected.
              </p>
            )}
          </div>
        </div>

        {/* Right: Follow-Up Plan + WhatsApp/Email Draft */}
        <div className="lg:col-span-5 p-4 sm:p-6 space-y-6 bg-[var(--bg-elevated)] min-w-0">
          <div>
            <h4 className="font-mono text-[13px] font-bold text-[var(--text-primary)]">
              Next Call Action Plan
            </h4>
            <p className="text-[13px] text-[var(--text-secondary)] mt-1">
              Recommended window:{' '}
              <span className="font-medium text-[var(--text-primary)]">
                {analysis.followupRecommendations.bestTimeToCall}
              </span>
            </p>
            <ol className="mt-3 space-y-2 text-[14px] text-[var(--text-primary)]">
              {analysis.followupRecommendations.openingTalkingPoints.map((pt, i) => (
                <li key={i} className="flex items-baseline gap-2.5">
                  <span className="font-mono text-[12px] tabular-nums text-[var(--text-secondary)] font-bold">
                    0{i + 1}.
                  </span>
                  <span>{pt}</span>
                </li>
              ))}
            </ol>
            {analysis.followupRecommendations.avoidMentioning.length > 0 && (
              <div className="mt-3 pt-3 border-t border-[var(--border-primary)] text-[13px] text-[var(--text-secondary)]">
                <span className="font-mono text-[11px] font-bold text-[var(--text-primary)]">
                  Avoid pitching:
                </span>{' '}
                {analysis.followupRecommendations.avoidMentioning.join(' · ')}
              </div>
            )}
          </div>

          <div className="pt-5 border-t border-[var(--border-primary)]">
            <div className="flex flex-wrap items-center justify-between gap-2.5 mb-3">
              <h4 className="font-mono text-[13px] font-bold text-[var(--text-primary)]">
                Follow-Up Message Draft
              </h4>
              <div className="ciq-segment !p-0.5">
                <button
                  type="button"
                  data-active={draftTab === 'whatsapp'}
                  onClick={() => setDraftTab('whatsapp')}
                  className="ciq-segment-btn inline-flex items-center gap-1.5 !py-1 !px-2.5"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  WhatsApp
                </button>
                <button
                  type="button"
                  data-active={draftTab === 'email'}
                  onClick={() => setDraftTab('email')}
                  className="ciq-segment-btn inline-flex items-center gap-1.5 !py-1 !px-2.5"
                >
                  <Mail className="w-3.5 h-3.5" />
                  Email
                </button>
              </div>
            </div>

            {draftTab === 'whatsapp' ? (
              <div className="space-y-3">
                <textarea
                  rows={6}
                  value={whatsappText}
                  onChange={(e) => setWhatsappText(e.target.value)}
                  className="ciq-input w-full !h-auto py-2.5 leading-relaxed text-[14px]"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-[11px] text-[var(--text-muted)] tabular-nums [overflow-wrap:anywhere]">
                    {student.phone}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopy(whatsappText, 'wa')}
                    className="ciq-btn-secondary !min-h-[34px] !px-3"
                  >
                    {copiedKey === 'wa' ? (
                      <Check className="w-3.5 h-3.5" style={{ color: 'var(--status-success-text)' }} />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {copiedKey === 'wa' ? 'Copied for WhatsApp' : 'Copy WhatsApp Draft'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <input
                  type="text"
                  value={emailSubject}
                  onChange={(e) => setEmailSubject(e.target.value)}
                  className="ciq-input w-full font-medium text-[14px]"
                  aria-label="Email subject"
                />
                <textarea
                  rows={5}
                  value={emailBody}
                  onChange={(e) => setEmailBody(e.target.value)}
                  className="ciq-input w-full !h-auto py-2.5 leading-relaxed text-[14px]"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-[11px] text-[var(--text-muted)] truncate max-w-full">
                    {student.email}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopy(`Subject: ${emailSubject}\n\n${emailBody}`, 'email')}
                    className="ciq-btn-secondary !min-h-[34px] !px-3"
                  >
                    {copiedKey === 'email' ? (
                      <Check className="w-3.5 h-3.5" style={{ color: 'var(--status-success-text)' }} />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {copiedKey === 'email' ? 'Copied Email' : 'Copy Email Draft'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Save Action Footer */}
      <div className="px-4 sm:px-6 py-3.5 border-t border-[var(--border-primary)] bg-[var(--bg-elevated)] flex flex-wrap items-center justify-between gap-3">
        <div className="text-[13px] text-[var(--text-secondary)] min-w-0 [overflow-wrap:anywhere]">
          Linked {student.profileCategory === 'lead' ? 'New Lead' : 'Existing Student'}:{' '}
          <span className="font-semibold text-[var(--text-primary)]">{student.name}</span> ({student.preferredCourse} · {student.campus})
        </div>
        <div className="w-full sm:w-auto flex flex-wrap items-center gap-2.5">
          {!saved ? (
            <>
              <button
                type="button"
                onClick={onDiscard}
                className="ciq-btn-secondary flex-1 sm:flex-initial"
              >
                <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                Discard
              </button>
              <button
                type="button"
                onClick={handleConfirmSave}
                className="ciq-btn-primary flex-1 sm:flex-initial"
              >
                <Save className="w-3.5 h-3.5 shrink-0" />
                Save Call Analysis for {student.name}
              </button>
            </>
          ) : (
            <div className="flex items-center gap-2.5">
              <span
                className="inline-flex items-center gap-1.5 font-mono text-[12px] font-bold"
                style={{ color: 'var(--status-success-text)' }}
              >
                <Check className="w-4 h-4" />
                Saved to {student.name}&apos;s Profile
              </span>
              {onViewProfile && (
                <button
                  type="button"
                  onClick={() => onViewProfile(student.id)}
                  className="ciq-btn-secondary !min-h-[34px] !px-3"
                >
                  Open {student.name}&apos;s Dossier
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
