import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Album } from '../data/albums';
import {
  articleSpotifyCacheKey,
  articleSpotifyCacheKeyV4,
  articleSpotifyCacheKeyV5,
  articleSpotifyCacheMaxAgeMs,
  fetchArticleSpotifyCandidatesForRecords,
  parseArticleSpotifyCandidate,
  type ArticleSpotifyCandidate,
} from '../lib/article-spotify';
import { getRequiredSpotifyAlbum } from '../lib/required-spotify-albums';
import type { ArticleSpotifyState, ArticleSpotifyStatus } from './useArticleSpotifyLinks';

type CachedArticleSpotify = {
  fetchedAt: number;
  articleUrl: string;
  articleSlug: string;
  selectedShareUrl: string | null;
  candidates: ArticleSpotifyCandidate[];
  status?: 'success' | 'empty' | 'unparsed';
  duplicateCount?: number;
};

type ArticleCollectionState = Readonly<Record<string, ArticleSpotifyState>>;

const EMPTY_STATE: ArticleCollectionState = {};

function readCache(key: string): Record<string, CachedArticleSpotify> {
  if (typeof window === 'undefined') return {};
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(key) ?? '{}');
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    const result: Record<string, CachedArticleSpotify> = {};
    for (const [recordId, raw] of Object.entries(value)) {
      if (!raw || typeof raw !== 'object') continue;
      const candidate = raw as Partial<CachedArticleSpotify>;
      if (
        typeof candidate.fetchedAt !== 'number' ||
        typeof candidate.articleUrl !== 'string' ||
        typeof candidate.articleSlug !== 'string' ||
        !Array.isArray(candidate.candidates) ||
        !(typeof candidate.selectedShareUrl === 'string' || candidate.selectedShareUrl === null)
      ) continue;
      result[recordId] = {
        fetchedAt: candidate.fetchedAt,
        articleUrl: candidate.articleUrl,
        articleSlug: candidate.articleSlug,
        selectedShareUrl: candidate.selectedShareUrl,
        status: candidate.status === 'success' || candidate.status === 'empty' || candidate.status === 'unparsed'
          ? candidate.status
          : undefined,
        candidates: candidate.candidates
          .filter((item): item is ArticleSpotifyCandidate =>
            !!item && typeof item === 'object' && typeof item.shareUrl === 'string',
          )
          .map((item) => parseArticleSpotifyCandidate(item.shareUrl))
          .filter((item): item is ArticleSpotifyCandidate => item !== null),
        duplicateCount: typeof candidate.duplicateCount === 'number' ? candidate.duplicateCount : 0,
      };
    }
    return result;
  } catch {
    return {};
  }
}

function readLegacySelections(): Record<string, string | null> {
  if (typeof window === 'undefined') return {};
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(articleSpotifyCacheKey) ?? '{}');
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    const selections: Record<string, string | null> = {};
    for (const [recordId, raw] of Object.entries(value)) {
      if (!raw || typeof raw !== 'object') continue;
      const entry = raw as { selectedShareUrl?: unknown };
      selections[recordId] =
        typeof entry.selectedShareUrl === 'string' ? entry.selectedShareUrl : null;
    }
    return selections;
  } catch {
    return {};
  }
}

function writeCache(recordId: string, value: CachedArticleSpotify): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      articleSpotifyCacheKeyV5,
      JSON.stringify({ ...readCache(articleSpotifyCacheKeyV5), [recordId]: value }),
    );
  } catch {
    // Article discovery remains available if this browser cannot persist the cache.
  }
}

function writeCacheSnapshot(cache: Record<string, CachedArticleSpotify>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(articleSpotifyCacheKeyV5, JSON.stringify(cache));
  } catch {
    // Fresh article links are still used in memory when browser storage is unavailable.
  }
}

function migrateV4Cache(targetRecordIds: ReadonlySet<string>): void {
  if (typeof window === 'undefined') return;
  const legacy = readCache(articleSpotifyCacheKeyV4);
  const current = readCache(articleSpotifyCacheKeyV5);
  const migrated = { ...legacy, ...current };
  for (const [recordId, entry] of Object.entries(migrated)) {
    if (
      targetRecordIds.has(recordId) ||
      getRequiredSpotifyAlbum({ articleSlug: entry.articleSlug })
    ) {
      delete migrated[recordId];
    }
  }

  try {
    window.localStorage.setItem(articleSpotifyCacheKeyV5, JSON.stringify(migrated));
    window.localStorage.removeItem(articleSpotifyCacheKeyV4);
  } catch {
    // v4 is only a migration source; target records still bypass cache and fetch fresh.
  }
}

