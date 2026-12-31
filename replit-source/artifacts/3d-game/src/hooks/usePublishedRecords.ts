import { useCallback, useEffect, useState } from 'react';
import type { Album } from '../data/albums';
import { WEEKLY_SIX_VOL04_TITLE, weeklySixVol04Records } from '../data/weekly-six-vol04';
import { parseMusicServiceLink } from '../lib/music-service-links';
import { supabasePublicClient } from '../lib/supabase';

type PublicRecordRow = {
  id: string;
  artist: string;
  album: string;
  genre: string | null;
  article_slug: string | null;
  article_url: string | null;
  cover_image_url: string | null;
  is_published: boolean;
  spotify_id: string | null;
  spotify_type: string | null;
};

export type PublishedRecordsState = Readonly<{
  status: 'loading' | 'success' | 'partial' | 'error' | 'unavailable';
  albums: Album[];
  refresh: () => void;
}>;

type ReadResult = Readonly<{
  status: 'success' | 'partial' | 'error' | 'unavailable';
  albums: Album[];
}>;

const PAGE_SIZE = 500;
const PUBLIC_RECORDS_TIMEOUT_MS = 15_000;
const ID_PATTERN = /^[A-Za-z0-9]{22}$/;
const SPOTIFY_TYPES = new Set(['track', 'album', 'playlist']);
const PUBLIC_RECORD_COLUMNS = [
  'id',
  'artist',
  'album',
  'genre',
  'article_slug',
  'article_url',
  'cover_image_url',
  'is_published',
  'spotify_id',
  'spotify_type',
].join(', ');

const JACKET_PALETTE = [
  { color: '#b6945d', accent: '#45584d' },
  { color: '#bd5f48', accent: '#e4b66c' },
  { color: '#44636b', accent: '#c2a373' },
  { color: '#966b83', accent: '#d4a68b' },
  { color: '#857455', accent: '#48545b' },
  { color: '#a65f45', accent: '#52604b' },
] as const;

const INITIAL_STATE: Omit<PublishedRecordsState, 'refresh'> = {
  status: 'loading',
  albums: [],
};

function normalizeName(value: string): string {
  return value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
}

