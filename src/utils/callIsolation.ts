import type { CallRecord, StudentProfile } from '../types';

const SEEDED_STUDENT_NAMES_BY_ID: Record<string, string> = {
  'STU-101': 'Aarav Kulkarni',
  'STU-102': 'Diya Nair',
  'STU-103': 'Rohan Verma',
  'STU-104': 'Sneha Deshmukh',
  'STU-105': 'Kabir Malhotra',
  'STU-106': 'Ananya Chatterjee',
};

const SEEDED_CALL_STUDENT_BY_ID: Record<string, string> = {
  'CALL-501': 'STU-101',
  'CALL-502': 'STU-102',
  'CALL-503': 'STU-103',
  'CALL-504': 'STU-105',
};

const SEEDED_DEMO_NAMES_LOWER = new Set(
  Object.values(SEEDED_STUDENT_NAMES_BY_ID).map((n) => n.toLowerCase())
);

export const RESERVED_DEMO_STUDENT_IDS = new Set(Object.keys(SEEDED_STUDENT_NAMES_BY_ID));

/**
 * Identifies legacy seeded demo student documents (e.g., STU-101..106 copied from
 * starter collections) without ever matching genuine user leads like "Khushi" or "Krishnapal".
 */
export function isSeededDemoLeadRecord(
  docId: string,
  student: Pick<StudentProfile, 'name'> & { legacyStudentId?: string | null }
): boolean {
  const normalizedName = String(student?.name ?? '').trim().toLowerCase();
  if (!SEEDED_DEMO_NAMES_LOWER.has(normalizedName)) {
    return false;
  }
  const rawLegacyId = String(student?.legacyStudentId ?? '').trim();
  if (RESERVED_DEMO_STUDENT_IDS.has(rawLegacyId)) {
    return true;
  }
  const idMatch = String(docId ?? '').match(/(?:^|_)(STU-10[1-6])$/);
  if (!idMatch) {
    return false;
  }
  const expectedName = SEEDED_STUDENT_NAMES_BY_ID[idMatch[1]];
  return Boolean(expectedName && normalizedName === expectedName.toLowerCase());
}

/**
 * Identifies seeded demo call records (CALL-501..504 or {uid6}_CALL-501..504).
 */
export function isSeededDemoCallRecord(callId: string, studentId?: string): boolean {
  const match = String(callId ?? '').match(/(?:^|_)(CALL-50[1-4])$/);
  if (!match) return false;
  const expectedStu = SEEDED_CALL_STUDENT_BY_ID[match[1]];
  if (!expectedStu) return false;
  return !studentId || studentId === expectedStu || studentId.endsWith(`_${expectedStu}`);
}

/**
 * Generates a collision-resistant unique student/lead ID that can never overlap
 * with sequential seeded IDs like STU-101..STU-106.
 */
export function generateUniqueStudentId(): string {
  if (typeof globalThis !== 'undefined' && globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
    return `STU-${globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  }
  const rand = Math.random().toString(36).slice(2, 8);
  return `STU-${Date.now().toString(36)}-${rand}`;
}

/**
 * Non-destructive isolation guard:
 * If a legacy seeded call record (`CALL-501`..`CALL-504` targeting `STU-101`..`STU-105`)
 * exists in storage alongside a real newly created student whose ID collided with `STU-101`
 * (or where the seeded student record is absent), never attach that seeded demo call to the student.
 */
export function isMismatchedLegacySeedCall(
  call: Pick<CallRecord, 'id' | 'studentId'>,
  student: Pick<StudentProfile, 'id' | 'name'> | undefined
): boolean {
  const seedCallMatch = call.id.match(/(?:^|_)(CALL-50[1-4])$/);
  if (!seedCallMatch) {
    return false;
  }
  const baseSeedCallId = seedCallMatch[1];
  const expectedSeedStudentId = SEEDED_CALL_STUDENT_BY_ID[baseSeedCallId];
  if (!expectedSeedStudentId) {
    return false;
  }
  const matchesBaseOrPrefixedStudentId =
    call.studentId === expectedSeedStudentId || call.studentId.endsWith(`_${expectedSeedStudentId}`);
  if (!matchesBaseOrPrefixedStudentId) {
    return false;
  }
  if (!student) return true;
  const expectedSeedName = SEEDED_STUDENT_NAMES_BY_ID[expectedSeedStudentId];
  return expectedSeedName ? student.name.trim().toLowerCase() !== expectedSeedName.toLowerCase() : false;
}

/**
 * Strictly filters calls belonging to a specific student ID, rejecting empty/mismatched
 * student IDs and mismatched legacy seed calls.
 */
export function filterCallsForStudent(
  calls: CallRecord[],
  student: Pick<StudentProfile, 'id' | 'name'> | undefined
): CallRecord[] {
  if (!student || !student.id.trim()) return [];
  return calls
    .filter((c) => {
      if (!c.studentId || c.studentId !== student.id) return false;
      if (isMismatchedLegacySeedCall(c, student)) return false;
      return true;
    })
    .sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')));
}
