import type { Album } from '../data/albums';
import { knownArticleReferences } from '../data/known-article-references';
import { supabaseClient } from './supabase';

export type UserRecordReadFailureCode =
  | 'session_expired'
  | 'access_denied'
  | 'schema_error'
  | 'network_error'
  | 'read_error';

export type UserRecordReadResult =
  | { status: 'success'; albums: Album[]; warning?: string }
  | { status: UserRecordReadFailureCode; albums: []; message: string };

type UserRecordLink = {
  record_id: string;
  added_at: string | null;
};

type PublishedRecord = {
  id: string;
  artist: string;
  album: string;
  genre: string | null;
  article_slug: string | null;
  article_url: string | null;
  cover_image_url: string | null;
  is_published: boolean;
};

type PersonalRecord = {
  id: string;
  user_id: string;
  artist: string;
  album: string;
  genre: string | null;
  release_year: number | string | null;
  cover_image_url: string | null;
  created_at: string | null;
};

const UUID_PATTERN = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const PERSONAL_RECORDS_WARNING =
  '個人レコードを読み込めませんでした。既存レコードの表示は維持しています。';
const JACKET_PALETTE = [
  { color: '#b6945d', accent: '#45584d' },
  { color: '#bd5f48', accent: '#e4b66c' },
  { color: '#44636b', accent: '#c2a373' },
  { color: '#966b83', accent: '#d4a68b' },
  { color: '#857455', accent: '#48545b' },
  { color: '#a65f45', accent: '#52604b' },
] as const;

function normalizeRecordName(value: string): string {
  return value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}

function safeWordPressArticleUrl(value: string | null): string | null {
  const safeUrl = safeHttpsUrl(value);
  if (!safeUrl) return null;
  try {
    const parsed = new URL(safeUrl);
    return parsed.hostname === 'vinyldigstore.com' || parsed.hostname === 'www.vinyldigstore.com'
      ? parsed.toString()
      : null;
  } catch {
    return null;
  }
}

function findKnownArticleReference(artist: string, album: string): {
  articleUrl: string;
  articleSlug: string;
} | null {
  const matches = knownArticleReferences.filter((mapping) =>
    normalizeRecordName(mapping.artist) === normalizeRecordName(artist) &&
    normalizeRecordName(mapping.album) === normalizeRecordName(album),
  );
  if (matches.length !== 1) return null;
  const mapping = matches[0];
  const articleUrl = safeWordPressArticleUrl(mapping.articleUrl);
  const articleSlug = mapping.articleSlug.trim();
  return articleUrl && articleSlug ? { articleUrl, articleSlug } : null;
}

const SAFE_MESSAGES: Record<UserRecordReadFailureCode, string> = {
  session_expired: 'ログイン状態を確認できません。再ログインしてください。',
  access_denied: 'コレクションを読み込めませんでした。アカウントの利用権限を確認してください。',
  schema_error: 'コレクションの情報を読み取れませんでした。',
  network_error: 'Supabaseに接続できませんでした。接続状態を確認してください。',
  read_error: 'コレクションを読み込めませんでした。',
};

function isUserRecordLink(value: unknown): value is UserRecordLink {
  if (!value || typeof value !== 'object') return false;
  const row = value as Record<string, unknown>;
  return typeof row.record_id === 'string' &&
    (typeof row.added_at === 'string' || row.added_at === null);
}

function isPublishedRecord(value: unknown): value is PublishedRecord {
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

function isPersonalRecord(value: unknown): value is PersonalRecord {
  if (!value || typeof value !== 'object') return false;
  const row = value as Record<string, unknown>;
  return typeof row.id === 'string' &&
    row.id.length > 0 &&
    typeof row.user_id === 'string' &&
    typeof row.artist === 'string' &&
    typeof row.album === 'string' &&
    (typeof row.genre === 'string' || row.genre === null) &&
    (
      typeof row.release_year === 'string' ||
      (typeof row.release_year === 'number' && Number.isFinite(row.release_year)) ||
      row.release_year === null
    ) &&
    (typeof row.cover_image_url === 'string' || row.cover_image_url === null) &&
    (typeof row.created_at === 'string' || row.created_at === null);
}

function safeHttpUrl(value: string | null): string | null {
  if (!value) return null;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
      ? parsed.toString()
      : null;
  } catch {
    return null;
  }
}

function safeHttpsUrl(value: string | null): string | null {
  if (!value) return null;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password
      ? parsed.toString()
      : null;
  } catch {
    return null;
  }
}

