import type { CallAnalysisResult, StudentProfile } from '../types';

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function stripRelationSuffix(parentName: string): string {
  return parentName.replace(/\s*\([^)]*\)\s*/g, '').trim();
}

function replaceWholePhrase(text: string, from: string, to: string): string {
  const cleanFrom = from.trim();
  const cleanTo = to.trim();
  if (!cleanFrom || !cleanTo || cleanFrom.toLowerCase() === cleanTo.toLowerCase()) {
    return text;
  }
  const regex = new RegExp(`\\b${escapeRegExp(cleanFrom)}\\b`, 'gi');
  return text.replace(regex, cleanTo);
}

/**
 * Optimistically adapts an existing CallAnalysisResult when the linked student/lead changes,
 * replacing the previous student's name, parent name, course, and campus immediately.
 */
export function adaptAnalysisForStudent(
  analysis: CallAnalysisResult,
  prevStudent: StudentProfile,
  nextStudent: StudentProfile
): CallAnalysisResult {
  if (prevStudent.id === nextStudent.id) return analysis;

  const prevFirst = prevStudent.name.trim().split(/\s+/)[0] ?? '';
  const nextFirst = nextStudent.name.trim().split(/\s+/)[0] ?? '';
  const prevParent = stripRelationSuffix(prevStudent.parentName);
  const nextParent = stripRelationSuffix(nextStudent.parentName);

  const adaptText = (input: string): string => {
    let out = input;
    out = replaceWholePhrase(out, prevStudent.name, nextStudent.name);
    if (prevFirst.length >= 3 && nextFirst) {
      out = replaceWholePhrase(out, prevFirst, nextFirst);
    }
    if (prevParent.length >= 3 && nextParent && nextParent.toLowerCase() !== 'not specified') {
      out = replaceWholePhrase(out, prevParent, nextParent);
    }
    out = replaceWholePhrase(out, prevStudent.preferredCourse, nextStudent.preferredCourse);
    out = replaceWholePhrase(out, prevStudent.campus, nextStudent.campus);
    return out;
  };

  return {
    ...analysis,
    summaryBullets: analysis.summaryBullets.map(adaptText),
    leadRationale: adaptText(analysis.leadRationale),
    pendingQueries: analysis.pendingQueries.map(adaptText),
    concernsAndObjections: analysis.concernsAndObjections.map((c) => ({
      ...c,
      topic: adaptText(c.topic),
      detail: adaptText(c.detail),
    })),
    followupRecommendations: {
      ...analysis.followupRecommendations,
      openingTalkingPoints: analysis.followupRecommendations.openingTalkingPoints.map(adaptText),
    },
    whatsappDraft: adaptText(analysis.whatsappDraft),
    emailDraft: {
      subject: adaptText(analysis.emailDraft.subject),
      body: adaptText(analysis.emailDraft.body),
    },
    atRiskReason: adaptText(analysis.atRiskReason),
  };
}

export interface NameComparisonResult {
  status: 'matched' | 'mismatch' | 'unmentioned';
  message: string;
}

/**
 * Compares names appearing in the transcript against the currently linked student/lead.
 */
export function compareTranscriptNamesWithStudent(
  transcript: string,
  linkedStudent: StudentProfile,
  allStudents: StudentProfile[]
): NameComparisonResult {
  if (!transcript.trim()) {
    return { status: 'unmentioned', message: `Linked to ${linkedStudent.name}` };
  }

  const lowerTranscript = transcript.toLowerCase();
  const linkedFirst = (linkedStudent.name.trim().split(/\s+/)[0] ?? '').toLowerCase();
  const linkedFull = linkedStudent.name.trim().toLowerCase();
  const linkedParent = stripRelationSuffix(linkedStudent.parentName).toLowerCase();

  const matchesLinked =
    (linkedFull.length >= 3 && lowerTranscript.includes(linkedFull)) ||
    (linkedFirst.length >= 3 && new RegExp(`\\b${escapeRegExp(linkedFirst)}\\b`, 'i').test(transcript)) ||
    (linkedParent.length >= 3 &&
      linkedParent !== 'not specified' &&
      new RegExp(`\\b${escapeRegExp(linkedParent)}\\b`, 'i').test(transcript));

  if (matchesLinked) {
    return {
      status: 'matched',
      message: `Name matched in transcript: ${linkedStudent.name}`,
    };
  }

  const otherMatched = allStudents.filter((st) => {
    if (st.id === linkedStudent.id) return false;
    const first = (st.name.trim().split(/\s+/)[0] ?? '').toLowerCase();
    return (
      lowerTranscript.includes(st.name.trim().toLowerCase()) ||
      (first.length >= 3 && new RegExp(`\\b${escapeRegExp(first)}\\b`, 'i').test(transcript))
    );
  });

  if (otherMatched.length > 0) {
    return {
      status: 'mismatch',
      message: `Transcript mentions ${otherMatched.map((s) => s.name).join(', ')} — adapted analysis for linked ${linkedStudent.profileCategory === 'lead' ? 'lead' : 'student'} ${linkedStudent.name}.`,
    };
  }

  return {
    status: 'unmentioned',
    message: `No specific student name found in transcript — attributed to ${linkedStudent.name}.`,
  };
}
