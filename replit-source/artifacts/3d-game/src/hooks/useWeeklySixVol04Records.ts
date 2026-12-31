import { useEffect, useState } from 'react';
import type { Album } from '../data/albums';
import { weeklySixVol04Records } from '../data/weekly-six-vol04';
import { supabaseClient } from '../lib/supabase';

type PublicRecordRow = {
  id: string;
  artist: string;
  album: string;
  genre: string | null;
  article_slug: string | null;
  article_url: string | null;
  cover_image_url: string | null;
  is_published: boolean;
};

type State = Readonly<{
  status: 'loading' | 'success' | 'partial' | 'error' | 'unavailable';
  albums: Album[];
}>;

type TargetRecord = (typeof weeklySixVol04Records)[number];
type PublicRecordQueryResult = Readonly<{
  target: TargetRecord;
  data: unknown;
  error: { code?: string } | null;
}>;

const INITIAL_STATE: State = { status: 'loading', albums: [] };
const PUBLIC_RECORD_COLUMNS =
  'id, artist, album, genre, article_slug, article_url, cover_image_url, is_published';

function normalizeRecordName(value: string): string {
  return value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}

function safePublicArticleUrl(value: string | null): string | null {
  if (!value) return null;
  try {
    const parsed = new URL(value);
    if (
      parsed.protocol !== 'https:' ||
      parsed.username ||
      parsed.password ||
      !['vinyldigstore.com', 'www.vinyldigstore.com'].includes(parsed.hostname)
    ) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function slugFromArticleUrl(articleUrl: string | null): string | null {
  if (!articleUrl) return null;
  try {
    const pathSegments = new URL(articleUrl).pathname.split('/').filter(Boolean);
    return pathSegments.at(-1) ?? null;
  } catch {
    return null;
  }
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
    typeof row.is_published === 'boolean';
}

function toAlbum(row: PublicRecordRow, index: number): Album {
  const target = weeklySixVol04Records[index];
  const articleUrl = safePublicArticleUrl(row.article_url);
  const articleSlug = row.article_slug?.trim() || slugFromArticleUrl(articleUrl);
  const imageUrl = row.cover_image_url?.trim() || null;
  let coverImageUrl: string | null = null;
  if (imageUrl) {
    try {
      const parsed = new URL(imageUrl);
      if (
        (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
        !parsed.username &&
        !parsed.password
      ) coverImageUrl = parsed.toString();
    } catch {
      coverImageUrl = null;
    }
  }

  return {
    id: row.id,
    title: row.album,
    artist: row.artist,
    year: target.releaseYear,
    side: 'WEEKLY SIX VOL.04',
    color: target.color,
    accent: target.accent,
    note: row.genre ?? target.genre,
    source: 'collection',
    genre: row.genre ?? target.genre,
    coverImageUrl,
    articleUrl,
    articleSlug: articleSlug || null,
    collectionRecordKind: 'shared',
  };
}

async function readVol04Records(signal: AbortSignal): Promise<State> {
  const client = supabaseClient;
  if (!client) return { status: 'unavailable', albums: [] };

  const readRows = async (): Promise<PublicRecordQueryResult[]> => Promise.all(
    weeklySixVol04Records.map(async (target) => {
      const { data, error } = await client
        .from('records')
        .select(PUBLIC_RECORD_COLUMNS)
        .ilike('artist', target.artist)
        .ilike('album', target.album)
        .eq('is_published', true)
        .abortSignal(signal);
      return {
        target,
        data: data as unknown,
        error: error ? { code: error.code } : null,
      };
    }),
  );

  const results = await readRows();
  if (signal.aborted) return { status: 'loading', albums: [] };

  const albums: Album[] = [];
  let unresolvedCount = 0;
  let queryFailed = false;

  for (const [index, result] of results.entries()) {
    if (result.error || !Array.isArray(result.data)) {
      queryFailed = true;
      unresolvedCount += 1;
      continue;
    }
    const exactRows = result.data.filter(isPublicRecordRow).filter((row) =>
      row.is_published &&
      normalizeRecordName(row.artist) === normalizeRecordName(result.target.artist) &&
      normalizeRecordName(row.album) === normalizeRecordName(result.target.album),
    );
    if (exactRows.length !== 1) {
      unresolvedCount += 1;
      continue;
    }
    albums.push(toAlbum(exactRows[0], index));
  }

  if (unresolvedCount === 0) return { status: 'success', albums };
  return {
    status: queryFailed || albums.length > 0 ? 'partial' : 'error',
    albums,
  };
}

export function useWeeklySixVol04Records(): State {
  const [state, setState] = useState<State>(INITIAL_STATE);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setState(INITIAL_STATE);
    void readVol04Records(controller.signal)
      .then((result) => {
        if (active && !controller.signal.aborted) setState(result);
      })
      .catch(() => {
        if (active && !controller.signal.aborted) setState({ status: 'error', albums: [] });
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  return state;
}
