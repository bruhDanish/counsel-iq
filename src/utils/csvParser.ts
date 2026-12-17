import type { BulkImportRowInput } from '../types';

export type CsvTargetField =
  | ''
  | 'name'
  | 'phone'
  | 'email'
  | 'preferredCourse'
  | 'centerQuery'
  | 'assignedCounselorQuery'
  | 'assignedTeamLeadQuery'
  | 'preferredLanguage'
  | 'leadSource'
  | 'leadStatus'
  | 'remarks'
  | 'parentName'
  | 'studentId';

export interface CsvFieldSpec {
  key: Exclude<CsvTargetField, ''>;
  label: string;
  required: boolean;
}

export const CSV_TARGET_FIELDS: CsvFieldSpec[] = [
  { key: 'name', label: 'Student Name', required: true },
  { key: 'phone', label: 'Phone Number', required: true },
  { key: 'email', label: 'Email', required: false },
  { key: 'preferredCourse', label: 'Course', required: true },
  { key: 'centerQuery', label: 'Center', required: true },
  { key: 'assignedCounselorQuery', label: 'Assigned Counselor', required: false },
  { key: 'assignedTeamLeadQuery', label: 'Assigned Team Lead', required: false },
  { key: 'preferredLanguage', label: 'Preferred Language', required: false },
  { key: 'leadSource', label: 'Lead Source', required: false },
  { key: 'leadStatus', label: 'Lead Status', required: false },
  { key: 'remarks', label: 'Remarks', required: false },
  { key: 'parentName', label: 'Parent / Guardian Name', required: false },
  { key: 'studentId', label: 'Student ID (Optional)', required: false },
];

export const MAX_CSV_FILE_BYTES = 2 * 1024 * 1024;
export const MAX_CSV_ROWS = 500;

const HEADER_ALIASES: Record<string, Exclude<CsvTargetField, ''>> = {
  'student name': 'name',
  student: 'name',
  name: 'name',
  'full name': 'name',
  'lead name': 'name',
  'phone number': 'phone',
  phone: 'phone',
  mobile: 'phone',
  'mobile number': 'phone',
  contact: 'phone',
  email: 'email',
  'email address': 'email',
  'e-mail': 'email',
  course: 'preferredCourse',
  'preferred course': 'preferredCourse',
  program: 'preferredCourse',
  degree: 'preferredCourse',
  center: 'centerQuery',
  centre: 'centerQuery',
  campus: 'centerQuery',
  'center id': 'centerQuery',
  'assigned counselor': 'assignedCounselorQuery',
  counselor: 'assignedCounselorQuery',
  'counselor name': 'assignedCounselorQuery',
  'counselor email': 'assignedCounselorQuery',
  'assigned team lead': 'assignedTeamLeadQuery',
  'team lead': 'assignedTeamLeadQuery',
  'reporting team lead': 'assignedTeamLeadQuery',
  'preferred language': 'preferredLanguage',
  language: 'preferredLanguage',
  'lead source': 'leadSource',
  source: 'leadSource',
  'lead status': 'leadStatus',
  status: 'leadStatus',
  temperature: 'leadStatus',
  remarks: 'remarks',
  notes: 'remarks',
  'pre-call brief': 'remarks',
  'parent name': 'parentName',
  'guardian name': 'parentName',
  parent: 'parentName',
  'student id': 'studentId',
  'lead id': 'studentId',
};

export interface ParsedCsvData {
  headers: string[];
  rows: string[][];
}

export function parseCsvText(rawText: string): ParsedCsvData {
  const text = rawText.replace(/^\uFEFF/, '');
  const records: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') {
        i += 1;
      }
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) {
        records.push(row);
      }
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) {
        records.push(row);
      }
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    if (row.some((cell) => cell.length > 0)) {
      records.push(row);
    }
  }

  if (inQuotes) {
    throw new Error('Malformed CSV: unclosed quote detected.');
  }
  if (records.length === 0) {
    throw new Error('The selected CSV file is empty.');
  }
  const headers = records[0].map((h, idx) => h || `Column ${idx + 1}`);
  const dataRows = records.slice(1);
  if (dataRows.length === 0) {
    throw new Error('CSV contains column headings but zero student rows.');
  }
  if (dataRows.length > MAX_CSV_ROWS) {
    throw new Error(
      `CSV contains ${dataRows.length} rows, exceeding the maximum of ${MAX_CSV_ROWS} rows per import. Please split into smaller batches.`
    );
  }

  return { headers, rows: dataRows };
}

