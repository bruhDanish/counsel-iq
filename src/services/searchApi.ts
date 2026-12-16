import { auth, isFirebaseConfigured } from '../lib/firebase';
import type { SearchCategory, SearchResponse } from '../types/search';
import { searchDemoWorkspace } from './demoApi';
import {
  searchWorkspaceDataset,
  type SearchDatasetInput,
} from '../utils/universalSearchBuilder';

const CACHE_TTL_MS = 30_000;
const MAX_CACHE_ENTRIES = 36;

interface CachedSearchEntry {
  uid: string;
  expiresAt: number;
  response: SearchResponse;
}

const searchQueryCache = new Map<string, CachedSearchEntry>();

export function clearSearchCache(): void {
  searchQueryCache.clear();
}

function makeCacheKey(
  uid: string,
  query: string,
  category: SearchCategory | undefined,
  limit: number,
  offset: number
): string {
  return `${uid}|${category ?? 'all'}|${offset}|${limit}|${query.trim().toLowerCase()}`;
}

export interface SearchRequestParams {
  query: string;
  category?: SearchCategory;
  limit?: number;
  offset?: number;
  signal?: AbortSignal;
  demoToken?: string | null;
  demoPersonaKey?: string | null;
  useOfflineDemo?: boolean;
  offlineDataset?: Omit<SearchDatasetInput, 'query' | 'category' | 'limit' | 'offset'>;
}

export class UniversalSearchError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'UniversalSearchError';
    this.status = status;
  }
}

async function getOptionalToken(forceRefresh = false): Promise<string | null> {
  const currentUser = auth?.currentUser;
  if (!currentUser) return null;
  return currentUser.getIdToken(forceRefresh);
}

export async function runUniversalSearch(
  params: SearchRequestParams
): Promise<SearchResponse> {
  const trimmed = params.query.trim();
  const limit = params.limit ?? 24;
  const offset = params.offset ?? 0;

  if (!trimmed) {
    return {
      query: '',
      totalCount: 0,
      returnedCount: 0,
      hasMore: false,
      offset,
      limit,
      tookMs: 0,
      categoryCounts: [],
      results: [],
    };
  }

  const uid =
    params.demoToken && params.demoPersonaKey
      ? `demo:${params.demoPersonaKey}`
      : (auth?.currentUser?.uid ?? (params.useOfflineDemo ? 'offline-demo' : 'anon'));
  const cacheKey = makeCacheKey(uid, trimmed, params.category, limit, offset);
  const cached = searchQueryCache.get(cacheKey);
  if (cached && cached.uid === uid && cached.expiresAt > Date.now()) {
    return cached.response;
  }

  // Visitor Demo Mode routes strictly through the isolated /api/demo/search endpoint
  if (params.demoToken && params.demoToken.startsWith('demo.')) {
    const response = await searchDemoWorkspace(params.demoToken, {
      query: trimmed,
      category: params.category,
      limit,
      offset,
      signal: params.signal,
    });
    if (searchQueryCache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = searchQueryCache.keys().next().value;
      if (oldestKey) searchQueryCache.delete(oldestKey);
    }
    searchQueryCache.set(cacheKey, {
      uid,
      expiresAt: Date.now() + CACHE_TTL_MS,
      response,
    });
    return response;
  }

  // Offline demo fallback (strictly when Firebase is unconfigured or user explicitly chose Offline Demo)
  if ((!isFirebaseConfigured || params.useOfflineDemo) && params.offlineDataset) {
    const response = searchWorkspaceDataset({
      query: trimmed,
      category: params.category,
      limit,
      offset,
      ...params.offlineDataset,
    });
    if (searchQueryCache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = searchQueryCache.keys().next().value;
      if (oldestKey) searchQueryCache.delete(oldestKey);
    }
    searchQueryCache.set(cacheKey, {
      uid,
      expiresAt: Date.now() + CACHE_TTL_MS,
      response,
    });
    return response;
  }

  const searchParams = new URLSearchParams({
    q: trimmed,
    limit: String(limit),
    offset: String(offset),
  });
  if (params.category) {
    searchParams.set('category', params.category);
  }

  const url = `/api/search?${searchParams.toString()}`;
  const executeFetch = async (token: string | null) =>
    fetch(url, {
      method: 'GET',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      signal: params.signal,
    });

  let token = await getOptionalToken(false);
  if (isFirebaseConfigured && !token) {
    throw new UniversalSearchError('Sign in required to search workspace records.', 401);
  }

  let res = await executeFetch(token);
  if (res.status === 401 && auth?.currentUser) {
    token = await getOptionalToken(true);
    res = await executeFetch(token);
  }

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new UniversalSearchError(
      errBody.error || `Search request failed (${res.status}).`,
      res.status
    );
  }

  const data = (await res.json()) as SearchResponse;

  if (searchQueryCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = searchQueryCache.keys().next().value;
    if (oldestKey) searchQueryCache.delete(oldestKey);
  }
  searchQueryCache.set(cacheKey, {
    uid,
    expiresAt: Date.now() + CACHE_TTL_MS,
    response: data,
  });

  return data;
}
