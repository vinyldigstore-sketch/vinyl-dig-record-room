import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Album } from '../data/albums';
import type { ArticleSpotifyCandidate } from '../lib/article-spotify';
import { parseMusicServiceLink, type MusicServiceLink } from '../lib/music-service-links';
import { supabaseClient } from '../lib/supabase';

export type SpotifyLinkStatus = 'saving' | 'saved' | 'preserved' | 'error';
type SpotifyLinkStatuses = Readonly<Record<string, SpotifyLinkStatus>>;
type SpotifyLinksByRecord = Readonly<Record<string, MusicServiceLink>>;

type StoredSpotifyLink = {
  user_id: string;
  personal_record_id: string;
  spotify_uri: string;
  spotify_share_url: string;
  spotify_embed_url: string;
  spotify_entity_type: 'track' | 'album' | 'playlist';
  source_article_url: string;
  source_article_slug: string;
};

type SpotifyLinkRow = Record<string, unknown>;

function isValidArticleReference(articleUrl: string | null, articleSlug: string | null): boolean {
  if (!articleUrl || !articleSlug || articleSlug !== articleSlug.trim() || articleSlug.length > 200) {
    return false;
  }
  try {
    const url = new URL(articleUrl);
    const pathSegments = url.pathname.split('/').filter(Boolean);
    return url.protocol === 'https:' &&
      (url.hostname === 'vinyldigstore.com' || url.hostname === 'www.vinyldigstore.com') &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      pathSegments.at(-1) === articleSlug;
  } catch {
    return false;
  }
}

function parseStoredLink(row: SpotifyLinkRow, album: Album, userId: string): MusicServiceLink | null {
  if (
    row.user_id !== userId ||
    row.personal_record_id !== album.id ||
    !isValidArticleReference(
      typeof row.source_article_url === 'string' ? row.source_article_url : null,
      typeof row.source_article_slug === 'string' ? row.source_article_slug : null,
    ) ||
    typeof row.spotify_share_url !== 'string' ||
    typeof row.spotify_uri !== 'string' ||
    typeof row.spotify_embed_url !== 'string' ||
    typeof row.spotify_entity_type !== 'string'
  ) {
    return null;
  }
  const parsed = parseMusicServiceLink('spotify', row.spotify_share_url, album.title);
  if (
    !parsed.ok ||
    parsed.link.spotifyUri !== row.spotify_uri ||
    parsed.link.embedUrl !== row.spotify_embed_url ||
    parsed.link.spotifyEntityType !== row.spotify_entity_type
  ) {
    return null;
  }
  return parsed.link;
}

function isStoredSpotifyLink(row: unknown): row is StoredSpotifyLink {
  if (!row || typeof row !== 'object') return false;
  const value = row as Record<string, unknown>;
  return typeof value.user_id === 'string' &&
    typeof value.personal_record_id === 'string' &&
    typeof value.spotify_uri === 'string' &&
    typeof value.spotify_share_url === 'string' &&
    typeof value.spotify_embed_url === 'string' &&
    (value.spotify_entity_type === 'track' ||
      value.spotify_entity_type === 'album' ||
      value.spotify_entity_type === 'playlist') &&
    typeof value.source_article_url === 'string' &&
    typeof value.source_article_slug === 'string';
}

function toPayload(
  userId: string,
  album: Album,
  candidate: ArticleSpotifyCandidate,
): StoredSpotifyLink | null {
  if (
    album.collectionRecordKind !== 'personal' ||
    !isValidArticleReference(album.articleUrl ?? null, album.articleSlug ?? null)
  ) {
    return null;
  }
  const parsed = parseMusicServiceLink('spotify', candidate.shareUrl, album.title);
  if (
    !parsed.ok ||
    !parsed.link.spotifyUri ||
    !parsed.link.spotifyEntityType ||
    parsed.link.spotifyUri !== candidate.spotifyUri ||
    parsed.link.embedUrl !== candidate.embedUrl ||
    parsed.link.spotifyEntityType !== candidate.spotifyEntityType
  ) {
    return null;
  }
  return {
    user_id: userId,
    personal_record_id: album.id,
    spotify_uri: parsed.link.spotifyUri,
    spotify_share_url: parsed.link.shareUrl,
    spotify_embed_url: parsed.link.embedUrl,
    spotify_entity_type: parsed.link.spotifyEntityType,
    source_article_url: album.articleUrl!,
    source_article_slug: album.articleSlug!,
  };
}

