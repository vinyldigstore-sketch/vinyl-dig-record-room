import { useCallback, useEffect, useRef, useState } from 'react';
import {
  articleSpotifyCacheKey,
  articleSpotifyCacheMaxAgeMs,
  fetchArticleSpotifyCandidates,
  parseArticleSpotifyCandidate,
  type ArticleSpotifyCandidate,
} from '../lib/article-spotify';

export type ArticleSpotifyStatus = 'idle' | 'loading' | 'success' | 'empty' | 'unparsed' | 'error' | 'unavailable';

type CachedArticleSpotify = {
  fetchedAt: number;
  selectedShareUrl: string | null;
  candidates: ArticleSpotifyCandidate[];
};

export type ArticleSpotifyState = Readonly<{
  recordId: string | null;
  status: ArticleSpotifyStatus;
  candidates: ArticleSpotifyCandidate[];
  selectedCandidate: ArticleSpotifyCandidate | null;
  duplicateCount?: number;
  message: string | null;
}>;

const EMPTY_STATE: ArticleSpotifyState = {
  recordId: null,
  status: 'idle',
  candidates: [],
  selectedCandidate: null,
  message: null,
};

function readCache(): Record<string, CachedArticleSpotify> {
  if (typeof window === 'undefined') return {};
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(articleSpotifyCacheKey) ?? '{}');
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    const result: Record<string, CachedArticleSpotify> = {};
    for (const [recordId, raw] of Object.entries(value)) {
      if (!raw || typeof raw !== 'object') continue;
      const candidate = raw as Partial<CachedArticleSpotify>;
      if (
        typeof candidate.fetchedAt !== 'number' ||
        !Array.isArray(candidate.candidates) ||
        !(typeof candidate.selectedShareUrl === 'string' || candidate.selectedShareUrl === null)
      ) continue;
      const candidates = candidate.candidates
        .filter((item): item is ArticleSpotifyCandidate =>
          !!item && typeof item === 'object' && typeof item.shareUrl === 'string',
        )
        .map((item) => parseArticleSpotifyCandidate(item.shareUrl))
        .filter((item): item is ArticleSpotifyCandidate => item !== null);
      result[recordId] = {
        fetchedAt: candidate.fetchedAt,
        selectedShareUrl: candidate.selectedShareUrl,
        candidates,
      };
    }
    return result;
  } catch {
    return {};
  }
}

function writeCache(recordId: string, value: CachedArticleSpotify): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      articleSpotifyCacheKey,
      JSON.stringify({ ...readCache(), [recordId]: value }),
    );
  } catch {
    // Article discovery remains usable when this device cannot persist the cache.
  }
}

function stateFromCache(recordId: string, cached: CachedArticleSpotify): ArticleSpotifyState {
  const selectedCandidate = cached.candidates.find((item) => item.shareUrl === cached.selectedShareUrl) ?? null;
  return {
    recordId,
    status: cached.candidates.length === 0 ? 'empty' : 'success',
    candidates: cached.candidates,
    selectedCandidate,
    message: null,
  };
}

export function useArticleSpotifyLinks(options: {
  recordId: string;
  articleUrl?: string | null;
  articleSlug?: string | null;
  enabled: boolean;
}) {
  const { recordId, articleUrl, articleSlug, enabled } = options;
  const [refreshRevision, setRefreshRevision] = useState(0);
  const [state, setState] = useState<ArticleSpotifyState>(EMPTY_STATE);
  const refreshRequestedFor = useRef<string | null>(null);

  useEffect(() => {
    if (!enabled) {
      setState(EMPTY_STATE);
      return;
    }
    if (!articleUrl || !articleSlug) {
      setState({
        recordId,
        status: 'unavailable',
        candidates: [],
        selectedCandidate: null,
        message: '記事情報を取得できません。',
      });
      return;
    }

    const controller = new AbortController();
    let active = true;
    const cached = readCache()[recordId];
    const forceRefresh = refreshRequestedFor.current === recordId;
    if (forceRefresh) refreshRequestedFor.current = null;

    if (
      !forceRefresh &&
      cached &&
      Date.now() - cached.fetchedAt < articleSpotifyCacheMaxAgeMs
    ) {
      setState(stateFromCache(recordId, cached));
      return () => controller.abort();
    }

    setState({
      recordId,
      status: 'loading',
      candidates: [],
      selectedCandidate: null,
      message: null,
    });

    void fetchArticleSpotifyCandidates(articleUrl, articleSlug, controller.signal)
      .then((candidates) => {
        if (!active) return;
        const previousSelection = cached?.selectedShareUrl;
        const selectedShareUrl = candidates.length === 1
          ? candidates[0].shareUrl
          : candidates.some((item) => item.shareUrl === previousSelection)
            ? previousSelection ?? null
            : null;
        const nextCache = { fetchedAt: Date.now(), selectedShareUrl, candidates };
        writeCache(recordId, nextCache);
        setState(stateFromCache(recordId, nextCache));
      })
      .catch(() => {
        if (!active || controller.signal.aborted) return;
        setState({
          recordId,
          status: 'error',
          candidates: [],
          selectedCandidate: null,
          message: '記事情報を取得できません。',
        });
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [articleSlug, articleUrl, enabled, recordId, refreshRevision]);

  const refresh = useCallback(() => {
    if (!enabled) return;
    refreshRequestedFor.current = recordId;
    setRefreshRevision((value) => value + 1);
  }, [enabled, recordId]);

  const selectCandidate = useCallback((shareUrl: string) => {
    setState((current) => {
      if (current.recordId !== recordId || current.status !== 'success') return current;
      const selected = current.candidates.find((item) => item.shareUrl === shareUrl);
      if (!selected) return current;
      writeCache(recordId, {
        fetchedAt: readCache()[recordId]?.fetchedAt ?? Date.now(),
        selectedShareUrl: selected.shareUrl,
        candidates: current.candidates,
      });
      return { ...current, selectedCandidate: selected };
    });
  }, [recordId]);

  if (!enabled) return { ...EMPTY_STATE, refresh, selectCandidate };
  if (state.recordId !== recordId) {
    return {
      recordId,
      status: 'loading' as const,
      candidates: [],
      selectedCandidate: null,
      message: null,
      refresh,
      selectCandidate,
    };
  }
  return { ...state, refresh, selectCandidate };
}
