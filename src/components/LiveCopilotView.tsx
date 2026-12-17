import { useEffect, useRef, type FormEvent } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckSquare,
  Info,
  Loader2,
  Mic,
  MicOff,
  Minimize2,
  Maximize2,
  Pause,
  PhoneCall,
  PhoneOff,
  Play,
  RefreshCw,
  Send,
  Square,
  X,
} from 'lucide-react';
import { formatCopilotClock, useLiveCopilot } from '../contexts/LiveCopilotContext';
import AnalysisReviewCard from './AnalysisReviewCard';

export default function LiveCopilotView() {
  const {
    students,
    selectedStudent,
    activeScenario,
    knowledgeBase,
    checklist,
    scenarios,
    captureMode,
    setCaptureMode,
    compactPanel,
    setCompactPanel,
    mobilePaneTab,
    setMobilePaneTab,
    isCallActive,
    isDemoPlaying,
    isDemoPaused,
    elapsedSec,
    turns,
    manualSpeaker,
    setManualSpeaker,
    manualInput,
    setManualInput,
    isMicRecording,
    isTranscribingMic,
    micLevels,
    micInterruptedNotice,
    dismissMicInterruptedNotice,
    liveAssist,
    isAssistLoading,
    coveredChecklistSet,
    toggleChecklistManual,
    errorMsg,
    clearError,
    isAnalyzingCall,
    isUpdatingForStudent,
    isAnalysisPaused,
    postAnalysis,
    analysisSaved,
    selectStudentForCopilot,
    startDemoCall,
    toggleDemoPause,
    endCallSession,
    startMicRecording,
    stopMicRecording,
    submitRagChatTurn,
    refreshLiveAssist,
    endCallAndAnalyze,
    pauseCallAnalysis,
    cancelCallAnalysis,
    changePostAnalysisStudent,
    savePostAnalysis,
    discardPostAnalysis,
    viewStudentProfile,
  } = useLiveCopilot();

  const transcriptEndRef = useRef<HTMLDivElement | null>(null);

  // Auto-scroll live transcript when turns arrive or returning to Co-Pilot view
  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [turns.length]);

  const handleInjectTurn = (e: FormEvent) => {
    e.preventDefault();
    submitRagChatTurn();
  };

  if (!selectedStudent) {
    return (
      <div className="ciq-card p-6 sm:p-8 text-center space-y-3">
        <h2 className="font-mono text-base font-bold text-[var(--text-primary)]">
          No Student Profiles Available Yet
        </h2>
        <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">
          Add a student profile in Student Profiles &amp; Queue or wait for your workspace records to finish synchronizing before starting a Live Co-Pilot session.
        </p>
      </div>
    );
  }

  const sessionLocked = isCallActive || isDemoPlaying || isMicRecording;

  return (
    <div className="space-y-6">
      {/* Top Toolbar: Mode Selector + Active Student + Companion Toggle */}
      <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3 sm:gap-4 pb-4 border-b border-[var(--border-primary)]">
        <div className="flex flex-col md:flex-row md:flex-wrap md:items-center gap-3 min-w-0">
          <div
            className="ciq-segment w-full sm:w-auto grid grid-cols-2 sm:inline-flex"
            role="tablist"
            aria-label="Capture mode"
          >
            <button
              type="button"
              role="tab"
              aria-selected={captureMode === 'demo'}
              data-active={captureMode === 'demo'}
              onClick={() => setCaptureMode('demo')}
              className="ciq-segment-btn"
            >
              Dual-Channel Live Simulation
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={captureMode === 'mic'}
              data-active={captureMode === 'mic'}
              onClick={() => setCaptureMode('mic')}
              className="ciq-segment-btn"
            >
              Live Microphone Capture
            </button>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2 min-w-0 w-full md:w-auto">
            <label
              htmlFor="student-select"
              className="font-mono text-[12px] font-bold text-[var(--text-secondary)] whitespace-nowrap"
            >
              Active Student:
            </label>
            <select
              id="student-select"
              value={selectedStudent.id}
              onChange={(e) => selectStudentForCopilot(e.target.value)}
              disabled={sessionLocked}
              title={sessionLocked ? 'End the active call before switching students' : 'Select active student'}
              className="ciq-select w-full md:w-auto md:max-w-[280px] xl:max-w-[340px] min-w-0 disabled:opacity-55"
            >
              {students.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.name} — {st.preferredCourse} ({st.campus})
                </option>
              ))}
            </select>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setCompactPanel((v) => !v)}
          className="ciq-btn-secondary w-full sm:w-auto self-start xl:self-auto"
        >
          {compactPanel ? <Maximize2 className="w-4 h-4 shrink-0" /> : <Minimize2 className="w-4 h-4 shrink-0" />}
          <span>{compactPanel ? 'Full Workspace View' : 'Always-on-Top Companion Preview'}</span>
        </button>
      </div>

      {/* 30-Second Pre-Call Brief Card */}
      <div className="ciq-card px-4 sm:px-5 py-3.5 sm:py-4 space-y-3 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <h2 className="font-mono text-[15px] font-bold text-[var(--text-primary)] [overflow-wrap:anywhere]">
              30-Second Pre-Call Brief — {selectedStudent.name}
            </h2>
            <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-secondary)]">
              {selectedStudent.campus}
            </span>
            <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-secondary)]">
              {selectedStudent.preferredCourse}
            </span>
            <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-[var(--bg-secondary)] border border-[var(--border-primary)] text-[var(--text-secondary)]">
              {selectedStudent.preferredLanguage}
            </span>
          </div>
          <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)] [overflow-wrap:anywhere]">
            Parent: {selectedStudent.parentName} · {selectedStudent.phone}
          </span>
        </div>
        {selectedStudent.preCallBrief.trim() ? (
          <p className="text-[14px] text-[var(--text-primary)] leading-relaxed [overflow-wrap:anywhere]">
            {selectedStudent.preCallBrief}
          </p>
        ) : (
          <p className="text-[13px] text-[var(--text-muted)] italic">
            No previous interaction data available.
          </p>
        )}
        {selectedStudent.doNotPitch.length > 0 && (
          <div
            className="px-3 py-2 rounded-[8px] border text-[13px] flex flex-wrap items-center gap-1.5 min-w-0"
            style={{
              backgroundColor: 'var(--status-warning-bg)',
              borderColor: 'var(--status-warning-border)',
              color: 'var(--status-warning-text)',
            }}
          >
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span className="font-mono text-[12px] font-bold">Do not pitch:</span>
            <span className="[overflow-wrap:anywhere]">{selectedStudent.doNotPitch.join(' · ')}</span>
          </div>
        )}
      </div>

      {/* Interrupted Microphone Stream Recovery Banner */}
      {micInterruptedNotice && (
        <div
          className="px-4 py-3 rounded-[8px] border text-[13px] flex flex-wrap items-center justify-between gap-3"
          style={{
            backgroundColor: 'var(--status-warning-bg)',
            borderColor: 'var(--status-warning-border)',
            color: 'var(--status-warning-text)',
          }}
        >
          <span className="min-w-0 [overflow-wrap:anywhere]">
            Session transcript and AI cue cards were restored after reload, but live microphone capture was stopped by the browser. Click &ldquo;Record Live Segment&rdquo; to start a new mic stream.
          </span>
          <button
            type="button"
            onClick={dismissMicInterruptedNotice}
            className="font-mono text-[12px] font-bold underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {errorMsg && (
        <div
          className="px-4 py-3 rounded-[8px] border text-[13px] flex flex-wrap items-center justify-between gap-3"
          style={{
            backgroundColor: 'var(--status-danger-bg)',
            borderColor: 'var(--status-danger-border)',
            color: 'var(--status-danger-text)',
          }}
        >
          <span className="min-w-0 [overflow-wrap:anywhere]">{errorMsg}</span>
          <button
            type="button"
            onClick={clearError}
            className="font-mono text-[12px] font-bold underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Co-Pilot Container */}
      <div className={compactPanel ? 'grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start' : 'space-y-6'}>
        {compactPanel && (
          <div className="lg:col-span-7 min-w-0 bg-[var(--bg-secondary)] border border-dashed border-[var(--border-input)] rounded-[10px] p-4 sm:p-5">
            <div className="font-mono text-[11px] font-bold text-[var(--text-secondary)] mb-3">
              Counselor Desktop Screen Reference (CRM / VoIP Dialer beside Floating Co-Pilot)
            </div>
            <div className="ciq-card p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-primary)] pb-3">
                <div className="min-w-0">
                  <div className="font-mono text-[14px] font-bold text-[var(--text-primary)] [overflow-wrap:anywhere]">
                    Lead Dialer — {selectedStudent.name}
                  </div>
                  <div className="font-mono text-[11px] tabular-nums text-[var(--text-muted)] mt-0.5 [overflow-wrap:anywhere]">
                    {selectedStudent.phone} · {selectedStudent.campus} Admissions Queue
                  </div>
                </div>
                <span className="font-mono text-[11px] tabular-nums px-2 py-1 rounded bg-[var(--bg-secondary)] text-[var(--text-secondary)] shrink-0">
                  {isCallActive ? `Connected · ${formatCopilotClock(elapsedSec)}` : 'Standby'}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-[13px]">
                <div>
                  <div className="font-mono text-[11px] text-[var(--text-muted)]">
                    Dual-Channel Audio Routing
                  </div>
                  <div className="text-[var(--text-primary)] font-medium mt-1">
                    Ch 1: Counselor Microphone
                  </div>
                  <div className="text-[var(--text-primary)] font-medium mt-0.5">
                    Ch 2: System Audio Loopback (Student)
                  </div>
                </div>
                <div>
                  <div className="font-mono text-[11px] text-[var(--text-muted)]">
                    Companion Behaviour
                  </div>
                  <div className="text-[var(--text-secondary)] mt-1 leading-relaxed">
                    Floating panel stays pinned on top of Zoom, Meet, or web dialers so the counselor sees verified fee &amp; scholarship answers without switching tabs.
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        <div className={compactPanel ? 'lg:col-span-5 min-w-0' : 'min-w-0'}>
          <div className="ciq-card overflow-hidden">
            {/* Call Control Toolbar */}
            <div className="px-4 sm:px-5 py-3.5 border-b border-[var(--border-primary)] flex flex-col md:flex-row md:items-center md:justify-between gap-3 bg-[var(--bg-secondary)]">
              <div className="flex items-center gap-3 min-w-0">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{
                    backgroundColor: isCallActive
                      ? 'var(--status-danger-text)'
                      : 'var(--status-success-text)',
                  }}
                  title={isCallActive ? 'Live call session active' : 'Co-Pilot ready'}
                />
                <div className="min-w-0">
                  <div className="font-mono text-[14px] font-bold text-[var(--text-primary)] truncate">
                    {isCallActive ? `Live Call — ${selectedStudent.name}` : 'Call Co-Pilot Ready'}
                  </div>
                  <div className="font-mono text-[11px] tabular-nums text-[var(--text-secondary)] [overflow-wrap:anywhere]">
                    {formatCopilotClock(elapsedSec)} · {turns.length} turns captured
                    {liveAssist?.detectedLanguage ? ` · ${liveAssist.detectedLanguage}` : ''}
                  </div>
                </div>
              </div>

              <div className="w-full md:w-auto flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2 min-w-0">
                {captureMode === 'demo' && !isDemoPlaying && (
                  <select
                    value={activeScenario?.id ?? ''}
                    onChange={(e) => {
                      const chosen = scenarios.find((s) => s.id === e.target.value);
                      if (chosen) selectStudentForCopilot(chosen.studentId);
                    }}
                    disabled={sessionLocked}
                    aria-label="Choose demo scenario"
                    className="ciq-select w-full sm:w-auto sm:max-w-[260px] min-w-0 disabled:opacity-55"
                  >
                    {!activeScenario && (
                      <option value="">No demo scenario for {selectedStudent.name}</option>
                    )}
                    {scenarios.map((sc) => (
                      <option key={sc.id} value={sc.id}>
                        {sc.title}
                      </option>
                    ))}
                  </select>
                )}

                {captureMode === 'demo' && !isDemoPlaying && (
                  <button
                    type="button"
                    onClick={startDemoCall}
                    disabled={!activeScenario || sessionLocked}
                    className="ciq-btn-primary w-full sm:w-auto disabled:opacity-50"
                  >
                    <PhoneCall className="w-4 h-4 shrink-0" />
                    Play Demo Call
                  </button>
                )}

                {captureMode === 'demo' && isDemoPlaying && (
                  <button
                    type="button"
                    onClick={toggleDemoPause}
                    className="ciq-btn-secondary w-full sm:w-auto"
                  >
                    {isDemoPaused ? <Play className="w-4 h-4 shrink-0" /> : <Pause className="w-4 h-4 shrink-0" />}
                    {isDemoPaused ? 'Resume Demo' : 'Pause Demo'}
                  </button>
                )}

                {captureMode === 'mic' && (
                  <button
                    type="button"
                    onClick={isMicRecording ? stopMicRecording : () => void startMicRecording()}
                    disabled={isTranscribingMic}
                    className={`${isMicRecording ? 'ciq-btn-secondary' : 'ciq-btn-primary'} w-full sm:w-auto`}
                    style={
                      isMicRecording
                        ? {
                            backgroundColor: 'var(--status-danger-bg)',
                            borderColor: 'var(--status-danger-border)',
                            color: 'var(--status-danger-text)',
                          }
                        : undefined
                    }
                  >
                    {isMicRecording ? (
                      <>
                        <Square className="w-3.5 h-3.5 shrink-0" />
                        Stop &amp; Transcribe Segment
                      </>
                    ) : (
                      <>
                        <Mic className="w-4 h-4 shrink-0" />
                        Record Live Segment
                      </>
                    )}
                  </button>
                )}

                {turns.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void endCallAndAnalyze()}
                    disabled={isAnalyzingCall}
                    className="ciq-btn-secondary w-full sm:w-auto"
                  >
                    {isAnalyzingCall ? (
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    ) : (
                      <PhoneOff className="w-4 h-4 shrink-0" />
                    )}
                    {isAnalyzingCall ? 'Analyzing Call...' : 'End Call & Analyze'}
                  </button>
                )}

                {(isCallActive || turns.length > 0 || postAnalysis) && (
                  <button
                    type="button"
                    onClick={endCallSession}
                    className="ciq-btn-secondary w-full sm:w-auto"
                    style={{
                      color: 'var(--status-danger-text)',
                      borderColor: 'var(--status-danger-border)',
                    }}
                  >
                    <X className="w-4 h-4 shrink-0" />
                    End Call
                  </button>
                )}
              </div>
            </div>

            {/* Scenario Availability Strip when Demo Scenario is Unconfigured for Student */}
            {captureMode === 'demo' && !activeScenario && (
              <div className="px-4 sm:px-5 py-2.5 border-b border-[var(--border-primary)] bg-[var(--bg-elevated)] flex items-center gap-2 text-[12px] text-[var(--text-secondary)]">
                <Info className="w-4 h-4 shrink-0" />
                <span>
                  No pre-recorded demo scenario is assigned to <strong>{selectedStudent.name}</strong>. Use Live Microphone Capture or ask RAG questions below.
                </span>
              </div>
            )}

            {/* Mobile/Tablet Pane Switcher (< 1024px) */}
            {!compactPanel && (
              <div className="lg:hidden px-4 py-2.5 border-b border-[var(--border-primary)] bg-[var(--bg-card)] flex items-center justify-between gap-2">
                <div className="ciq-segment w-full grid grid-cols-3" role="tablist" aria-label="Co-Pilot view mode">
                  {(
                    [
                      ['both', 'Stacked'],
                      ['transcript', 'Transcript'],
                      ['assist', 'AI Assist'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      role="tab"
                      aria-selected={mobilePaneTab === key}
                      data-active={mobilePaneTab === key}
                      onClick={() => setMobilePaneTab(key)}
                      className="ciq-segment-btn"
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Live Mic Level Visualizer Strip */}
            {captureMode === 'mic' && (isMicRecording || isTranscribingMic) && (
              <div className="px-4 sm:px-5 py-2.5 border-b border-[var(--border-primary)] bg-[var(--bg-secondary)] flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-[13px] text-[var(--text-primary)] min-w-0">
                  {isTranscribingMic ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin text-[var(--text-primary)] shrink-0" />
                      <span>Transcribing captured audio segment with Gemini Speech-to-Text...</span>
                    </>
                  ) : (
                    <>
                      <MicOff className="w-4 h-4 shrink-0" style={{ color: 'var(--status-danger-text)' }} />
                      <span>Capturing microphone audio — speak in English or Hinglish, then click Stop &amp; Transcribe</span>
                    </>
                  )}
                </div>
                {isMicRecording && (
                  <div className="flex items-end gap-1 h-7 shrink-0" aria-hidden="true">
                    {micLevels.map((h, i) => (
                      <span
                        key={i}
                        style={{ height: `${h}px`, backgroundColor: 'var(--text-primary)' }}
                        className="w-1 rounded-xs transition-all duration-100"
                      />
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Split Content: Dual-Channel Transcript | Gemini AI Co-Pilot Assist */}
            <div
              className={`grid grid-cols-1 ${
                compactPanel
                  ? 'divide-y divide-[var(--border-primary)]'
                  : 'lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-primary)]'
              }`}
            >
              {/* Transcript Column */}
              <div
                className={`${compactPanel ? 'flex flex-col' : 'lg:col-span-7 flex flex-col'} min-w-0 ${
                  !compactPanel && mobilePaneTab === 'assist' ? 'hidden lg:flex' : ''
                }`}
              >
                <div className="px-4 sm:px-5 py-3 border-b border-[var(--border-primary)] flex flex-wrap items-center justify-between gap-2 bg-[var(--bg-transcript)]">
                  <span className="font-mono text-[12px] font-bold text-[var(--text-primary)]">
                    Dual-Channel Diarized Transcript &amp; RAG Query Log
                  </span>
                  <span className="font-mono text-[11px] text-[var(--text-muted)]">
                    Ch 1: Counselor Mic · Ch 2: System Audio Loopback
                  </span>
                </div>

                <div className="p-3.5 sm:p-5 space-y-4 min-h-[260px] max-h-[55dvh] lg:h-[420px] lg:max-h-none overflow-y-auto bg-[var(--bg-transcript)]">
                  {turns.length === 0 ? (
                    <div className="min-h-[210px] h-full flex flex-col items-center justify-center text-center max-w-sm mx-auto">
                      <div className="w-11 h-11 rounded-[10px] bg-[var(--bg-kb-card)] border border-[var(--border-primary)] flex items-center justify-center text-[var(--text-secondary)] mb-3">
                        <Mic className="w-5 h-5" />
                      </div>
                      <p className="font-mono text-[14px] font-bold text-[var(--text-primary)]">
                        No live transcript captured yet
                      </p>
                      <p className="text-[13px] text-[var(--text-secondary)] mt-1.5 leading-relaxed">
                        {captureMode === 'demo'
                          ? 'Click "Play Demo Call" to stream this student’s call, or ask a question in the RAG chatbox below without starting demo playback.'
                          : 'Click "Record Live Segment" to speak into your microphone, or ask a question below to fetch verified RAG cue cards.'}
                      </p>
                    </div>
                  ) : (
                    turns.map((turn) => {
                      const isCounselor = turn.speaker === 'Counselor';
                      return (
                        <div key={turn.id} className="space-y-1.5 min-w-0">
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <span className="font-mono text-[12px] font-bold text-[var(--text-primary)]">
                              {turn.speaker}{' '}
                              <span className="font-normal text-[var(--text-muted)]">
                                · {turn.channel}
                              </span>
                            </span>
                            <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)] shrink-0">
                              {turn.timestamp}
                            </span>
                          </div>
                          <p
                            className={`text-[14px] leading-relaxed px-3.5 py-2.5 rounded-[8px] border [overflow-wrap:anywhere] ${
                              isCounselor
                                ? 'bg-[var(--bg-card)] border-[var(--border-primary)] text-[var(--text-primary)]'
                                : 'bg-[var(--bg-secondary)] border-[var(--border-primary)] text-[var(--text-primary)]'
                            }`}
                          >
                            {turn.text}
                          </p>
                        </div>
                      );
                    })
                  )}
                  <div ref={transcriptEndRef} />
                </div>

                {/* Live Turn / Independent RAG Query Bar */}
                <form
                  onSubmit={handleInjectTurn}
                  className="px-3.5 sm:px-4 py-3 border-t border-[var(--border-primary)] bg-[var(--bg-secondary)] flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
                >
                  <select
                    value={manualSpeaker}
                    onChange={(e) =>
                      setManualSpeaker(e.target.value as 'Counselor' | 'Student' | 'Parent')
                    }
                    aria-label="Speaker channel"
                    className="ciq-select w-full sm:w-auto shrink-0"
                  >
                    <option value="Student">Student (Ch 2)</option>
                    <option value="Parent">Parent (Ch 2)</option>
                    <option value="Counselor">Counselor (Ch 1)</option>
                  </select>
                  <input
                    type="text"
                    value={manualInput}
                    onChange={(e) => setManualInput(e.target.value)}
                    placeholder="Ask a RAG question or enter a live utterance..."
                    className="ciq-input flex-1 min-w-0"
                  />
                  <button
                    type="submit"
                    disabled={!manualInput.trim()}
                    className="ciq-btn-primary w-full sm:w-auto shrink-0"
                  >
                    <Send className="w-3.5 h-3.5 shrink-0" />
                    Send
                  </button>
                </form>
              </div>

              {/* Real-Time Co-Pilot Assist Column */}
              <div
                className={`${
                  compactPanel
                    ? 'p-3.5 sm:p-5 space-y-5 bg-[var(--bg-assistant)]'
                    : 'lg:col-span-5 p-3.5 sm:p-5 space-y-5 bg-[var(--bg-assistant)]'
                } min-w-0 ${!compactPanel && mobilePaneTab === 'transcript' ? 'hidden lg:block' : ''}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--border-primary)]">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${isAssistLoading ? 'animate-pulse' : ''}`}
                      style={{ backgroundColor: 'var(--text-primary)' }}
                      aria-hidden="true"
                    />
                    <span className="font-mono text-[13px] font-bold text-[var(--text-primary)]">
                      Live Gemini Co-Pilot Assist
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void refreshLiveAssist()}
                    disabled={turns.length === 0 || isAssistLoading}
                    className="ciq-btn-ghost !min-h-[30px] !px-2 !text-[11px]"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isAssistLoading ? 'animate-spin' : ''}`} />
                    {isAssistLoading ? 'Updating...' : 'Refresh Assist'}
                  </button>
                </div>

                {/* Live Objection Alert */}
                {liveAssist?.objectionAlert?.detected && (
                  <div
                    className="p-3.5 rounded-[8px] border space-y-1.5 min-w-0"
                    style={{
                      backgroundColor: 'var(--status-warning-bg)',
                      borderColor: 'var(--status-warning-border)',
                      color: 'var(--status-warning-text)',
                    }}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-mono text-[12px] font-bold">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        Objection — {liveAssist.objectionAlert.category}
                      </span>
                      <span className="font-mono text-[11px] font-bold">
                        {liveAssist.objectionAlert.severity}
                      </span>
                    </div>
                    <p className="text-[13px] leading-relaxed [overflow-wrap:anywhere]">
                      {liveAssist.objectionAlert.signal}
                    </p>
                    <div className="pt-2 border-t border-[var(--border-primary)] text-[13px] text-[var(--text-primary)] [overflow-wrap:anywhere]">
                      <span className="font-mono text-[11px] font-bold">Suggested response:</span>{' '}
                      {liveAssist.objectionAlert.suggestedCounter}
                    </div>
                  </div>
                )}

                {/* Verified RAG Cue Cards */}
                <div className="space-y-2.5 min-w-0">
                  <div className="flex items-center gap-1.5 font-mono text-[12px] font-bold text-[var(--text-primary)]">
                    <BookOpen className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0" />
                    <span>Verified Knowledge Base Cue Cards</span>
                    <span className="font-normal text-[10px] text-[var(--text-muted)] ml-auto">
                      {knowledgeBase.length} docs
                    </span>
                  </div>
                  {liveAssist && liveAssist.cueCards.length > 0 ? (
                    <div className="divide-y divide-[var(--border-primary)] border border-[var(--border-primary)] rounded-[8px] bg-[var(--bg-kb-card)]">
                      {liveAssist.cueCards.map((card, idx) => (
                        <div key={idx} className="p-3.5 space-y-1 min-w-0">
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <span className="font-mono text-[12px] font-bold text-[var(--text-primary)] [overflow-wrap:anywhere]">
                              {card.title}
                            </span>
                            <span className="font-mono text-[11px] text-[var(--text-muted)] shrink-0">
                              {card.sourceRef}
                            </span>
                          </div>
                          <p className="text-[13px] text-[var(--text-secondary)] leading-relaxed [overflow-wrap:anywhere]">
                            {card.verifiedAnswer}
                          </p>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="p-3.5 border border-[var(--border-primary)] rounded-[8px] bg-[var(--bg-kb-card)] text-[13px] text-[var(--text-secondary)] leading-relaxed">
                      Official policy cards appear automatically when fees, hostel charges, scholarships, placements, or deadlines are mentioned.
                    </div>
                  )}
                </div>

                {/* Mandatory Counseling Checklist */}
                <div className="space-y-2.5 pt-3 border-t border-[var(--border-primary)] min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-mono text-[12px] font-bold text-[var(--text-primary)]">
                      <CheckSquare className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0" />
                      Mandatory Counseling Checklist
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-[var(--text-secondary)]">
                      {coveredChecklistSet.size} / {checklist.length} covered
                    </span>
                  </div>
                  <div className="divide-y divide-[var(--border-primary)] border border-[var(--border-primary)] rounded-[8px] bg-[var(--bg-card)] overflow-hidden">
                    {checklist.map((item) => {
                      const done = coveredChecklistSet.has(item.id);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => toggleChecklistManual(item.id)}
                          className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2.5 text-left hover:bg-[var(--bg-secondary)] transition-colors"
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <span
                              className="w-4 h-4 rounded-[4px] border flex items-center justify-center shrink-0 transition-colors"
                              style={
                                done
                                  ? {
                                      backgroundColor: 'var(--btn-primary-bg)',
                                      borderColor: 'var(--btn-primary-bg)',
                                      color: 'var(--btn-primary-text)',
                                    }
                                  : {
                                      backgroundColor: 'var(--bg-input)',
                                      borderColor: 'var(--border-input)',
                                    }
                              }
                            >
                              {done && <Check className="w-3 h-3" />}
                            </span>
                            <span
                              className={`text-[13px] [overflow-wrap:anywhere] ${
                                done
                                  ? 'text-[var(--text-primary)] font-medium'
                                  : 'text-[var(--text-secondary)]'
                              }`}
                            >
                              {item.label}
                            </span>
                          </span>
                          {done && (
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: 'var(--status-success-text)' }}
                              aria-label="Completed"
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Post-Call Structured Analysis Panel */}
      {isAnalyzingCall && !isUpdatingForStudent && (
        <div className="ciq-card p-8 text-center space-y-3">
          <Loader2 className="w-6 h-6 animate-spin text-[var(--text-primary)] mx-auto" />
          <div className="font-mono text-[15px] font-bold text-[var(--text-primary)]">
            Generating Structured Post-Call Analysis &amp; Follow-Up Drafts
          </div>
          <p className="text-[13px] text-[var(--text-secondary)]">
            Standardizing Hinglish remarks into English CRM fields, extracting commitments, and scoring lead temperature...
          </p>
          <div className="flex items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={pauseCallAnalysis}
              className="ciq-btn-secondary"
            >
              <Pause className="w-3.5 h-3.5" />
              Pause
            </button>
            <button
              type="button"
              onClick={cancelCallAnalysis}
              className="ciq-btn-secondary"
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
      )}

      {isAnalysisPaused && !isAnalyzingCall && (
        <div
          className="rounded-[10px] border p-5 flex flex-wrap items-center justify-between gap-4"
          style={{
            backgroundColor: 'var(--status-warning-bg)',
            borderColor: 'var(--status-warning-border)',
            color: 'var(--status-warning-text)',
          }}
        >
          <div>
            <div className="font-mono text-[14px] font-bold">Post-Call Analysis Paused</div>
            <p className="text-[13px] mt-0.5">
              Resume analysis for {selectedStudent.name}, or cancel to edit the call transcript first.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void endCallAndAnalyze()}
              className="ciq-btn-primary"
            >
              <Play className="w-3.5 h-3.5" />
              Resume Analysis
            </button>
            <button
              type="button"
              onClick={cancelCallAnalysis}
              className="ciq-btn-secondary"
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
      )}

      {postAnalysis && (
        <AnalysisReviewCard
          analysis={postAnalysis}
          student={selectedStudent}
          students={students}
          transcript={turns.map((t) => `${t.speaker}: ${t.text}`).join('\n')}
          isUpdatingForStudent={isUpdatingForStudent}
          onSelectStudentId={changePostAnalysisStudent}
          onViewProfile={viewStudentProfile}
          durationSec={Math.max(elapsedSec, turns.length * 24)}
          source="Live Co-Pilot"
          onSave={savePostAnalysis}
          onDiscard={discardPostAnalysis}
          saved={analysisSaved}
        />
      )}
    </div>
  );
}