function toPersonalAlbum(
  record: PersonalRecord,
  index: number,
  paletteOffset: number,
  articleReference?: {
    articleUrl?: string | null;
    articleSlug?: string | null;
  },
): Album {
  const palette = JACKET_PALETTE[(paletteOffset + index) % JACKET_PALETTE.length];
  const knownArticle = findKnownArticleReference(record.artist, record.album);
  const releaseYear = typeof record.release_year === 'number'
    ? String(record.release_year)
    : record.release_year?.trim();
  const createdDate = record.created_at ? new Date(record.created_at) : null;
  const createdYear = createdDate && Number.isFinite(createdDate.getTime())
    ? String(createdDate.getUTCFullYear())
    : '—';

  return {
    id: record.id,
    title: record.album,
    artist: record.artist,
    year: releaseYear || createdYear,
    side: 'MY RECORD COLLECTION',
    color: palette.color,
    accent: palette.accent,
    note: record.genre ?? '',
    source: 'collection',
    genre: record.genre,
    coverImageUrl: safeHttpsUrl(record.cover_image_url),
    articleUrl: knownArticle?.articleUrl ?? articleReference?.articleUrl ?? null,
    articleSlug: knownArticle?.articleSlug ?? articleReference?.articleSlug ?? null,
    collectionRecordKind: 'personal',
  };
}

function classifyReadFailure(error: unknown, httpStatus?: number): UserRecordReadResult {
  const candidate = error && typeof error === 'object'
    ? error as { code?: unknown; status?: unknown }
    : {};
  const code = typeof candidate.code === 'string' ? candidate.code : '';
  const status = httpStatus ?? (typeof candidate.status === 'number' ? candidate.status : null);

  if (status === 401 || code === 'PGRST301' || code === 'invalid_jwt') {
    return { status: 'session_expired', albums: [], message: SAFE_MESSAGES.session_expired };
  }
  if (status === 403 || code === '42501') {
    return { status: 'access_denied', albums: [], message: SAFE_MESSAGES.access_denied };
  }
  if (
    code === 'PGRST200' ||
    code === 'PGRST204' ||
    code === 'PGRST205' ||
    code === '42P01' ||
    code === '42703'
  ) {
    return { status: 'schema_error', albums: [], message: SAFE_MESSAGES.schema_error };
  }
  if (status === null || error instanceof TypeError) {
    return { status: 'network_error', albums: [], message: SAFE_MESSAGES.network_error };
  }
  return { status: 'read_error', albums: [], message: SAFE_MESSAGES.read_error };
}

function toAlbum(record: PublishedRecord, addedAt: string | null, index: number): Album {
  const palette = JACKET_PALETTE[index % JACKET_PALETTE.length];
  const knownArticle = findKnownArticleReference(record.artist, record.album);
  const addedDate = addedAt ? new Date(addedAt) : null;
  const year = addedDate && Number.isFinite(addedDate.getTime())
    ? String(addedDate.getUTCFullYear())
    : '—';

  return {
    id: record.id,
    title: record.album || 'Untitled record',
    artist: record.artist || 'Unknown artist',
    year,
    side: 'MY RECORD COLLECTION',
    color: palette.color,
    accent: palette.accent,
    note: record.genre ?? '',
    source: 'collection',
    genre: record.genre,
    coverImageUrl: safeHttpUrl(record.cover_image_url),
    articleUrl: knownArticle?.articleUrl ?? safeWordPressArticleUrl(record.article_url),
    articleSlug: (knownArticle?.articleSlug ?? record.article_slug?.trim()) || null,
    collectionRecordKind: 'shared',
  };
}

/**
 * Reads only the signed-in user's links, then only their matching published
 * records. Supabase RLS remains the authority for both read operations.
 */
