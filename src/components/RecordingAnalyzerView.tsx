import { useRef, useState } from 'react';
import {
  ArrowLeftRight,
  FileAudio,
  FileText,
  Loader2,
  Pause,
  Play,
  Sparkles,
  Upload,
  Users,
  X,
} from 'lucide-react';
import type { CallAnalysisResult, CallerContextInfo, KnowledgeBaseItem, StudentProfile } from '../types';
import { analyzeCallTranscript, transcribeAudioFile } from '../services/api';
import { adaptAnalysisForStudent } from '../utils/analysisNameAdapter';
import AnalysisReviewCard from './AnalysisReviewCard';

interface RecordingAnalyzerViewProps {
  students: StudentProfile[];
  selectedStudentId?: string;
  onSelectStudent?: (studentId: string) => void;
  counselorName: string;
  knowledgeBase: KnowledgeBaseItem[];
  onViewStudentProfile?: (studentId: string) => void;
  onSaveCallAnalysis: (params: {
    studentId: string;
    transcript: string;
    durationSec: number;
    source: 'Live Co-Pilot' | 'Uploaded Recording';
    analysis: CallAnalysisResult;
    checklistCoveredCount: number;
  }) => void;
}

const SAMPLE_HINGLISH_TRANSCRIPT = `Counselor: Good morning Mrs. Chatterjee and Ananya, calling from the Bengaluru M.Tech Cloud Systems admissions team.
Student: Hi Rohan! I am currently in Kolkata and planning to relocate to Bengaluru for the 2026 batch. I wanted to check if there is any GATE score scholarship and whether the campus labs have dedicated GPU clusters.
Parent: Aur beta, Whitefield area mein humare relatives rehte hain, toh kya wahan se campus tak daily shuttle bus available hai? Also fee payment semester-wise hota hai ya poora ek saath dena padta hai?
Counselor: Great questions. Semester-wise payment is available and SBI Scholar loan also covers up to 100% of fees. Regarding GATE scholarship, valid GATE score holders get up to 25% tuition waiver — let me double-check the exact 2026 cutoff percentile with our academic office and email you by tomorrow 12 PM.
Student: That would be super helpful. Please also share the weekend industry project syllabus and Whitefield shuttle timetable on WhatsApp.`;

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function inferAudioMimeType(file: File): string {
  const cleanType = file.type.split(';')[0].trim().toLowerCase();
  if (cleanType) return cleanType;
  const lowerName = file.name.toLowerCase();
  if (lowerName.endsWith('.wav')) return 'audio/wav';
  if (lowerName.endsWith('.m4a') || lowerName.endsWith('.mp4')) return 'audio/mp4';
  if (lowerName.endsWith('.webm')) return 'audio/webm';
  if (lowerName.endsWith('.ogg')) return 'audio/ogg';
  return 'audio/mpeg';
}

