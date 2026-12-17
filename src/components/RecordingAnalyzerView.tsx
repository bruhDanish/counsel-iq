import { useRef } from 'react';
import {
  ArrowLeftRight,
  FileAudio,
  FileText,
  Loader2,
  Pause,
  Play,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import type { StudentProfile } from '../types';
import { useRecordingAnalyzer } from '../contexts/RecordingAnalyzerContext';
import AnalysisReviewCard from './AnalysisReviewCard';

interface RecordingAnalyzerViewProps {
  students: StudentProfile[];
  onViewStudentProfile?: (studentId: string) => void;
}

const SAMPLE_HINGLISH_TRANSCRIPT = `Counselor: Good morning Mrs. Chatterjee and Ananya, calling from the Bengaluru M.Tech Cloud Systems admissions team.
Student: Hi Rohan! I am currently in Kolkata and planning to relocate to Bengaluru for the 2026 batch. I wanted to check if there is any GATE score scholarship and whether the campus labs have dedicated GPU clusters.
Parent: Aur beta, Whitefield area mein humare relatives rehte hain, toh kya wahan se campus tak daily shuttle bus available hai? Also fee payment semester-wise hota hai ya poora ek saath dena padta hai?
Counselor: Great questions. Semester-wise payment is available and SBI Scholar loan also covers up to 100% of fees. Regarding GATE scholarship, valid GATE score holders get up to 25% tuition waiver — let me double-check the exact 2026 cutoff percentile with our academic office and email you by tomorrow 12 PM.
Student: That would be super helpful. Please also share the weekend industry project syllabus and Whitefield shuttle timetable on WhatsApp.`;

const STATUS_LABELS: Record<string, string> = {
  created: 'Ready',
  uploading: 'Uploading',
  uploaded: 'Uploaded',
  transcribing: 'Transcribing',
  transcribed: 'Transcribed',
  analyzing: 'Analyzing',
  completed: 'Completed',
  failed: 'Attention',
};

export default function RecordingAnalyzerView({
  students,
  onViewStudentProfile,
}: RecordingAnalyzerViewProps) {
  const {
    sessions,
    activeSession,
    hasLocalAudioForActive,
    createNewSession,
    selectSession,
    deleteSession,
    uploadAndTranscribeFile,
    resumeTranscription,
    pauseTranscription,
    cancelTranscription,
    setSpeakerHint,
    setTranscriptText,
    swapCounselorAndStudent,
    loadSampleTranscript,
    startAnalysis,
    pauseAnalysis,
    cancelAnalysis,
    changeLinkedStudent,
    saveCompletedAnalysis,
    discardAnalysis,
  } = useRecordingAnalyzer();

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const selectedStudent =
    students.find((s) => s.id === activeSession.studentId) ?? students[0];

  const isUploading = activeSession.status === 'uploading';
  const isTranscribing = activeSession.status === 'transcribing';
  const isAnalyzing = activeSession.status === 'analyzing';
  const uploadedFileName = activeSession.uploadedFileMeta?.name ?? null;
  const transcript = activeSession.transcript;
  const callerContext = activeSession.callerContext;
  const analysis = activeSession.analysis;
  const saved = activeSession.saved;
  const errorMsg = activeSession.errorMsg;
  const statusMessage = activeSession.statusMessage;
  const isTranscriptionPaused = activeSession.isTranscriptionPaused;
  const isAnalysisPaused = activeSession.isAnalysisPaused;

  if (!selectedStudent) {
    return (
      <div className="ciq-card p-6 sm:p-8 text-center space-y-3">
        <h2 className="font-mono text-base font-bold text-[var(--text-primary)]">
          No Student Profiles Available Yet
        </h2>
        <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">
          Create or synchronize a student profile before linking a recording for AI analysis.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Multi-Session Switcher Bar (persists across module navigation & refresh) */}
      <div className="ciq-card px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
          <span className="font-mono text-[11px] font-bold uppercase tracking-[0.05em] text-[var(--text-muted)] shrink-0">
            Sessions ({sessions.length})
          </span>
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            {sessions.map((sess, idx) => {
              const isActive = sess.sessionId === activeSession.sessionId;
              const matchedStu = students.find((s) => s.id === sess.studentId);
              const label =
                sess.uploadedFileMeta?.name?.slice(0, 24) ||
                matchedStu?.name ||
                `Session ${idx + 1}`;
              return (
                <div
                  key={sess.sessionId}
                  className={`inline-flex items-center rounded-[8px] border text-[12px] transition-colors max-w-full ${
                    isActive
                      ? 'bg-[var(--bg-nav-active)] border-[var(--border-strong)] text-[var(--text-primary)] font-semibold'
                      : 'bg-[var(--bg-elevated)] border-[var(--border-primary)] text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => selectSession(sess.sessionId)}
                    className="px-2.5 py-1.5 flex items-center gap-2 min-w-0 text-left"
                  >
                    <span className="truncate max-w-[160px]">{label}</span>
                    <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[var(--bg-secondary)] border border-[var(--border-primary)] shrink-0">
                      {STATUS_LABELS[sess.status] ?? sess.status}
                    </span>
                  </button>
                  {sessions.length > 1 && (
                    <button
                      type="button"
                      onClick={() => deleteSession(sess.sessionId)}
                      title="Close recording session"
                      aria-label={`Delete session ${label}`}
                      className="pr-2 pl-1 py-1.5 text-[var(--text-muted)] hover:text-[var(--status-danger-text)] shrink-0"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
        <button
          type="button"
          onClick={() => createNewSession(selectedStudent.id)}
          className="ciq-btn-secondary !min-h-[32px] !px-3 !text-[12px] shrink-0"
        >
          <Plus className="w-3.5 h-3.5 shrink-0" />
          New Analysis Session
        </button>
      </div>

      <div className="ciq-card overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-[var(--border-primary)] flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 sm:gap-4">
          <div className="min-w-0">
            <h2 className="font-mono text-[16px] font-bold text-[var(--text-primary)]">
              Analyze Past Call Recording or Transcript
            </h2>
            <p className="text-[13px] text-[var(--text-secondary)] mt-0.5">
              Upload legacy MP3, WAV, M4A, or WebM counseling recordings for Gemini Speech-to-Text transcription and structured CRM extraction. Session checkpoints persist across navigation.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2 min-w-0 w-full lg:w-auto">
            <label
              htmlFor="rec-student"
              className="font-mono text-[12px] font-bold text-[var(--text-secondary)] whitespace-nowrap"
            >
              Link to Lead / Student:
            </label>
            <select
              id="rec-student"
              value={selectedStudent.id}
              onChange={(e) => changeLinkedStudent(e.target.value)}
              className="ciq-select w-full sm:w-auto sm:max-w-[300px] min-w-0"
            >
              {students.some((s) => s.profileCategory === 'lead') && (
                <optgroup label="New Enquiry / Leads">
                  {students
                    .filter((s) => s.profileCategory === 'lead')
                    .map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.name} — {st.preferredCourse} ({st.campus})
                      </option>
                    ))}
                </optgroup>
              )}
              {students.some((s) => s.profileCategory !== 'lead') && (
                <optgroup label="Existing Students">
                  {students
                    .filter((s) => s.profileCategory !== 'lead')
                    .map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.name} — {st.preferredCourse} ({st.campus})
                      </option>
                    ))}
                </optgroup>
              )}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-primary)]">
          {/* Left: Audio File Dropzone */}
          <div className="lg:col-span-5 p-4 sm:p-6 space-y-4 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <div className="font-mono text-[13px] font-bold text-[var(--text-primary)]">
                1. Upload Audio Recording
              </div>
              <span className="font-mono text-[10px] text-[var(--text-muted)]">
                {activeSession.sessionId}
              </span>
            </div>
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const dropped = e.dataTransfer.files[0];
                if (dropped) void uploadAndTranscribeFile(dropped, selectedStudent);
              }}
              className="border border-dashed border-[var(--border-input)] rounded-[10px] p-6 text-center bg-[var(--bg-elevated)] hover:bg-[var(--bg-secondary)] transition-colors"
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="audio/*,.mp3,.wav,.m4a,.webm,.ogg"
                onChange={(e) => {
                  const chosen = e.target.files?.[0];
                  e.target.value = '';
                  if (chosen) void uploadAndTranscribeFile(chosen, selectedStudent);
                }}
                className="hidden"
              />
              {isUploading || isTranscribing ? (
                <div className="space-y-3 py-2">
                  <Loader2 className="w-6 h-6 animate-spin text-[var(--text-primary)] mx-auto" />
                  <div className="font-mono text-[13px] font-bold text-[var(--text-primary)] [overflow-wrap:anywhere]">
                    {isUploading ? `Preparing ${uploadedFileName}...` : `Transcribing ${uploadedFileName}...`}
                  </div>
                  <p className="text-[13px] text-[var(--text-secondary)]">
                    Processing continues in the background even if you switch modules.
                  </p>
                  {isTranscribing && (
                    <div className="flex items-center justify-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={pauseTranscription}
                        className="ciq-btn-secondary !min-h-[34px] !px-3"
                      >
                        <Pause className="w-3.5 h-3.5" />
                        Pause
                      </button>
                      <button
                        type="button"
                        onClick={cancelTranscription}
                        className="ciq-btn-secondary !min-h-[34px] !px-3"
                        style={{
                          color: 'var(--status-danger-text)',
                          borderColor: 'var(--status-danger-border)',
                        }}
                      >
                        <X className="w-3.5 h-3.5" />
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
              ) : isTranscriptionPaused ? (
                <div className="space-y-3 py-2">
                  <Pause
                    className="w-6 h-6 mx-auto"
                    style={{ color: 'var(--status-warning-text)' }}
                  />
                  <div className="font-mono text-[13px] font-bold text-[var(--text-primary)] [overflow-wrap:anywhere]">
                    Transcription Paused ({uploadedFileName})
                  </div>
                  <p className="text-[13px] text-[var(--text-secondary)]">
                    {hasLocalAudioForActive
                      ? 'Cached recording ready. Resume processing to continue.'
                      : 'Choose the audio file again or paste transcript manually.'}
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    {hasLocalAudioForActive && (
                      <button
                        type="button"
                        onClick={() => void resumeTranscription(selectedStudent)}
                        className="ciq-btn-primary !min-h-[34px] !px-3"
                      >
                        <Play className="w-3.5 h-3.5" />
                        Resume
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="ciq-btn-secondary !min-h-[34px] !px-3"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Replace File
                    </button>
                    <button
                      type="button"
                      onClick={cancelTranscription}
                      className="ciq-btn-secondary !min-h-[34px] !px-3"
                      style={{
                        color: 'var(--status-danger-text)',
                        borderColor: 'var(--status-danger-border)',
                      }}
                    >
                      <X className="w-3.5 h-3.5" />
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <FileAudio className="w-7 h-7 text-[var(--text-muted)] mx-auto" />
                  <div>
                    <p className="text-[14px] font-medium text-[var(--text-primary)] [overflow-wrap:anywhere]">
                      {uploadedFileName ? uploadedFileName : 'Drop call recording here'}
                    </p>
                    <p className="font-mono text-[11px] text-[var(--text-muted)] mt-1">
                      {uploadedFileName && hasLocalAudioForActive
                        ? 'Recording preserved in session · Supports MP3, WAV, M4A, WebM, OGG up to 18 MB'
                        : 'Supports MP3, WAV, M4A, WebM, OGG up to 18 MB'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="ciq-btn-secondary"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      {uploadedFileName ? 'Upload Another Recording' : 'Choose Audio File'}
                    </button>
                    {uploadedFileName && hasLocalAudioForActive && !transcript.trim() && (
                      <button
                        type="button"
                        onClick={() => void resumeTranscription(selectedStudent)}
                        className="ciq-btn-primary"
                      >
                        <Play className="w-3.5 h-3.5" />
                        Transcribe Recording
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="speaker-hint"
                className="block font-mono text-[12px] font-bold text-[var(--text-secondary)]"
              >
                Caller Context Hint (Optional)
              </label>
              <select
                id="speaker-hint"
                value={activeSession.speakerHint}
                onChange={(e) => setSpeakerHint(e.target.value)}
                className="ciq-select w-full"
              >
                <option value="">Auto-detect roles from audio &amp; CRM profile</option>
                <option value="Outbound call: Counselor speaks first and introduces the admissions team.">
                  Counselor speaks first (Outbound call)
                </option>
                <option value="Inbound call: Student or Parent speaks first asking about admissions.">
                  Student / Parent speaks first (Inbound call)
                </option>
                <option value="Three-way call with Counselor, Student, and Parent all speaking.">
                  3-way call (Counselor + Student + Parent)
                </option>
              </select>
            </div>

            <div className="pt-3 border-t border-[var(--border-primary)] flex flex-wrap items-center justify-between gap-2">
              <span className="text-[12px] text-[var(--text-secondary)]">No audio file handy?</span>
              <button
                type="button"
                onClick={() => loadSampleTranscript(SAMPLE_HINGLISH_TRANSCRIPT)}
                className="ciq-btn-ghost !min-h-[32px]"
              >
                <FileText className="w-3.5 h-3.5" />
                Load Sample Hinglish Call
              </button>
            </div>
          </div>

          {/* Right: Transcript Editor + Analyze Trigger */}
          <div className="lg:col-span-7 p-4 sm:p-6 space-y-4 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="rec-transcript"
                className="font-mono text-[13px] font-bold text-[var(--text-primary)]"
              >
                2. Diarized Transcript (Editable)
              </label>
              <div className="flex items-center gap-3">
                {transcript.trim() && (
                  <button
                    type="button"
                    onClick={swapCounselorAndStudent}
                    className="ciq-btn-secondary !min-h-[30px] !px-2.5 !text-[11px]"
                    title="Swap Counselor and Student speaker labels in transcript"
                  >
                    <ArrowLeftRight className="w-3 h-3" />
                    Swap Counselor ↔ Student
                  </button>
                )}
                <span className="font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
                  {transcript.trim() ? `${transcript.trim().split(/\s+/).length} words` : 'Empty'}
                </span>
              </div>
            </div>

            {callerContext && (
              <div className="p-3.5 bg-[var(--bg-elevated)] border border-[var(--border-primary)] rounded-[8px] space-y-2">
                <div className="flex items-center gap-1.5 font-mono text-[12px] font-bold text-[var(--text-primary)]">
                  <Users className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                  Identified Caller Context — {callerContext.callDirection}
                </div>
                <p className="text-[13px] text-[var(--text-secondary)] leading-relaxed">
                  {callerContext.contextSummary}
                </p>
                {callerContext.speakers?.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                    {callerContext.speakers.map((sp, idx) => (
                      <div
                        key={`${sp.speakerLabel}-${idx}`}
                        className="bg-[var(--bg-card)] border border-[var(--border-primary)] rounded-[8px] px-3 py-2 text-[12px]"
                      >
                        <div className="flex items-center justify-between gap-1 font-mono font-bold text-[var(--text-primary)]">
                          <span>
                            {sp.speakerLabel}
                            {sp.detectedName ? ` (${sp.detectedName})` : ''}
                          </span>
                          <span className="text-[11px] font-normal text-[var(--text-secondary)]">
                            {sp.confidence}
                          </span>
                        </div>
                        <p className="text-[12px] text-[var(--text-secondary)] mt-0.5 leading-snug">
                          {sp.evidence}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <textarea
              id="rec-transcript"
              rows={9}
              value={transcript}
              onChange={(e) => setTranscriptText(e.target.value)}
              placeholder="Upload an audio recording to transcribe automatically, or paste any English / Hinglish counseling transcript here..."
              className="ciq-input w-full !h-auto py-3 leading-relaxed text-[14px]"
            />

            {errorMsg && (
              <div
                className="px-3.5 py-2.5 rounded-[8px] border text-[13px]"
                style={{
                  backgroundColor: 'var(--status-danger-bg)',
                  borderColor: 'var(--status-danger-border)',
                  color: 'var(--status-danger-text)',
                }}
              >
                {errorMsg}
              </div>
            )}

            {statusMessage && !errorMsg && (
              <div className="px-3.5 py-2.5 bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-[8px] text-[13px] text-[var(--text-secondary)]">
                {statusMessage}
              </div>
            )}

            {isAnalysisPaused && (
              <div
                className="px-3.5 py-2.5 rounded-[8px] border flex flex-wrap items-center justify-between gap-2 text-[13px]"
                style={{
                  backgroundColor: 'var(--status-warning-bg)',
                  borderColor: 'var(--status-warning-border)',
                  color: 'var(--status-warning-text)',
                }}
              >
                <span className="font-mono text-[12px] font-bold">Call analysis is paused.</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void startAnalysis(selectedStudent)}
                    className="ciq-btn-primary !min-h-[32px] !px-3"
                  >
                    <Play className="w-3 h-3" />
                    Resume Analysis
                  </button>
                  <button
                    type="button"
                    onClick={cancelAnalysis}
                    className="ciq-btn-secondary !min-h-[32px] !px-3"
                    style={{
                      color: 'var(--status-danger-text)',
                      borderColor: 'var(--status-danger-border)',
                    }}
                  >
                    <X className="w-3 h-3" />
                    Cancel
                  </button>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-[12px] text-[var(--text-secondary)] min-w-0">
                Extracts structured remarks, parent/student sentiment, commitments, and WhatsApp follow-up draft.
              </p>
              <div className="w-full sm:w-auto flex flex-wrap items-center gap-2">
                {isAnalyzing && (
                  <>
                    <button
                      type="button"
                      onClick={pauseAnalysis}
                      className="ciq-btn-secondary flex-1 sm:flex-initial"
                    >
                      <Pause className="w-3.5 h-3.5 shrink-0" />
                      Pause
                    </button>
                    <button
                      type="button"
                      onClick={cancelAnalysis}
                      className="ciq-btn-secondary flex-1 sm:flex-initial"
                      style={{
                        color: 'var(--status-danger-text)',
                        borderColor: 'var(--status-danger-border)',
                      }}
                    >
                      <X className="w-3.5 h-3.5 shrink-0" />
                      Cancel
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => void startAnalysis(selectedStudent)}
                  disabled={isAnalyzing || isTranscribing || transcript.trim().length < 20}
                  className="ciq-btn-primary w-full sm:w-auto"
                >
                  {isAnalyzing ? (
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  ) : (
                    <Sparkles className="w-4 h-4 shrink-0" />
                  )}
                  {isAnalyzing ? 'Running Structured Analysis...' : 'Run Structured Call Analysis'}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {analysis && (
        <AnalysisReviewCard
          analysis={analysis}
          student={selectedStudent}
          students={students}
          transcript={transcript}
          isUpdatingForStudent={false}
          onSelectStudentId={changeLinkedStudent}
          onViewProfile={onViewStudentProfile}
          durationSec={360}
          source="Uploaded Recording"
          onSave={(edited) => saveCompletedAnalysis(edited, selectedStudent)}
          onDiscard={discardAnalysis}
          saved={saved}
        />
      )}
    </div>
  );
}
