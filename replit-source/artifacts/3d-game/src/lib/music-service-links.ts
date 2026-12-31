export type MusicServiceKey = 'spotify' | 'appleMusic';

export type MusicServiceLink = Readonly<{
  shareUrl: string;
  embedUrl: string;
  trackName: string;
  spotifyUri?: string;
  spotifyEntityType?: 'track' | 'album' | 'playlist';
}>;

export type MusicServiceEntries = Record<MusicServiceKey, MusicServiceLink | null>;

const SPOTIFY_ID_PATTERN = /^[A-Za-z0-9]{22}$/;
const APPLE_ID_PATTERN = /^\d{5,}$/;
const MUSIC_LINKS_STORAGE_KEY = 'vinyl-dig.record-room.music-links.v1';

export type MusicLinkParseResult =
  | { ok: true; link: MusicServiceLink }
  | { ok: false; message: string };

function getSpotifyEmbedLink(
  input: string,
): Pick<MusicServiceLink, 'shareUrl' | 'embedUrl' | 'spotifyUri' | 'spotifyEntityType'> | null {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return null;
  }

  if (url.protocol !== 'https:' || url.hostname !== 'open.spotify.com') return null;

  const segments = url.pathname.split('/').filter(Boolean);
  const contentIndex = segments.findIndex(
    (segment) => segment === 'track' || segment === 'album' || segment === 'playlist',
  );
  if (contentIndex < 0) return null;
  const kind = segments[contentIndex];
  const id = segments[contentIndex + 1];
  if (
    (kind !== 'track' && kind !== 'album' && kind !== 'playlist') ||
    !id ||
    !SPOTIFY_ID_PATTERN.test(id)
  ) return null;

  return {
    shareUrl: `https://open.spotify.com/${kind}/${id}`,
    embedUrl: `https://open.spotify.com/embed/${kind}/${id}`,
    spotifyUri: `spotify:${kind}:${id}`,
    spotifyEntityType: kind,
  };
}

function getAppleMusicEmbedLink(input: string): Pick<MusicServiceLink, 'shareUrl' | 'embedUrl'> | null {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return null;
  }

  if (
    url.protocol !== 'https:' ||
    (url.hostname !== 'music.apple.com' && url.hostname !== 'embed.music.apple.com')
  ) {
    return null;
  }

  const segments = url.pathname.split('/').filter(Boolean);
  const contentIndex = segments.findIndex((segment) => segment === 'album' || segment === 'song');
  if (contentIndex <= 0) return null;
  const kind = segments[contentIndex];
  const trailingSegments = segments.slice(contentIndex + 1);
  const catalogId = trailingSegments[trailingSegments.length - 1];
  if (!catalogId || !APPLE_ID_PATTERN.test(catalogId)) return null;
  if (kind === 'album' && trailingSegments.length < 2) return null;

  const trackId = url.searchParams.get('i');
  const safeQuery = trackId && APPLE_ID_PATTERN.test(trackId) ? `?i=${trackId}` : '';
  const path = `/${segments.join('/')}`;
  return {
    shareUrl: `https://music.apple.com${path}${safeQuery}`,
    embedUrl: `https://embed.music.apple.com${path}${safeQuery}`,
  };
}

export function parseMusicServiceLink(
  service: MusicServiceKey,
  shareUrl: string,
  trackName: string,
): MusicLinkParseResult {
  const trimmedUrl = shareUrl.trim();
  const link = service === 'spotify'
    ? getSpotifyEmbedLink(trimmedUrl)
    : getAppleMusicEmbedLink(trimmedUrl);

  if (!link) {
    return {
      ok: false,
      message: service === 'spotify'
        ? 'Spotifyの曲・アルバム・プレイリストの公式共有URLを入力してください。'
        : 'Apple Musicの曲またはアルバムの公式共有URLを入力してください。',
    };
  }

  return {
    ok: true,
    link: {
      ...link,
      trackName: trackName.trim().slice(0, 160),
    },
  };
}

type StoredLinkInput = {
  shareUrl?: unknown;
  trackName?: unknown;
};

type StoredLinks = Record<string, Partial<Record<MusicServiceKey, MusicServiceLink>>>;

function loadStoredLinks(): StoredLinks {
  if (typeof window === 'undefined') return {};

  try {
    const serialized = window.localStorage.getItem(MUSIC_LINKS_STORAGE_KEY);
    if (!serialized) return {};
    const parsed: unknown = JSON.parse(serialized);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};

    const restored: StoredLinks = {};
    for (const [recordId, rawServices] of Object.entries(parsed)) {
      if (!rawServices || typeof rawServices !== 'object' || Array.isArray(rawServices)) continue;
      const services: Partial<Record<MusicServiceKey, MusicServiceLink>> = {};

      for (const service of ['spotify', 'appleMusic'] as const) {
        const rawLink = (rawServices as Record<string, unknown>)[service];
        if (!rawLink || typeof rawLink !== 'object') continue;
        const candidate = rawLink as StoredLinkInput;
        if (typeof candidate.shareUrl !== 'string') continue;

        const parsedLink = parseMusicServiceLink(
          service,
          candidate.shareUrl,
          typeof candidate.trackName === 'string' ? candidate.trackName : '',
        );
        if (parsedLink.ok) services[service] = parsedLink.link;
      }

      if (Object.keys(services).length > 0) restored[recordId] = services;
    }
    return restored;
  } catch {
    return {};
  }
}

export function readMusicLinksForRecord(recordId: string): MusicServiceEntries {
  const services = loadStoredLinks()[recordId];
  return {
    spotify: services?.spotify ?? null,
    appleMusic: services?.appleMusic ?? null,
  };
}

export function readMusicLinksForRecords(
  recordIds: readonly string[],
): Record<string, MusicServiceEntries> {
  const stored = loadStoredLinks();
  const result: Record<string, MusicServiceEntries> = {};
  for (const recordId of new Set(recordIds)) {
    const services = stored[recordId];
    result[recordId] = {
      spotify: services?.spotify ?? null,
      appleMusic: services?.appleMusic ?? null,
    };
  }
  return result;
}

export function saveMusicLinkForRecord(
  recordId: string,
  service: MusicServiceKey,
  shareUrl: string,
  trackName: string,
): string | null {
  const parsed = parseMusicServiceLink(service, shareUrl, trackName);
  if (!parsed.ok) return parsed.message;
  if (typeof window === 'undefined') return 'このブラウザーでは設定を保存できません。';

  try {
    const stored = loadStoredLinks();
    const services = stored[recordId] ?? {};
    const next: StoredLinks = {
      ...stored,
      [recordId]: { ...services, [service]: parsed.link },
    };
    window.localStorage.setItem(MUSIC_LINKS_STORAGE_KEY, JSON.stringify(next));
    return null;
  } catch {
    return 'この端末に設定を保存できませんでした。ブラウザーの保存領域を確認してください。';
  }
}

export function clearMusicLinkForRecord(recordId: string, service: MusicServiceKey): void {
  if (typeof window === 'undefined') return;
  try {
    const stored = loadStoredLinks();
    const services = { ...(stored[recordId] ?? {}) };
    delete services[service];

    const next: StoredLinks = { ...stored };
    if (Object.keys(services).length === 0) {
      delete next[recordId];
    } else {
      next[recordId] = services;
    }
    window.localStorage.setItem(MUSIC_LINKS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Clearing a local preference should not break the room.
  }
}