export default function RecordingAnalyzerView({
  students,
  selectedStudentId: controlledStudentId,
  onSelectStudent,
  counselorName,
  knowledgeBase,
  onViewStudentProfile,
  onSaveCallAnalysis,
}: RecordingAnalyzerViewProps) {
  const [localStudentId, setLocalStudentId] = useState(students[5]?.id ?? students[0]?.id ?? '');
  const selectedStudentId = controlledStudentId ?? localStudentId;
  const [speakerHint, setSpeakerHint] = useState('');
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [transcript, setTranscript] = useState('');
  const [callerContext, setCallerContext] = useState<CallerContextInfo | null>(null);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [isTranscriptionPaused, setIsTranscriptionPaused] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isUpdatingForStudent, setIsUpdatingForStudent] = useState(false);
  const [isAnalysisPaused, setIsAnalysisPaused] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<CallAnalysisResult | null>(null);
  const [saved, setSaved] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const transcribeAbortRef = useRef<AbortController | null>(null);
  const transcribeActionRef = useRef<'pause' | 'cancel' | null>(null);
  const pendingAudioRef = useRef<{ mimeType: string; base64Audio: string; fileName: string } | null>(null);

  const analyzeAbortRef = useRef<AbortController | null>(null);
  const analyzeActionRef = useRef<'pause' | 'cancel' | null>(null);

  const selectedStudent = students.find((s) => s.id === selectedStudentId) ?? students[0];

  const handleSwapCounselorAndStudent = () => {
    setTranscript((prev) =>
      prev
        .split('\n')
        .map((line) => {
          if (/^Counselor:/i.test(line)) return line.replace(/^Counselor:/i, 'Student:');
          if (/^Student:/i.test(line)) return line.replace(/^Student:/i, 'Counselor:');
          return line;
        })
        .join('\n')
    );
    setCallerContext((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        speakers: prev.speakers.map((sp) => {
          if (sp.speakerLabel === 'Counselor') return { ...sp, speakerLabel: 'Student' };
          if (sp.speakerLabel === 'Student') return { ...sp, speakerLabel: 'Counselor' };
          return sp;
        }),
      };
    });
  };

  const runTranscription = async (audioPayload: { mimeType: string; base64Audio: string; fileName: string }) => {
    transcribeAbortRef.current?.abort();
    const controller = new AbortController();
    transcribeAbortRef.current = controller;
    transcribeActionRef.current = null;

    setErrorMsg(null);
    setStatusMessage(null);
    setIsTranscriptionPaused(false);
    setIsTranscribing(true);

    try {
      const { transcript: resultText, callerContext: detectedContext } = await transcribeAudioFile(
        {
          mimeType: audioPayload.mimeType,
          base64Audio: audioPayload.base64Audio,
          studentContext: selectedStudent,
          counselorName,
          knowledgeBase,
          speakerHint: speakerHint.trim() || undefined,
        },
        controller.signal
      );
      setTranscript(resultText);
      setCallerContext(detectedContext ?? null);
      pendingAudioRef.current = null;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        if (transcribeActionRef.current === 'pause') {
          setIsTranscriptionPaused(true);
        } else {
          pendingAudioRef.current = null;
          setStatusMessage('Recording transcription cancelled.');
        }
        return;
      }
      setErrorMsg(err instanceof Error ? err.message : 'Failed to transcribe uploaded recording.');
    } finally {
      if (transcribeAbortRef.current === controller) {
        transcribeAbortRef.current = null;
      }
      setIsTranscribing(false);
    }
  };

  const handleFileSelected = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 18 * 1024 * 1024) {
      setErrorMsg('Audio file exceeds 18 MB limit. Please upload a shorter recording clip.');
      return;
    }

    setAnalysis(null);
    setCallerContext(null);
    setSaved(false);
    setUploadedFileName(file.name);

    try {
      const base64Audio = await fileToBase64(file);
      const mimeType = inferAudioMimeType(file);
      const payload = { mimeType, base64Audio, fileName: file.name };
      pendingAudioRef.current = payload;
      await runTranscription(payload);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to read uploaded recording.');
    }
  };

  const handlePauseTranscription = () => {
    if (!isTranscribing) return;
    transcribeActionRef.current = 'pause';
    transcribeAbortRef.current?.abort();
  };

  const handleResumeTranscription = () => {
    if (!pendingAudioRef.current) return;
    void runTranscription(pendingAudioRef.current);
  };

  const handleCancelTranscription = () => {
    transcribeActionRef.current = 'cancel';
    transcribeAbortRef.current?.abort();
    pendingAudioRef.current = null;
    setIsTranscriptionPaused(false);
    setIsTranscribing(false);
    setStatusMessage('Recording transcription cancelled.');
  };

  const runCallAnalysis = async (
    targetStudent: StudentProfile,
    previousStudent?: StudentProfile,
    options?: { keepExistingAnalysis?: boolean }
  ) => {
    if (transcript.trim().length < 20) {
      setErrorMsg('Please upload an audio recording or enter a call transcript before running analysis.');
      return;
    }

    analyzeAbortRef.current?.abort();
    const controller = new AbortController();
    analyzeAbortRef.current = controller;
    analyzeActionRef.current = null;

    setErrorMsg(null);
    setStatusMessage(null);
    setIsAnalysisPaused(false);
    if (!options?.keepExistingAnalysis) {
      setAnalysis(null);
    }
    setSaved(false);
    setIsAnalyzing(true);
    setIsUpdatingForStudent(Boolean(options?.keepExistingAnalysis));

    try {
      const res = await analyzeCallTranscript(
        {
          transcript,
          studentContext: targetStudent,
          previousStudentContext: previousStudent ?? null,
          counselorName,
          knowledgeBase,
          callerContext,
        },
        controller.signal
      );
      setAnalysis(res);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        if (analyzeActionRef.current === 'pause') {
          setIsAnalysisPaused(true);
        } else if (!options?.keepExistingAnalysis) {
          setStatusMessage('Call analysis cancelled.');
        }
        return;
      }
      setErrorMsg(err instanceof Error ? err.message : 'Call analysis failed.');
    } finally {
      if (analyzeAbortRef.current === controller) {
        analyzeAbortRef.current = null;
      }
      setIsAnalyzing(false);
      setIsUpdatingForStudent(false);
    }
  };

  const handleAnalyze = async () => {
    await runCallAnalysis(selectedStudent);
  };

  const handleLinkedStudentChange = (nextStudentId: string) => {
    if (!selectedStudent) return;
    const prevStudent = selectedStudent;
    const nextStudent = students.find((s) => s.id === nextStudentId);
    setLocalStudentId(nextStudentId);
    onSelectStudent?.(nextStudentId);
    setSaved(false);

    if (!nextStudent || prevStudent.id === nextStudent.id) return;

    if (analysis && transcript.trim().length >= 20) {
      setAnalysis((prev) => (prev ? adaptAnalysisForStudent(prev, prevStudent, nextStudent) : prev));
      void runCallAnalysis(nextStudent, prevStudent, { keepExistingAnalysis: true });
    }
  };

  const handlePauseAnalysis = () => {
    if (!isAnalyzing) return;
    analyzeActionRef.current = 'pause';
    analyzeAbortRef.current?.abort();
  };

  const handleCancelAnalysis = () => {
    analyzeActionRef.current = 'cancel';
    analyzeAbortRef.current?.abort();
    setIsAnalysisPaused(false);
    setIsAnalyzing(false);
    setStatusMessage('Call analysis cancelled.');
  };

  const handleSave = (edited: CallAnalysisResult) => {
    if (!selectedStudent) return;
    onSaveCallAnalysis({
      studentId: selectedStudent.id,
      transcript,
      durationSec: 360,
      source: 'Uploaded Recording',
      analysis: edited,
      checklistCoveredCount: 4,
    });
    setSaved(true);
  };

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
      <div className="ciq-card overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-[var(--border-primary)] flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 sm:gap-4">
          <div className="min-w-0">
            <h2 className="font-mono text-[16px] font-bold text-[var(--text-primary)]">
              Analyze Past Call Recording or Transcript
            </h2>
            <p className="text-[13px] text-[var(--text-secondary)] mt-0.5">
              Upload legacy MP3, WAV, M4A, or WebM counseling recordings for Gemini Speech-to-Text transcription and structured CRM extraction.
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
              onChange={(e) => handleLinkedStudentChange(e.target.value)}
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
            <div className="font-mono text-[13px] font-bold text-[var(--text-primary)]">
              1. Upload Audio Recording
            </div>
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                void handleFileSelected(e.dataTransfer.files[0]);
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
                  void handleFileSelected(chosen);
                }}
                className="hidden"
              />
              {isTranscribing ? (
                <div className="space-y-3 py-2">
                  <Loader2 className="w-6 h-6 animate-spin text-[var(--text-primary)] mx-auto" />
                  <div className="font-mono text-[13px] font-bold text-[var(--text-primary)]">
                    Transcribing {uploadedFileName}...
                  </div>
                  <p className="text-[13px] text-[var(--text-secondary)]">
                    Detecting speakers and converting Hinglish/English speech via Gemini Audio Transcription.
                  </p>
                  <div className="flex items-center justify-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={handlePauseTranscription}
                      className="ciq-btn-secondary !min-h-[34px] !px-3"
                    >
                      <Pause className="w-3.5 h-3.5" />
                      Pause
                    </button>
                    <button
                      type="button"
                      onClick={handleCancelTranscription}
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
              ) : isTranscriptionPaused ? (
                <div className="space-y-3 py-2">
                  <Pause
                    className="w-6 h-6 mx-auto"
                    style={{ color: 'var(--status-warning-text)' }}
                  />
                  <div className="font-mono text-[13px] font-bold text-[var(--text-primary)]">
                    Transcription Paused ({uploadedFileName})
                  </div>
                  <p className="text-[13px] text-[var(--text-secondary)]">
                    Resume when ready, or cancel to pick a different recording.
                  </p>
                  <div className="flex items-center justify-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={handleResumeTranscription}
                      className="ciq-btn-primary !min-h-[34px] !px-3"
                    >
                      <Play className="w-3.5 h-3.5" />
                      Resume
                    </button>
                    <button
                      type="button"
                      onClick={handleCancelTranscription}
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
                    <p className="text-[14px] font-medium text-[var(--text-primary)]">
                      {uploadedFileName ? uploadedFileName : 'Drop call recording here'}
                    </p>
                    <p className="font-mono text-[11px] text-[var(--text-muted)] mt-1">
                      Supports MP3, WAV, M4A, WebM, OGG up to 18 MB
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="ciq-btn-secondary"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Choose Audio File
                  </button>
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
                value={speakerHint}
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
                onClick={() => {
                  setTranscript(SAMPLE_HINGLISH_TRANSCRIPT);
                  setCallerContext(null);
                  setUploadedFileName('sample_kolkata_mtech_hinglish.wav (Sample)');
                  setErrorMsg(null);
                  setAnalysis(null);
                  setSaved(false);
                }}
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
                    onClick={handleSwapCounselorAndStudent}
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
              onChange={(e) => setTranscript(e.target.value)}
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
                    onClick={() => void handleAnalyze()}
                    className="ciq-btn-primary !min-h-[32px] !px-3"
                  >
                    <Play className="w-3 h-3" />
                    Resume Analysis
                  </button>
                  <button
                    type="button"
                    onClick={handleCancelAnalysis}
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
                      onClick={handlePauseAnalysis}
                      className="ciq-btn-secondary flex-1 sm:flex-initial"
                    >
                      <Pause className="w-3.5 h-3.5 shrink-0" />
                      Pause
                    </button>
                    <button
                      type="button"
                      onClick={handleCancelAnalysis}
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
                  onClick={handleAnalyze}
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
          isUpdatingForStudent={isUpdatingForStudent}
          onSelectStudentId={handleLinkedStudentChange}
          onViewProfile={onViewStudentProfile}
          durationSec={360}
          source="Uploaded Recording"
          onSave={handleSave}
          onDiscard={() => {
            setAnalysis(null);
            setSaved(false);
          }}
          saved={saved}
        />
      )}
    </div>
  );
}
