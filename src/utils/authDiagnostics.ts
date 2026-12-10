export type AuthDiagnosticEvent =
  | 'auth_init'
  | 'auth_state_changed'
  | 'login_success'
  | 'login_failure'
  | 'profile_lookup'
  | 'first_login_init'
  | 'role_resolved'
  | 'institution_verified'
  | 'api_auth_failure'
  | 'route_guard'
  | 'render_error'
  | 'sign_out';

const SENSITIVE_KEY_PATTERN = /token|password|secret|apikey|api_key|credential|private_key|phone|email/i;

function sanitizePayload(data?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!data) return undefined;
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data)) {
    if (SENSITIVE_KEY_PATTERN.test(k)) {
      clean[k] = typeof v === 'string' && v.length > 0 ? '[redacted]' : Boolean(v);
    } else if (typeof v === 'string' && v.length > 160) {
      clean[k] = `${v.slice(0, 120)}...`;
    } else {
      clean[k] = v;
    }
  }
  return clean;
}

export function diagAuth(event: AuthDiagnosticEvent, details?: Record<string, unknown>): void {
  if (!import.meta.env?.DEV) return;
  const safe = sanitizePayload(details);
  if (safe) {
    console.info(`[CounselIQ:AuthDiag] ${event}`, safe);
  } else {
    console.info(`[CounselIQ:AuthDiag] ${event}`);
  }
}