function compareStable(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function isPublicRecordRow(value: unknown): value is PublicRecordRow {
  if (!value || typeof value !== 'object') return false;
  const row = value as Record<string, unknown>;
  return typeof row.id === 'string' &&
    typeof row.artist === 'string' &&
    typeof row.album === 'string' &&
    (typeof row.genre === 'string' || row.genre === null) &&
    (typeof row.article_slug === 'string' || row.article_slug === null) &&
    (typeof row.article_url === 'string' || row.article_url === null) &&
    (typeof row.cover_image_url === 'string' || row.cover_image_url === null) &&
    typeof row.is_published === 'boolean' &&
    (typeof row.spotify_id === 'string' || row.spotify_id === null) &&
    (typeof row.spotify_type === 'string' || row.spotify_type === null);
}

function safeHttpsUrl(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

function catalogSpotifyFields(row: PublicRecordRow): Pick<Album, 'spotifyId' | 'spotifyType'> {
  const id = row.spotify_id?.trim() ?? '';
  const type = row.spotify_type?.trim().toLowerCase() ?? '';
  return ID_PATTERN.test(id) && SPOTIFY_TYPES.has(type)
    ? { spotifyId: id, spotifyType: type as 'track' | 'album' | 'playlist' }
    : { spotifyId: null, spotifyType: null };
}

function toAlbum(row: PublicRecordRow, index: number): Album {
  const weeklyMetadata = weeklySixVol04Records.find((candidate) =>
    normalizeName(candidate.artist) === normalizeName(row.artist) &&
    normalizeName(candidate.album) === normalizeName(row.album),
  );
  const articleUrl = safeHttpsUrl(row.article_url);
  const coverImageUrl = safeHttpsUrl(row.cover_image_url);

  return {
    id: row.id,
    title: row.album,
    artist: row.artist,
    year: weeklyMetadata?.releaseYear ?? '—',
    side: weeklyMetadata ? WEEKLY_SIX_VOL04_TITLE : 'PUBLIC RECORDS',
    color: weeklyMetadata?.color ?? JACKET_PALETTE[index % JACKET_PALETTE.length].color,
    accent: weeklyMetadata?.accent ?? JACKET_PALETTE[index % JACKET_PALETTE.length].accent,
    note: row.genre ?? weeklyMetadata?.genre ?? '',
    source: 'collection',
    genre: row.genre ?? weeklyMetadata?.genre ?? null,
    coverImageUrl,
    articleUrl,
    articleSlug: row.article_slug?.trim() || null,
    collectionRecordKind: 'shared',
    ...catalogSpotifyFields(row),
  };
}

async function readPublishedRecords(signal: AbortSignal): Promise<ReadResult> {
  const client = supabasePublicClient;
  if (!client) return { status: 'unavailable', albums: [] };

  const rowsById = new Map<string, PublicRecordRow>();
  let cursor: string | null = null;
  let partial = false;
  const seenCursors = new Set<string>();

  while (!signal.aborted) {
    let query = client
      .from('records')
      .select(PUBLIC_RECORD_COLUMNS)
      .eq('is_published', true)
      .order('id', { ascending: true })
      .limit(PAGE_SIZE);
    if (cursor) query = query.gt('id', cursor);

    const { data, error } = await query.abortSignal(signal);
    if (signal.aborted) return { status: 'error', albums: [] };
    if (error || !Array.isArray(data)) {
      return {
        status: rowsById.size > 0 ? 'partial' : 'error',
        albums: sortAndMapRecords(rowsById),
      };
    }
    if (data.length === 0) break;

    let nextCursor: string | null = null;
    for (const value of data) {
      if (value && typeof value === 'object' && typeof (value as Record<string, unknown>).id === 'string') {
        nextCursor = (value as { id: string }).id;
      }
      if (!isPublicRecordRow(value)) {
        partial = true;
        continue;
      }
      if (value.is_published) rowsById.set(value.id, value);
    }

    if (!nextCursor || nextCursor === cursor || seenCursors.has(nextCursor)) {
      partial = true;
      break;
    }
    seenCursors.add(nextCursor);
    cursor = nextCursor;
  }

  if (signal.aborted) return { status: 'error', albums: [] };
  return {
    status: partial ? 'partial' : 'success',
    albums: sortAndMapRecords(rowsById),
  };
}

function sortAndMapRecords(rowsById: Map<string, PublicRecordRow>): Album[] {
  return [...rowsById.values()]
    .sort((left, right) =>
      compareStable(normalizeName(left.artist), normalizeName(right.artist)) ||
      compareStable(normalizeName(left.album), normalizeName(right.album)) ||
      compareStable(left.id, right.id),
    )
    .map(toAlbum);
}

export function usePublishedRecords(): PublishedRecordsState {
  const [state, setState] = useState<Omit<PublishedRecordsState, 'refresh'>>(INITIAL_STATE);
  const [refreshKey, setRefreshKey] = useState(0);
  const refresh = useCallback(() => setRefreshKey((current) => current + 1), []);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    let timedOut = false;
    setState((current) => ({
      status: 'loading',
      albums: current.albums,
    }));
    const timeoutId = window.setTimeout(() => {
      if (!active) return;
      timedOut = true;
      controller.abort();
      setState((current) => ({
        status: current.albums.length > 0 ? 'partial' : 'error',
        albums: current.albums,
      }));
    }, PUBLIC_RECORDS_TIMEOUT_MS);
    void readPublishedRecords(controller.signal)
      .then((result) => {
        if (!active) return;
        if (timedOut) {
          setState((current) => ({
            status: current.albums.length > 0 ? 'partial' : 'error',
            albums: current.albums,
          }));
          return;
        }
        if (!controller.signal.aborted) setState(result);
      })
      .catch(() => {
        if (active && (!controller.signal.aborted || timedOut)) {
          setState((current) => ({
            status: current.albums.length > 0 ? 'partial' : 'error',
            albums: current.albums,
          }));
        }
      })
      .finally(() => window.clearTimeout(timeoutId));
    return () => {
      active = false;
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, [refreshKey]);

  useEffect(() => {
    let lastRefreshAt = Date.now();
    const refreshIfVisible = () => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastRefreshAt < 5_000) return;
      lastRefreshAt = now;
      setRefreshKey((current) => current + 1);
    };
    const intervalId = window.setInterval(refreshIfVisible, 30_000);
    window.addEventListener('focus', refreshIfVisible);
    document.addEventListener('visibilitychange', refreshIfVisible);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', refreshIfVisible);
      document.removeEventListener('visibilitychange', refreshIfVisible);
    };
  }, []);

  return { ...state, refresh };
}