export async function readUserRecordsForSession(
  expectedUserId: string,
  signal?: AbortSignal,
): Promise<UserRecordReadResult> {
  const client = supabaseClient;
  if (!client) {
    return { status: 'read_error', albums: [], message: SAFE_MESSAGES.read_error };
  }

  try {
    const { data: sessionData, error: sessionError } = await client.auth.getSession();
    if (sessionError) return classifyReadFailure(sessionError);

    const session = sessionData.session;
    if (!session || session.user.id !== expectedUserId) {
      return {
        status: 'session_expired',
        albums: [],
        message: SAFE_MESSAGES.session_expired,
      };
    }

    const { data: linkData, error: linkError, status: linkStatus } = await client
      .from('user_records')
      .select('record_id, added_at')
      .eq('user_id', session.user.id)
      .order('added_at', { ascending: false })
      .abortSignal(signal ?? new AbortController().signal);

    if (linkError) return classifyReadFailure(linkError, linkStatus);
    if (!Array.isArray(linkData) || !linkData.every(isUserRecordLink)) {
      return { status: 'schema_error', albums: [], message: SAFE_MESSAGES.schema_error };
    }

    const orderedLinks = linkData as UserRecordLink[];
    const recordIds = [...new Set(orderedLinks.map((link) => link.record_id))];
    if (recordIds.some((id) => !UUID_PATTERN.test(id))) {
      return { status: 'schema_error', albums: [], message: SAFE_MESSAGES.schema_error };
    }
    let sharedAlbums: Album[] = [];
    if (recordIds.length > 0) {
      const { data: recordData, error: recordError, status: recordStatus } = await client
        .from('records')
        .select('id, artist, album, genre, article_slug, article_url, cover_image_url, is_published')
        .in('id', recordIds)
        .eq('is_published', true)
        .abortSignal(signal ?? new AbortController().signal);

      if (recordError) return classifyReadFailure(recordError, recordStatus);
      if (!Array.isArray(recordData) || !recordData.every(isPublishedRecord)) {
        return { status: 'schema_error', albums: [], message: SAFE_MESSAGES.schema_error };
      }

      const publishedById = new Map(
        (recordData as PublishedRecord[])
          .filter((record) => record.is_published)
          .map((record) => [record.id, record]),
      );
      sharedAlbums = orderedLinks.flatMap((link, index) => {
        const record = publishedById.get(link.record_id);
        return record ? [toAlbum(record, link.added_at, index)] : [];
      });
    }

    let personalAlbums: Album[] = [];
    let warning: string | undefined;
    let catalogLookupFailed = false;
    try {
      const { data: personalData, error: personalError } = await client
        .from('personal_records')
        .select('id, user_id, artist, album, genre, release_year, cover_image_url, created_at')
        .eq('user_id', session.user.id)
        .order('created_at', { ascending: false })
        .abortSignal(signal ?? new AbortController().signal);

      if (personalError || !Array.isArray(personalData)) {
        warning = PERSONAL_RECORDS_WARNING;
      } else {
        const sessionRows = personalData.filter((row) =>
          !!row && typeof row === 'object' &&
          (row as Record<string, unknown>).user_id === session.user.id,
        );
        const validRows = sessionRows.filter(isPersonalRecord);
        const ownRows = validRows.filter((record) => record.user_id === session.user.id);
        const unexpectedOwnerRows = personalData.some((row) =>
          !!row && typeof row === 'object' &&
          (row as Record<string, unknown>).user_id !== session.user.id,
        );
        if (sessionRows.length !== validRows.length || unexpectedOwnerRows) {
          warning = '一部のレコードを表示できませんでした。';
        }

        let catalogRows: PublishedRecord[] = [];
        const artists = [...new Set(ownRows.map((record) => record.artist.trim()).filter(Boolean))];
        if (artists.length > 0) {
          const { data: catalogData, error: catalogError } = await client
            .from('records')
            .select('id, artist, album, genre, article_slug, article_url, cover_image_url, is_published')
            .in('artist', artists)
            .eq('is_published', true)
            .abortSignal(signal ?? new AbortController().signal);
          if (catalogError || !Array.isArray(catalogData)) {
            catalogLookupFailed = true;
          } else {
            catalogRows = catalogData.filter(isPublishedRecord);
          }
        }

        if (catalogLookupFailed) warning = '一部のレコードを表示できませんでした。';

        personalAlbums = ownRows.map((record, index) => {
          const normalizedArtist = normalizeRecordName(record.artist);
          const normalizedAlbum = normalizeRecordName(record.album);
          const matches = catalogRows.filter((catalogRecord) =>
            normalizeRecordName(catalogRecord.artist) === normalizedArtist &&
            normalizeRecordName(catalogRecord.album) === normalizedAlbum,
          );
          if (matches.length > 1) {
            return toPersonalAlbum(record, index, sharedAlbums.length);
          }
          const match = matches[0];
          if (!match || catalogLookupFailed) {
            return toPersonalAlbum(record, index, sharedAlbums.length);
          }
          const articleUrl = safeWordPressArticleUrl(match.article_url);
          const articleSlug = match.article_slug?.trim() || null;
          if (!articleUrl || !articleSlug) {
            return toPersonalAlbum(record, index, sharedAlbums.length);
          }
          return toPersonalAlbum(record, index, sharedAlbums.length, {
            articleUrl,
            articleSlug,
          });
        });
      }
    } catch {
      warning = PERSONAL_RECORDS_WARNING;
    }

    const albumsById = new Map(sharedAlbums.map((album) => [album.id, album]));
    for (const album of personalAlbums) albumsById.set(album.id, album);
    return {
      status: 'success',
      albums: [...albumsById.values()],
      ...(warning ? { warning } : {}),
    };
  } catch (error) {
    return classifyReadFailure(error);
  }
}
