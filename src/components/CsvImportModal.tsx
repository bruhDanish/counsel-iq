import { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  BulkImportCommitResponse,
  BulkImportRowInput,
  BulkImportValidateResponse,
  CenterRecord,
  StudentProfile,
} from '../types';
import {
  commitBulkLeadImportApi,
  validateBulkLeadImportApi,
} from '../services/workspaceApi';
import {
  autoMapCsvHeaders,
  buildBulkImportRows,
  buildCsvTemplateContent,
  buildImportErrorReportCsv,
  CSV_TARGET_FIELDS,
  MAX_CSV_FILE_BYTES,
  parseCsvText,
  type CsvTargetField,
  type ParsedCsvData,
} from '../utils/csvParser';

interface CsvImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  centers: Array<Pick<CenterRecord, 'id' | 'name' | 'status'>>;
  activeCenterId?: string;
  isDemoOrOffline: boolean;
  onImported: (leads: StudentProfile[]) => void;
}

type ImportStep = 'upload' | 'mapping' | 'preview' | 'results';

function makeImportJobId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `IMP-${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  }
  return `IMP-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function downloadTextFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export default function CsvImportModal({
  isOpen,
  onClose,
  centers,
  activeCenterId,
  isDemoOrOffline,
  onImported,
}: CsvImportModalProps) {
  const activeCenters = useMemo(
    () => centers.filter((c) => c.status !== 'inactive'),
    [centers]
  );

  const [step, setStep] = useState<ImportStep>('upload');
  const [fileName, setFileName] = useState<string | null>(null);
  const [parsedCsv, setParsedCsv] = useState<ParsedCsvData | null>(null);
  const [columnMapping, setColumnMapping] = useState<Record<number, CsvTargetField>>({});
  const [defaultCenterId, setDefaultCenterId] = useState<string>(() => {
    if (activeCenterId && activeCenterId !== 'all' && activeCenters.some((c) => c.id === activeCenterId)) {
      return activeCenterId;
    }
    return activeCenters[0]?.id ?? '';
  });

  const [parseError, setParseError] = useState<string | null>(null);
  const [isValidating, setIsValidating] = useState(false);
  const [validationResult, setValidationResult] = useState<BulkImportValidateResponse | null>(null);
  const [duplicatePolicy, setDuplicatePolicy] = useState<'skip' | 'allow_selected'>('skip');
  const [allowedDupKeys, setAllowedDupKeys] = useState<Set<string>>(new Set());
  const [previewFilter, setPreviewFilter] = useState<'all' | 'valid' | 'duplicate' | 'invalid'>('all');

  const [isCommitting, setIsCommitting] = useState(false);
  const [commitResult, setCommitResult] = useState<BulkImportCommitResponse | null>(null);
  const [preparedRows, setPreparedRows] = useState<BulkImportRowInput[]>([]);
  const importJobIdRef = useRef<string>(makeImportJobId());
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!isOpen) return null;

  const resetAll = () => {
    setStep('upload');
    setFileName(null);
    setParsedCsv(null);
    setColumnMapping({});
    setParseError(null);
    setValidationResult(null);
    setCommitResult(null);
    setPreparedRows([]);
    setAllowedDupKeys(new Set());
    setDuplicatePolicy('skip');
    setPreviewFilter('all');
    importJobIdRef.current = makeImportJobId();
  };

  const handleFileChosen = async (file: File | undefined) => {
    if (!file) return;
    setParseError(null);

    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.csv') && file.type && !file.type.includes('csv') && file.type !== 'text/plain') {
      setParseError('Only .csv files are accepted for bulk student import.');
      return;
    }
    if (file.size === 0) {
      setParseError('The selected CSV file is empty.');
      return;
    }
    if (file.size > MAX_CSV_FILE_BYTES) {
      setParseError('CSV file exceeds the 2 MB limit. Please split into smaller files.');
      return;
    }

    try {
      const text = await file.text();
      const parsed = parseCsvText(text);
      const initialMap = autoMapCsvHeaders(parsed.headers);
      setFileName(file.name);
      setParsedCsv(parsed);
      setColumnMapping(initialMap);
      setValidationResult(null);
      setCommitResult(null);
      importJobIdRef.current = makeImportJobId();
      setStep('mapping');
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Unable to parse CSV file.');
    }
  };

  const handleValidateRows = async () => {
    if (!parsedCsv) return;
    if (isDemoOrOffline) {
      setParseError('CSV bulk import persists leads directly to Firestore and requires an active production Firebase account.');
      return;
    }

    const mappedTargets = new Set(Object.values(columnMapping).filter(Boolean));
    if (!mappedTargets.has('name') || !mappedTargets.has('phone') || !mappedTargets.has('preferredCourse')) {
      setParseError('Please map Student Name, Phone Number, and Course before validating.');
      return;
    }
    if (!mappedTargets.has('centerQuery') && !defaultCenterId) {
      setParseError('Map a Center column or select a Default Center above.');
      return;
    }

    const rows = buildBulkImportRows(parsedCsv, columnMapping);
    setPreparedRows(rows);
    setIsValidating(true);
    setParseError(null);

    try {
      const result = await validateBulkLeadImportApi({
        defaultCenterId: defaultCenterId || undefined,
        rows,
      });
      setValidationResult(result);
      setAllowedDupKeys(new Set());
      setDuplicatePolicy('skip');
      setStep('preview');
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Failed to validate CSV rows.');
    } finally {
      setIsValidating(false);
    }
  };

  const handleCommitImport = async (rowsOverride?: BulkImportRowInput[]) => {
    const sourceRows = rowsOverride ?? preparedRows;
    if (sourceRows.length === 0 || isCommitting) return;

    const payloadRows = sourceRows.map((r) => ({
      ...r,
      allowDuplicate: allowedDupKeys.has(r.clientRowKey),
    }));

    setIsCommitting(true);
    setParseError(null);
    try {
      const res = await commitBulkLeadImportApi({
        importJobId: importJobIdRef.current,
        defaultCenterId: defaultCenterId || undefined,
        duplicatePolicy: allowedDupKeys.size > 0 ? 'allow_selected' : duplicatePolicy,
        rows: payloadRows,
      });
      setCommitResult(res);
      if (res.importedLeads.length > 0) {
        onImported(res.importedLeads);
      }
      setStep('results');
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Bulk CSV import failed.');
    } finally {
      setIsCommitting(false);
    }
  };

  const handleRetryFailed = () => {
    if (!commitResult || commitResult.failedRows.length === 0) return;
    const failedKeys = new Set(commitResult.failedRows.map((f) => f.clientRowKey));
    const retrySubset = preparedRows.filter((r) => failedKeys.has(r.clientRowKey));
    if (retrySubset.length === 0) return;
    void handleCommitImport(retrySubset);
  };

  const filteredPreviewRows = useMemo(() => {
    if (!validationResult) return [];
    if (previewFilter === 'all') return validationResult.rows;
    return validationResult.rows.filter((r) => r.status === previewFilter);
  }, [validationResult, previewFilter]);

  const readyTotalWithOverrides = validationResult
    ? validationResult.summary.validRows +
      (duplicatePolicy === 'allow_selected' ? allowedDupKeys.size : 0)
    : 0;

  return (
    <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-4">
      <div className="ciq-card-elevated w-full max-w-4xl max-h-[92dvh] flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-[var(--border-primary)] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileSpreadsheet className="w-5 h-5 text-[var(--text-primary)] shrink-0" />
            <div className="min-w-0">
              <h2 className="font-mono text-[15px] font-bold text-[var(--text-primary)] truncate">
                Bulk Import Students &amp; Leads (CSV)
              </h2>
              <p className="text-[12px] text-[var(--text-secondary)] truncate">
                Step {step === 'upload' ? '1 of 4: Template & Upload' : step === 'mapping' ? '2 of 4: Map Columns' : step === 'preview' ? '3 of 4: Validate & Confirm' : '4 of 4: Import Summary'}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isValidating || isCommitting}
            onClick={onClose}
            aria-label="Close bulk import modal"
            className="ciq-btn-ghost !px-2 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-5 flex-1">
          {parseError && (
            <div
              className="px-3.5 py-2.5 rounded-[8px] border text-[13px] flex items-start gap-2"
              style={{
                backgroundColor: 'var(--status-danger-bg)',
                borderColor: 'var(--status-danger-border)',
                color: 'var(--status-danger-text)',
              }}
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="[overflow-wrap:anywhere]">{parseError}</span>
            </div>
          )}

          {isDemoOrOffline && (
            <div
              className="px-3.5 py-2.5 rounded-[8px] border text-[13px]"
              style={{
                backgroundColor: 'var(--status-warning-bg)',
                borderColor: 'var(--status-warning-border)',
                color: 'var(--status-warning-text)',
              }}
            >
              Demo / Offline Mode detected: persistent Firestore CSV import requires signing into a real Super Admin, Admin, or Team Lead account.
            </div>
          )}

          {step === 'upload' && (
            <div className="space-y-5">
              <div className="p-4 rounded-[10px] border border-[var(--border-primary)] bg-[var(--bg-elevated)] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="font-mono text-[13px] font-bold text-[var(--text-primary)]">
                    1. Download CSV Template
                  </div>
                  <p className="text-[12px] text-[var(--text-secondary)]">
                    Includes Student Name, Phone Number, Email, Course, Center, Assigned Counselor, Team Lead, Language, Lead Source, Lead Status, and Remarks.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => downloadTextFile('counseliq_students_template.csv', buildCsvTemplateContent())}
                  className="ciq-btn-secondary shrink-0"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  Download CSV Template
                </button>
              </div>

              {activeCenters.length > 0 && (
                <div>
                  <label
                    htmlFor="csv-default-center"
                    className="block font-mono text-[11px] font-bold text-[var(--text-secondary)] mb-1"
                  >
                    Default Center (used only if Center column is empty)
                  </label>
                  <select
                    id="csv-default-center"
                    value={defaultCenterId}
                    onChange={(e) => setDefaultCenterId(e.target.value)}
                    className="ciq-select w-full sm:max-w-xs"
                  >
                    {activeCenters.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  void handleFileChosen(e.dataTransfer.files[0]);
                }}
                className="border border-dashed border-[var(--border-input)] rounded-[10px] p-8 text-center bg-[var(--bg-elevated)] hover:bg-[var(--bg-secondary)] transition-colors space-y-3"
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,text/csv"
                  onChange={(e) => {
                    const chosen = e.target.files?.[0];
                    e.target.value = '';
                    void handleFileChosen(chosen);
                  }}
                  className="hidden"
                />
                <Upload className="w-7 h-7 text-[var(--text-muted)] mx-auto" />
                <div>
                  <p className="text-[14px] font-medium text-[var(--text-primary)]">
                    Drop your .csv file here, or browse to upload
                  </p>
                  <p className="font-mono text-[11px] text-[var(--text-muted)] mt-1">
                    Max 2 MB · Up to 500 student rows per import · Zero records created during preview
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="ciq-btn-primary"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Select CSV File
                </button>
              </div>
            </div>
          )}

          {step === 'mapping' && parsedCsv && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-[8px] border border-[var(--border-primary)] bg-[var(--bg-elevated)]">
                <div className="text-[13px] min-w-0">
                  <span className="font-mono font-bold text-[var(--text-primary)]">{fileName}</span>{' '}
                  <span className="text-[var(--text-secondary)]">
                    · {parsedCsv.rows.length} rows · {parsedCsv.headers.length} columns
                  </span>
                </div>
                <button
                  type="button"
                  onClick={resetAll}
                  className="ciq-btn-ghost !min-h-[30px] !px-2.5 !text-[11px]"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Replace / Remove File
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {parsedCsv.headers.map((header, idx) => (
                  <div
                    key={`${header}-${idx}`}
                    className="p-3 rounded-[8px] border border-[var(--border-primary)] bg-[var(--bg-card)] space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-[12px]">
                      <span className="font-mono font-bold text-[var(--text-primary)] truncate">
                        CSV: {header}
                      </span>
                      <span className="font-mono text-[10px] text-[var(--text-muted)] truncate max-w-[140px]">
                        e.g. {parsedCsv.rows[0]?.[idx] || '—'}
                      </span>
                    </div>
                    <select
                      aria-label={`Map column ${header}`}
                      value={columnMapping[idx] ?? ''}
                      onChange={(e) => {
                        const val = e.target.value as CsvTargetField;
                        setColumnMapping((prev) => ({ ...prev, [idx]: val }));
                      }}
                      className="ciq-select w-full !h-8 text-[12px]"
                    >
                      <option value="">— Unmapped (Ignore column) —</option>
                      {CSV_TARGET_FIELDS.map((field) => (
                        <option key={field.key} value={field.key}>
                          {field.label}
                          {field.required ? ' *' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            </div>
          )}

          {step === 'preview' && validationResult && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                {[
                  { label: 'Total CSV', value: validationResult.summary.totalRows },
                  { label: 'Valid', value: validationResult.summary.validRows },
                  { label: 'Invalid', value: validationResult.summary.invalidRows },
                  { label: 'Duplicates', value: validationResult.summary.duplicateRows },
                  { label: 'Ready', value: readyTotalWithOverrides },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className="p-3 rounded-[8px] border border-[var(--border-primary)] bg-[var(--bg-elevated)]"
                  >
                    <div className="font-mono text-[10px] uppercase text-[var(--text-muted)]">
                      {stat.label}
                    </div>
                    <div className="font-mono text-[18px] font-bold text-[var(--text-primary)] tabular-nums mt-0.5">
                      {stat.value}
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="ciq-segment">
                  {(['all', 'valid', 'duplicate', 'invalid'] as const).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      data-active={previewFilter === tab}
                      onClick={() => setPreviewFilter(tab)}
                      className="ciq-segment-btn capitalize"
                    >
                      {tab}
                    </button>
                  ))}
                </div>
                {validationResult.summary.duplicateRows > 0 && (
                  <span className="text-[12px] text-[var(--text-secondary)]">
                    Duplicates are skipped by default; existing student records are never overwritten.
                  </span>
                )}
              </div>

              <div className="border border-[var(--border-primary)] rounded-[8px] overflow-x-auto max-h-[320px]">
                <table className="w-full min-w-[760px] text-left border-collapse text-[12px]">
                  <thead className="sticky top-0 bg-[var(--bg-elevated)] border-b border-[var(--border-primary)] font-mono text-[11px]">
                    <tr>
                      <th className="py-2.5 px-3">#</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3">Student</th>
                      <th className="py-2.5 px-3">Contact</th>
                      <th className="py-2.5 px-3">Course &amp; Center</th>
                      <th className="py-2.5 px-3">Assigned To</th>
                      <th className="py-2.5 px-3">Notes / Issues</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-primary)]">
                    {filteredPreviewRows.map((row) => {
                      const canOverrideDup =
                        row.status === 'duplicate' &&
                        !row.duplicateReason?.includes('within this CSV');
                      return (
                        <tr key={row.clientRowKey}>
                          <td className="py-2 px-3 font-mono tabular-nums text-[var(--text-muted)]">
                            {row.rowNumber}
                          </td>
                          <td className="py-2 px-3 font-mono text-[11px] font-bold">
                            {row.status === 'valid' ? (
                              <span style={{ color: 'var(--status-success-text)' }}>READY</span>
                            ) : row.status === 'duplicate' ? (
                              <span style={{ color: 'var(--status-warning-text)' }}>DUPLICATE</span>
                            ) : (
                              <span style={{ color: 'var(--status-danger-text)' }}>INVALID</span>
                            )}
                          </td>
                          <td className="py-2 px-3 font-medium text-[var(--text-primary)]">
                            {row.name || '—'}
                          </td>
                          <td className="py-2 px-3 text-[var(--text-secondary)]">
                            <div>{row.phone || '—'}</div>
                            {row.email && <div className="text-[11px] text-[var(--text-muted)]">{row.email}</div>}
                          </td>
                          <td className="py-2 px-3 text-[var(--text-secondary)]">
                            <div>{row.preferredCourse || '—'}</div>
                            <div className="text-[11px] text-[var(--text-muted)]">
                              {row.centerName || 'Unresolved center'}
                            </div>
                          </td>
                          <td className="py-2 px-3 text-[var(--text-secondary)]">
                            {row.assignedCounselorName || '—'}
                          </td>
                          <td className="py-2 px-3 text-[11px] space-y-1">
                            {row.errors.length > 0 && (
                              <div style={{ color: 'var(--status-danger-text)' }}>
                                {row.errors.join(' ')}
                              </div>
                            )}
                            {row.duplicateReason && (
                              <div style={{ color: 'var(--status-warning-text)' }}>
                                {row.duplicateReason}
                              </div>
                            )}
                            {canOverrideDup && (
                              <label className="inline-flex items-center gap-1.5 cursor-pointer text-[var(--text-primary)]">
                                <input
                                  type="checkbox"
                                  checked={allowedDupKeys.has(row.clientRowKey)}
                                  onChange={(e) => {
                                    const next = new Set(allowedDupKeys);
                                    if (e.target.checked) {
                                      next.add(row.clientRowKey);
                                      setDuplicatePolicy('allow_selected');
                                    } else {
                                      next.delete(row.clientRowKey);
                                    }
                                    setAllowedDupKeys(next);
                                  }}
                                />
                                <span>Import anyway as new record</span>
                              </label>
                            )}
                            {row.status === 'valid' && (
                              <span className="text-[var(--text-muted)]">{row.leadStatus} · Ready</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {step === 'results' && commitResult && (
            <div className="space-y-4">
              <div className="p-4 rounded-[10px] border border-[var(--border-primary)] bg-[var(--bg-elevated)] flex items-start gap-3">
                <CheckCircle2
                  className="w-5 h-5 shrink-0 mt-0.5"
                  style={{ color: 'var(--status-success-text)' }}
                />
                <div className="space-y-1">
                  <div className="font-mono text-[14px] font-bold text-[var(--text-primary)]">
                    Import Finished ({commitResult.durationMs}ms · Job {commitResult.importJobId})
                  </div>
                  <p className="text-[13px] text-[var(--text-secondary)]">
                    Imported <strong>{commitResult.summary.importedCount}</strong> students into Firestore, skipped{' '}
                    <strong>{commitResult.summary.skippedDuplicatesCount}</strong> duplicates, and reported{' '}
                    <strong>{commitResult.summary.failedCount}</strong> failed rows.
                  </p>
                </div>
              </div>

              {(commitResult.failedRows.length > 0 || commitResult.skippedDuplicates.length > 0) && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      downloadTextFile(
                        `counseliq_import_report_${commitResult.importJobId}.csv`,
                        buildImportErrorReportCsv(
                          commitResult.failedRows,
                          commitResult.skippedDuplicates
                        )
                      )
                    }
                    className="ciq-btn-secondary"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download Error &amp; Duplicate Report
                  </button>
                  {commitResult.failedRows.length > 0 && (
                    <button
                      type="button"
                      disabled={isCommitting}
                      onClick={handleRetryFailed}
                      className="ciq-btn-primary"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Retry {commitResult.failedRows.length} Failed Rows
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-4 border-t border-[var(--border-primary)] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div>
            {step === 'mapping' && (
              <button type="button" onClick={() => setStep('upload')} className="ciq-btn-ghost">
                Back
              </button>
            )}
            {step === 'preview' && (
              <button type="button" onClick={() => setStep('mapping')} className="ciq-btn-ghost">
                Edit Mapping
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isValidating || isCommitting}
              onClick={onClose}
              className="ciq-btn-secondary"
            >
              {step === 'results' ? 'Done' : 'Cancel'}
            </button>

            {step === 'mapping' && (
              <button
                type="button"
                disabled={isValidating || isDemoOrOffline}
                onClick={() => void handleValidateRows()}
                className="ciq-btn-primary"
              >
                {isValidating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {isValidating ? 'Validating CSV...' : 'Validate & Preview Rows'}
              </button>
            )}

            {step === 'preview' && validationResult && (
              <button
                type="button"
                disabled={isCommitting || readyTotalWithOverrides === 0}
                onClick={() => void handleCommitImport()}
                className="ciq-btn-primary"
              >
                {isCommitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {isCommitting
                  ? 'Importing Students...'
                  : `Confirm & Import ${readyTotalWithOverrides} Students`}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