function stateFromCache(recordId: string, cached: CachedArticleSpotify): ArticleSpotifyState {
  return {
    recordId,
    status: cached.status ?? (cached.candidates.length === 0 ? 'empty' : 'success'),
    candidates: cached.candidates,
    selectedCandidate: cached.candidates.find((item) => item.shareUrl === cached.selectedShareUrl) ?? null,
    duplicateCount: cached.duplicateCount ?? 0,
    message: null,
  };
}

function stateForStatus(
  recordId: string,
  status: ArticleSpotifyStatus,
  message: string | null = null,
): ArticleSpotifyState {
  return {
    recordId,
    status,
    candidates: [],
    selectedCandidate: null,
    duplicateCount: 0,
    message,
  };
}

export function useArticleSpotifyCollection(albums: Album[]) {
  const [state, setState] = useState<ArticleCollectionState>(EMPTY_STATE);
  const [refreshRevision, setRefreshRevision] = useState(0);
  const refreshIdsRef = useRef<Set<string>>(new Set());
  const initialTargetFetchesRef = useRef<Set<string>>(new Set());
  const cacheMigrationCompleteRef = useRef(false);

  const references = useMemo(
    () => albums.map((album) => ({
      recordId: album.id,
      articleUrl: album.articleUrl,
      articleSlug: album.articleSlug,
      artist: album.artist,
      title: album.title,
    })),
    [albums],
  );

  useEffect(() => {
    if (references.length === 0) {
      setState(EMPTY_STATE);
      return;
    }
    const controller = new AbortController();
    let active = true;
    const targetRecordIds = new Set(
      references
        .filter((reference) => getRequiredSpotifyAlbum(reference))
        .map((reference) => reference.recordId),
    );
    if (!cacheMigrationCompleteRef.current) {
      migrateV4Cache(targetRecordIds);
      cacheMigrationCompleteRef.current = true;
    }
    const cachedV5 = readCache(articleSpotifyCacheKeyV5);
    const legacySelections = readLegacySelections();
    const next: Record<string, ArticleSpotifyState> = {};
    const invalidatedRecordIds = new Set<string>();
    const referencesToFetch = references.filter((reference) => {
      const { recordId, articleUrl, articleSlug } = reference;
      const requiredAlbum = getRequiredSpotifyAlbum(reference);
      if (!articleUrl || !articleSlug) {
        next[recordId] = requiredAlbum
          ? stateForStatus(
              recordId,
              'error',
              '対象アルバムの記事リンクがありません。古い単曲リンクは表示していません。',
            )
          : stateForStatus(recordId, 'unavailable');
        return false;
      }
      const cached = cachedV5[recordId];
      const forceRefresh = refreshIdsRef.current.has(recordId);
      const forceInitialTargetFetch = !!requiredAlbum &&
        !initialTargetFetchesRef.current.has(recordId);
      if (requiredAlbum && (forceRefresh || forceInitialTargetFetch)) {
        initialTargetFetchesRef.current.add(recordId);
        invalidatedRecordIds.add(recordId);
        delete cachedV5[recordId];
        next[recordId] = stateForStatus(
          recordId,
          'loading',
          '記事の最新Spotifyアルバムリンクを確認しています。',
        );
        return true;
      }
      if (
        !forceRefresh &&
        cached &&
        cached.articleUrl === articleUrl &&
        cached.articleSlug === articleSlug &&
        Date.now() - cached.fetchedAt < articleSpotifyCacheMaxAgeMs
      ) {
        next[recordId] = stateFromCache(recordId, cached);
        return false;
      }
      next[recordId] = stateForStatus(recordId, 'loading');
      return true;
    });
    if (invalidatedRecordIds.size > 0) writeCacheSnapshot(cachedV5);
    refreshIdsRef.current.clear();
    setState(next);

    if (referencesToFetch.length === 0) {
      return () => controller.abort();
    }

    void fetchArticleSpotifyCandidatesForRecords(referencesToFetch, controller.signal)
      .then((results) => {
        if (!active) return;
        const completed = { ...next };
        for (const reference of referencesToFetch) {
          const result = results[reference.recordId];
          if (!result) {
            completed[reference.recordId] = stateForStatus(
              reference.recordId,
              'error',
              getRequiredSpotifyAlbum(reference)
                ? '記事の最新Spotifyアルバムリンクを取得できませんでした。古い単曲リンクは表示していません。再取得してください。'
                : '記事情報を取得できませんでした。再試行してください。',
            );
            continue;
          }
          const requiredAlbum = getRequiredSpotifyAlbum(reference);
          const requiredCandidate = requiredAlbum
            ? result.candidates.find((candidate) =>
                candidate.spotifyEntityType === 'album' &&
                candidate.spotifyUri === requiredAlbum.spotifyUri,
              ) ?? null
            : null;
          if (requiredAlbum && (result.status !== 'success' || !requiredCandidate)) {
            completed[reference.recordId] = stateForStatus(
              reference.recordId,
              'error',
              '記事から指定Spotifyアルバムを確認できませんでした。古い単曲リンクは表示していません。再取得してください。',
            );
            continue;
          }

          const candidates = requiredAlbum
            ? [requiredCandidate!]
            : result.candidates;
          const previousSelection = requiredAlbum
            ? null
            : cachedV5[reference.recordId]?.selectedShareUrl ??
              legacySelections[reference.recordId] ?? null;
          const selectedShareUrl = requiredAlbum
            ? requiredAlbum.shareUrl
            : candidates.length === 1
              ? candidates[0].shareUrl
              : candidates.some((candidate) => candidate.shareUrl === previousSelection)
                ? previousSelection
                : null;
          const cacheEntry: CachedArticleSpotify = {
            fetchedAt: Date.now(),
            articleUrl: reference.articleUrl ?? '',
            articleSlug: reference.articleSlug ?? '',
            selectedShareUrl,
            candidates,
            status: result.status === 'success' || result.status === 'empty' || result.status === 'unparsed'
              ? result.status
              : undefined,
            duplicateCount: requiredAlbum ? 0 : result.duplicateCount,
          };
          writeCache(reference.recordId, cacheEntry);
          completed[reference.recordId] = {
            recordId: reference.recordId,
            status: result.status,
            candidates,
            selectedCandidate: candidates.find((candidate) => candidate.shareUrl === selectedShareUrl) ?? null,
            duplicateCount: requiredAlbum ? 0 : result.duplicateCount,
            message: result.message,
          };
        }
        setState(completed);
      })
      .catch(() => {
        if (!active || controller.signal.aborted) return;
        const failed = { ...next };
        for (const reference of referencesToFetch) {
          failed[reference.recordId] = stateForStatus(
            reference.recordId,
            'error',
            getRequiredSpotifyAlbum(reference)
              ? '記事の最新Spotifyアルバムリンクを取得できませんでした。古い単曲リンクは表示していません。再取得してください。'
              : '記事情報を取得できませんでした。再試行してください。',
          );
        }
        setState(failed);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [references, refreshRevision]);

  const selectCandidate = useCallback((recordId: string, shareUrl: string) => {
    setState((current) => {
      const currentRecord = current[recordId];
      if (!currentRecord || currentRecord.status !== 'success') return current;
      const selected = currentRecord.candidates.find((candidate) => candidate.shareUrl === shareUrl);
      if (!selected) return current;
      const album = albums.find((item) => item.id === recordId);
      if (album?.articleUrl && album.articleSlug) {
        writeCache(recordId, {
          fetchedAt: readCache(articleSpotifyCacheKeyV4)[recordId]?.fetchedAt ?? Date.now(),
          articleUrl: album.articleUrl,
          articleSlug: album.articleSlug,
          selectedShareUrl: selected.shareUrl,
          candidates: currentRecord.candidates,
          status: currentRecord.status === 'success' || currentRecord.status === 'empty' || currentRecord.status === 'unparsed'
            ? currentRecord.status
            : undefined,
          duplicateCount: currentRecord.duplicateCount ?? 0,
        });
      }
      return {
        ...current,
        [recordId]: { ...currentRecord, selectedCandidate: selected },
      };
    });
  }, [albums]);

  const refresh = useCallback((recordId: string) => {
    refreshIdsRef.current.add(recordId);
    const album = albums.find((item) => item.id === recordId);
    const requiredAlbum = album ? getRequiredSpotifyAlbum(album) : null;
    setState((current) => ({
      ...current,
      [recordId]: stateForStatus(
        recordId,
        'loading',
        requiredAlbum
          ? '記事の最新Spotifyアルバムリンクを確認しています。'
          : '記事からSpotifyリンクを再取得しています。',
      ),
    }));
    setRefreshRevision((value) => value + 1);
  }, [albums]);

  return { byRecordId: state, selectCandidate, refresh };
}