export function usePersonalRecordSpotifyLinks(userId: string | null, albums: Album[]) {
  const [linksByRecord, setLinksByRecord] = useState<SpotifyLinksByRecord>({});
  const [statusByRecord, setStatusByRecord] = useState<SpotifyLinkStatuses>({});
  const [loadStatus, setLoadStatus] = useState<'idle' | 'loading' | 'loaded' | 'error'>('idle');
  const [loadedForUserId, setLoadedForUserId] = useState<string | null>(null);
  const activeUserIdRef = useRef(userId);
  activeUserIdRef.current = userId;
  const inFlightRef = useRef<Set<string>>(new Set());
  const personalAlbums = useMemo(
    () => albums.filter((album) => album.collectionRecordKind === 'personal'),
    [albums],
  );
  const personalIds = useMemo(
    () => personalAlbums.map((album) => album.id).sort(),
    [personalAlbums],
  );
  const personalIdsKey = personalIds.join('|');

  useEffect(() => {
    if (!userId || personalIds.length === 0 || !supabaseClient) {
      setLoadedForUserId(null);
      setLinksByRecord({});
      setStatusByRecord({});
      setLoadStatus('idle');
      return;
    }

    setLoadedForUserId(userId);
    setLinksByRecord({});
    setStatusByRecord({});
    setLoadStatus('loading');
    const client = supabaseClient;
    const albumsById = new Map(personalAlbums.map((album) => [album.id, album]));
    const controller = new AbortController();
    let active = true;

    void (async () => {
      try {
        const { data: sessionResult, error: sessionError } = await client.auth.getSession();
        if (sessionError || sessionResult.session?.user.id !== userId) {
          if (active) {
            setLinksByRecord({});
            setStatusByRecord({});
            setLoadStatus('error');
          }
          return;
        }

        const { data, error } = await client
          .from('personal_record_spotify_links')
          .select('user_id, personal_record_id, spotify_uri, spotify_share_url, spotify_embed_url, spotify_entity_type, source_article_url, source_article_slug')
          .eq('user_id', sessionResult.session.user.id)
          .in('personal_record_id', personalIds)
          .abortSignal(controller.signal);
        if (error) throw error;
        if (!active) return;
        if (!Array.isArray(data)) throw new Error('saved-links-response-invalid');

        const next: Record<string, MusicServiceLink> = {};
        for (const row of data) {
          if (!isStoredSpotifyLink(row)) continue;
          const album = albumsById.get(row.personal_record_id);
          if (!album) continue;
          const link = parseStoredLink(row, album, userId);
          if (link) next[album.id] = link;
        }
        setLinksByRecord(next);
        setStatusByRecord((current) => {
          const updated = { ...current };
          for (const id of personalIds) {
            if (next[id] && updated[id] !== 'saving') updated[id] = 'saved';
          }
          return updated;
        });
        setLoadStatus('loaded');
      } catch {
        if (active && !controller.signal.aborted) {
          setLinksByRecord({});
          setLoadStatus('error');
        }
      }
    })();

    return () => {
      active = false;
      controller.abort();
    };
  }, [personalAlbums, personalIds, personalIdsKey, userId]);

  const saveFromArticle = useCallback(async (album: Album, candidate: ArticleSpotifyCandidate) => {
    if (!userId || activeUserIdRef.current !== userId || album.collectionRecordKind !== 'personal') return;
    const payload = toPayload(userId, album, candidate);
    if (!payload || !supabaseClient) return;

    const operationKey = `${userId}:${album.id}:${payload.spotify_uri}`;
    if (inFlightRef.current.has(operationKey)) return;
    inFlightRef.current.add(operationKey);
    setStatusByRecord((current) => ({ ...current, [album.id]: 'saving' }));

    const client = supabaseClient;
    try {
      const { data: sessionResult, error: sessionError } = await client.auth.getSession();
      if (activeUserIdRef.current !== userId) return;
      if (sessionError || sessionResult.session?.user.id !== userId) {
        setStatusByRecord((current) => ({ ...current, [album.id]: 'error' }));
        return;
      }

      const { data: existing, error: readError } = await client
        .from('personal_record_spotify_links')
        .select('user_id, personal_record_id, spotify_uri, spotify_share_url, spotify_embed_url, spotify_entity_type, source_article_url, source_article_slug')
        .eq('user_id', sessionResult.session.user.id)
        .eq('personal_record_id', album.id)
        .maybeSingle();
      if (activeUserIdRef.current !== userId) return;
      if (readError) throw readError;

      if (existing) {
        const savedLink = isStoredSpotifyLink(existing)
          ? parseStoredLink(existing, album, userId)
          : null;
        if (savedLink) {
          setLinksByRecord((current) => ({ ...current, [album.id]: savedLink }));
        }
        setStatusByRecord((current) => ({
          ...current,
          [album.id]: existing.spotify_uri === payload.spotify_uri ? 'saved' : 'preserved',
        }));
        return;
      }

      const { error: insertError } = await client
        .from('personal_record_spotify_links')
        .insert(payload);
      if (activeUserIdRef.current !== userId) return;
      if (insertError) {
        if (insertError.code === '23505') {
          setStatusByRecord((current) => ({ ...current, [album.id]: 'preserved' }));
          return;
        }
        throw insertError;
      }

      const link = parseStoredLink(payload, album, userId);
      if (link) setLinksByRecord((current) => ({ ...current, [album.id]: link }));
      setStatusByRecord((current) => ({ ...current, [album.id]: 'saved' }));
    } catch {
      setStatusByRecord((current) => ({ ...current, [album.id]: 'error' }));
    } finally {
      inFlightRef.current.delete(operationKey);
    }
  }, [userId]);

  const isCurrentUser = !!userId && loadedForUserId === userId;
  return {
    linksByRecord: isCurrentUser ? linksByRecord : {},
    statusByRecord: isCurrentUser ? statusByRecord : {},
    loadStatus: isCurrentUser ? loadStatus : 'idle',
    saveFromArticle,
  };
}