export function autoMapCsvHeaders(headers: string[]): Record<number, CsvTargetField> {
  const mapping: Record<number, CsvTargetField> = {};
  const usedTargets = new Set<string>();

  headers.forEach((rawHeader, index) => {
    const normalized = rawHeader.trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
    const matched = HEADER_ALIASES[normalized];
    if (matched && !usedTargets.has(matched)) {
      mapping[index] = matched;
      usedTargets.add(matched);
    } else {
      mapping[index] = '';
    }
  });

  return mapping;
}

export function buildBulkImportRows(
  parsed: ParsedCsvData,
  mapping: Record<number, CsvTargetField>
): BulkImportRowInput[] {
  return parsed.rows.map((cells, idx) => {
    const getVal = (target: Exclude<CsvTargetField, ''>): string => {
      for (const [colIdxStr, mappedTarget] of Object.entries(mapping)) {
        if (mappedTarget === target) {
          const val = cells[Number(colIdxStr)] ?? '';
          return val.trim();
        }
      }
      return '';
    };

    const rowNumber = idx + 1;
    return {
      rowNumber,
      clientRowKey: `row_${rowNumber}`,
      studentId: getVal('studentId') || undefined,
      name: getVal('name'),
      parentName: getVal('parentName') || undefined,
      phone: getVal('phone'),
      email: getVal('email') || undefined,
      preferredCourse: getVal('preferredCourse'),
      centerQuery: getVal('centerQuery'),
      assignedCounselorQuery: getVal('assignedCounselorQuery') || undefined,
      assignedTeamLeadQuery: getVal('assignedTeamLeadQuery') || undefined,
      preferredLanguage: getVal('preferredLanguage') || undefined,
      leadSource: getVal('leadSource') || undefined,
      leadStatus: getVal('leadStatus') || undefined,
      remarks: getVal('remarks') || undefined,
      profileCategory: 'lead',
    };
  });
}

function escapeCsvCell(val: string): string {
  const safe = val ?? '';
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildCsvTemplateContent(): string {
  const headers = [
    'Student Name',
    'Phone Number',
    'Email',
    'Course',
    'Center',
    'Assigned Counselor',
    'Assigned Team Lead',
    'Preferred Language',
    'Lead Source',
    'Lead Status',
    'Remarks',
  ];
  const sampleRow = [
    'Priya Singh',
    '+91 98111 22334',
    'priya.singh@example.com',
    'B.Tech AI & Data Science',
    'Bengaluru',
    '',
    '',
    'English',
    'Website Enquiry',
    'Warm',
    'Requested fee & scholarship brochure',
  ];
  return `${headers.map(escapeCsvCell).join(',')}\n${sampleRow.map(escapeCsvCell).join(',')}\n`;
}

export function buildImportErrorReportCsv(
  failedRows: Array<{ rowNumber: number; name: string; reason: string }>,
  skippedDuplicates: Array<{ rowNumber: number; name: string; reason: string; existingLeadId?: string }>
): string {
  const lines = [['Row Number', 'Student Name', 'Outcome', 'Reason', 'Existing Student ID'].join(',')];
  for (const row of failedRows) {
    lines.push(
      [String(row.rowNumber), row.name, 'Failed', row.reason, ''].map(escapeCsvCell).join(',')
    );
  }
  for (const dup of skippedDuplicates) {
    lines.push(
      [String(dup.rowNumber), dup.name, 'Skipped Duplicate', dup.reason, dup.existingLeadId ?? '']
        .map(escapeCsvCell)
        .join(',')
    );
  }
  return `${lines.join('\n')}\n`;
}
