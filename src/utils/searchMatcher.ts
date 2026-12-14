/**
 * Pure relevance scoring, fuzzy/typo-tolerant token matching, and safe snippet extraction
 * used identically by both the authenticated backend search engine and client offline fallback.
 */

export interface SearchableField {
  name: string;
  value: string | undefined | null;
  kind: 'id' | 'primary' | 'contact' | 'meta' | 'body';
}

export interface MatchOutcome {
  score: number;
  matchedField: string;
  matchedSnippetSource: string;
}

const MAX_EDIT_DISTANCE_SMALL = 1; // length 4..6
const MAX_EDIT_DISTANCE_LONG = 2;  // length >= 7

export function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeDigits(input: string): string {
  return input.replace(/[\s\-()+]/g, '').toLowerCase();
}

export function tokenizeQuery(query: string): string[] {
  const cleaned = normalizeText(query);
  if (!cleaned) return [];
  const rawTokens = cleaned.split(/[\s,/|]+/).filter(Boolean);
  // Deduplicate while preserving order
  return Array.from(new Set(rawTokens));
}

/**
 * Bounded Damerau-Levenshtein distance with early cutoff so typo tolerance stays O(n*m)
 * on short tokens and never incurs worst-case work on huge strings.
 */
export function boundedEditDistance(a: string, b: string, maxDist: number): number {
  const lenA = a.length;
  const lenB = b.length;
  if (Math.abs(lenA - lenB) > maxDist) return maxDist + 1;
  if (a === b) return 0;

  let prev2 = new Array<number>(lenB + 1).fill(0);
  let prev = new Array<number>(lenB + 1).fill(0);
  let curr = new Array<number>(lenB + 1).fill(0);

  for (let j = 0; j <= lenB; j += 1) prev[j] = j;

  for (let i = 1; i <= lenA; i += 1) {
    curr[0] = i;
    let rowMin = curr[0];
    const ca = a.charCodeAt(i - 1);

    for (let j = 1; j <= lenB; j += 1) {
      const cb = b.charCodeAt(j - 1);
      const cost = ca === cb ? 0 : 1;
      let d = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && ca === b.charCodeAt(j - 2) && a.charCodeAt(i - 2) === cb) {
        d = Math.min(d, prev2[j - 2] + 1);
      }
      curr[j] = d;
      if (d < rowMin) rowMin = d;
    }

    if (rowMin > maxDist) return maxDist + 1;
    const tmp = prev2;
    prev2 = prev;
    prev = curr;
    curr = tmp;
  }

  return prev[lenB];
}

function getAllowedTypoDistance(token: string): number {
  if (token.length < 4) return 0;
  if (token.length <= 6) return MAX_EDIT_DISTANCE_SMALL;
  return MAX_EDIT_DISTANCE_LONG;
}

