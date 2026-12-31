import {
  parseMusicServiceLink,
  type MusicServiceLink,
} from './music-service-links';

export type SpotifyCatalogSearchCandidate = Readonly<{
  link: MusicServiceLink;
  title: string;
  album: string;
  artists: string[];
  kind: 'track' | 'album';
}>;

type JsonObject = Record<string, unknown>;

function asObject(value: unknown): JsonObject | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as JsonObject
    : null;
}

function stringValue(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function normalizeForMatch(value: string): string {
  return value
    .normalize('NFKC')
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function readArtists(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((artist) => {
    const name = stringValue(asObject(artist)?.name);
    return name ? [name] : [];
  });
}

function candidateFromItem(
  value: unknown,
  kind: 'track' | 'album',
  targetArtist: string,
  targetAlbum: string,
): SpotifyCatalogSearchCandidate | null {
  const item = asObject(value);
  if (!item) return null;

  const albumObject = kind === 'album' ? item : asObject(item.album);
  if (!albumObject) return null;

  const album = stringValue(albumObject.name);
  const artists = readArtists(albumObject.artists);
  const title = stringValue(item.name);
  const uri = stringValue(item.uri);
  const uriMatch = uri?.match(/^spotify:(track|album):([A-Za-z0-9]{22})$/);
  const itemKind = uriMatch?.[1];
  const id = uriMatch?.[2];
  if (
    !album ||
    !title ||
    !id ||
    itemKind !== kind ||
    normalizeForMatch(album) !== normalizeForMatch(targetAlbum) ||
    !artists.some((artist) => normalizeForMatch(artist) === normalizeForMatch(targetArtist))
  ) return null;

  const parsed = parseMusicServiceLink(
    'spotify',
    `https://open.spotify.com/${kind}/${id}`,
    title,
  );
  if (!parsed.ok || !parsed.link.spotifyUri || !parsed.link.spotifyEntityType) return null;

  const itemArtists = readArtists(item.artists);
  return {
    link: parsed.link,
    title,
    album,
    artists: itemArtists.length > 0 ? itemArtists : artists,
    kind,
  };
}

export function buildSpotifyCatalogQuery(artist: string, album: string): string {
  const quote = (value: string) => `"${value.replace(/["\\]/g, ' ').replace(/\s+/g, ' ').trim()}"`;
  return `artist:${quote(artist)} album:${quote(album)}`;
}

export function parseSpotifyCatalogSearch(
  payload: unknown,
  artist: string,
  album: string,
): SpotifyCatalogSearchCandidate[] {
  const root = asObject(payload);
  const albums = asObject(root?.albums);
  const tracks = asObject(root?.tracks);
  const albumItems = Array.isArray(albums?.items) ? albums.items : [];
  const trackItems = Array.isArray(tracks?.items) ? tracks.items : [];
  const byUri = new Map<string, SpotifyCatalogSearchCandidate>();

  for (const item of albumItems) {
    const candidate = candidateFromItem(item, 'album', artist, album);
    if (candidate?.link.spotifyUri) byUri.set(candidate.link.spotifyUri, candidate);
  }
  for (const item of trackItems) {
    const candidate = candidateFromItem(item, 'track', artist, album);
    if (candidate?.link.spotifyUri) byUri.set(candidate.link.spotifyUri, candidate);
  }

  return [...byUri.values()].slice(0, 8);
}