function scoreSingleField(
  rawQuery: string,
  normQuery: string,
  digitQuery: string,
  tokens: string[],
  field: SearchableField
): { score: number; matchedTokens: Set<number> } {
  const rawVal = typeof field.value === 'string' ? field.value.trim() : '';
  if (!rawVal) return { score: 0, matchedTokens: new Set() };

  const normVal = normalizeText(rawVal);
  const words = normVal.split(/[^a-z0-9@.+-]+/).filter(Boolean);
  const matchedTokens = new Set<number>();

  // 1. Exact ID or reference match
  if (field.kind === 'id') {
    if (normVal === normQuery) {
      for (let i = 0; i < tokens.length; i += 1) matchedTokens.add(i);
      return { score: 1000, matchedTokens };
    }
    if (normVal.startsWith(normQuery)) {
      for (let i = 0; i < tokens.length; i += 1) matchedTokens.add(i);
      return { score: 780, matchedTokens };
    }
  }

  // 2. Exact name or title match
  if (field.kind === 'primary' && normVal === normQuery) {
    for (let i = 0; i < tokens.length; i += 1) matchedTokens.add(i);
    return { score: 850, matchedTokens };
  }

  // 3. Exact email / phone match
  if (field.kind === 'contact') {
    const valDigits = normalizeDigits(rawVal);
    if (
      normVal === normQuery ||
      (digitQuery.length >= 4 && valDigits === digitQuery) ||
      (digitQuery.length >= 6 && valDigits.endsWith(digitQuery))
    ) {
      for (let i = 0; i < tokens.length; i += 1) matchedTokens.add(i);
      return { score: 660, matchedTokens };
    }
    if (digitQuery.length >= 3 && valDigits.includes(digitQuery)) {
      for (let i = 0; i < tokens.length; i += 1) matchedTokens.add(i);
      return { score: 480, matchedTokens };
    }
  }

  // 4. Starts-with match on primary fields (or word-start on primary multi-word names)
  if (field.kind === 'primary') {
    if (normVal.startsWith(normQuery)) {
      for (let i = 0; i < tokens.length; i += 1) matchedTokens.add(i);
      return { score: 710, matchedTokens };
    }
    if (tokens.length === 1 && words.some((w) => w.startsWith(normQuery))) {
      matchedTokens.add(0);
      return { score: 610, matchedTokens };
    }
  }

  // 5. Full phrase substring match
  if (normQuery.length >= 2 && normVal.includes(normQuery)) {
    for (let i = 0; i < tokens.length; i += 1) matchedTokens.add(i);
    if (field.kind === 'primary') return { score: 540, matchedTokens };
    if (field.kind === 'id') return { score: 520, matchedTokens };
    if (field.kind === 'contact') return { score: 500, matchedTokens };
    if (field.kind === 'meta') return { score: 360, matchedTokens };
    return { score: 260, matchedTokens };
  }

  // 6. Token-level exact / partial / typo-tolerant matching
  let bestKindScore = 0;
  let fuzzyHits = 0;
  let exactHits = 0;

  for (let ti = 0; ti < tokens.length; ti += 1) {
    const token = tokens[ti];
    if (!token) continue;

    if (normVal.includes(token)) {
      matchedTokens.add(ti);
      exactHits += 1;
      continue;
    }

    // Typo tolerance on meaningful word tokens (>= 4 chars)
    const maxDist = getAllowedTypoDistance(token);
    if (maxDist > 0) {
      let matchedFuzzy = false;
      for (let wi = 0; wi < words.length; wi += 1) {
        const w = words[wi];
        if (w.length < 3 || w.length > 40) continue;
        // Skip very noisy prefix mismatch when token is 4 chars
        if (token.length <= 4 && w[0] !== token[0] && w[1] !== token[1]) continue;
        const dist = boundedEditDistance(token, w, maxDist);
        if (dist <= maxDist) {
          matchedTokens.add(ti);
          fuzzyHits += 1;
          matchedFuzzy = true;
          break;
        }
      }
      if (matchedFuzzy) continue;
    }

    // Digit-normalized contact match for individual token
    if (field.kind === 'contact') {
      const tokenDigits = normalizeDigits(token);
      if (tokenDigits.length >= 3 && normalizeDigits(rawVal).includes(tokenDigits)) {
        matchedTokens.add(ti);
        exactHits += 1;
      }
    }
  }

  if (matchedTokens.size === 0) {
    return { score: 0, matchedTokens };
  }

  const coverage = matchedTokens.size / tokens.length;
  const baseByKind =
    field.kind === 'id'
      ? 420
      : field.kind === 'primary'
      ? 380
      : field.kind === 'contact'
      ? 350
      : field.kind === 'meta'
      ? 240
      : 165;

  const penaltyForFuzzy = fuzzyHits > 0 && exactHits === 0 ? 0.72 : fuzzyHits > 0 ? 0.88 : 1;
  bestKindScore = Math.round(baseByKind * coverage * penaltyForFuzzy);

  // Guard against weak single-word accidental matches on multi-word queries
  if (tokens.length >= 2 && exactHits === 0 && fuzzyHits === 1 && field.kind === 'body') {
    return { score: 0, matchedTokens: new Set() };
  }

  // Also avoid false positives on 1-character queries in long body text
  if (normQuery.length === 1 && field.kind === 'body') {
    return { score: 0, matchedTokens: new Set() };
  }

  return { score: bestKindScore, matchedTokens };
}

/**
 * Evaluate a record across multiple SearchableFields.
 * Ensures multi-word queries require ALL tokens to match somewhere across the record's fields
 * (or strong phrase/fuzzy coverage) so unrelated records aren't returned just because one common word matched.
 */
export function evaluateRecordMatch(
  rawQuery: string,
  fields: SearchableField[]
): MatchOutcome | null {
  const normQuery = normalizeText(rawQuery);
  if (!normQuery) return null;

  const digitQuery = normalizeDigits(rawQuery);
  const tokens = tokenizeQuery(rawQuery);
  if (tokens.length === 0) return null;

  const coveredAcrossRecord = new Set<number>();
  let topScore = 0;
  let topField = fields[0]?.name ?? 'content';
  let topSource = '';
  let secondaryBoost = 0;

  for (const field of fields) {
    const res = scoreSingleField(rawQuery, normQuery, digitQuery, tokens, field);
    if (res.score <= 0) continue;

    res.matchedTokens.forEach((idx) => coveredAcrossRecord.add(idx));

    if (res.score > topScore) {
      topScore = res.score;
      topField = field.name;
      topSource = typeof field.value === 'string' ? field.value : '';
    } else if (res.score >= 120) {
      secondaryBoost += Math.min(25, Math.round(res.score * 0.08));
    }
  }

  if (topScore === 0) return null;

  // Enforce multi-word relevance: at least every token >= 2 chars (or 100% of <=2 tokens)
  // must be matched across the record's combined fields.
  if (tokens.length > 1) {
    const significantIndices = tokens
      .map((t, i) => ({ t, i }))
      .filter(({ t }) => t.length >= 2)
      .map(({ i }) => i);

    const requiredIndices =
      significantIndices.length > 0 ? significantIndices : tokens.map((_, i) => i);

    const matchedSigCount = requiredIndices.filter((i) => coveredAcrossRecord.has(i)).length;
    if (matchedSigCount < requiredIndices.length) {
      return null;
    }
  }

  const allTokensCoveredBonus = coveredAcrossRecord.size === tokens.length && tokens.length > 1 ? 65 : 0;
  return {
    score: topScore + allTokensCoveredBonus + Math.min(60, secondaryBoost),
    matchedField: topField,
    matchedSnippetSource: topSource,
  };
}

/**
 * Extracts a concise, readable excerpt centered around the first query or token match.
 */
export function buildExcerpt(text: string, query: string, maxLen = 140): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  if (cleaned.length <= maxLen) return cleaned;

  const lower = cleaned.toLowerCase();
  const normQ = normalizeText(query);
  let matchIdx = normQ ? lower.indexOf(normQ) : -1;

  if (matchIdx === -1) {
    const tokens = tokenizeQuery(query);
    for (const token of tokens) {
      if (token.length < 2) continue;
      const idx = lower.indexOf(token);
      if (idx !== -1) {
        matchIdx = idx;
        break;
      }
    }
  }

  if (matchIdx === -1) {
    return `${cleaned.slice(0, maxLen - 1).trimEnd()}…`;
  }

  const contextBefore = 42;
  const start = Math.max(0, matchIdx - contextBefore);
  const end = Math.min(cleaned.length, start + maxLen);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < cleaned.length ? '…' : '';
  return `${prefix}${cleaned.slice(start, end).trim()}${suffix}`;
}

export interface TextHighlightSegment {
  text: string;
  highlighted: boolean;
}

/**
 * Splits a plain string into plain & highlighted segments using safe index scanning
 * (zero HTML injection / zero dangerouslySetInnerHTML).
 */
export function splitHighlightSegments(text: string, query: string): TextHighlightSegment[] {
  if (!text) return [];
  const tokens = tokenizeQuery(query).filter((t) => t.length >= 2);
  const normQ = normalizeText(query);
  const needles = Array.from(
    new Set([...(normQ.length >= 2 ? [normQ] : []), ...tokens])
  ).sort((a, b) => b.length - a.length);

  if (needles.length === 0) {
    return [{ text, highlighted: false }];
  }

  const lower = text.toLowerCase();
  const ranges: Array<{ start: number; end: number }> = [];

  for (const needle of needles) {
    let cursor = 0;
    while (cursor < lower.length) {
      const idx = lower.indexOf(needle, cursor);
      if (idx === -1) break;
      ranges.push({ start: idx, end: idx + needle.length });
      cursor = idx + needle.length;
    }
  }

  if (ranges.length === 0) {
    return [{ text, highlighted: false }];
  }

  ranges.sort((a, b) => a.start - b.start || b.end - a.end);
  const merged: Array<{ start: number; end: number }> = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && r.start <= last.end) {
      last.end = Math.max(last.end, r.end);
    } else {
      merged.push({ ...r });
    }
  }

  const segments: TextHighlightSegment[] = [];
  let pos = 0;
  for (const r of merged) {
    if (r.start > pos) {
      segments.push({ text: text.slice(pos, r.start), highlighted: false });
    }
    segments.push({ text: text.slice(r.start, r.end), highlighted: true });
    pos = r.end;
  }
  if (pos < text.length) {
    segments.push({ text: text.slice(pos), highlighted: false });
  }
  return segments;
}
