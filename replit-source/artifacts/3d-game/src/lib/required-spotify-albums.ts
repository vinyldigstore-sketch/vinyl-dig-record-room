export type SpotifyAlbumRecordIdentity = Readonly<{
  artist?: string | null;
  title?: string | null;
  articleSlug?: string | null;
}>;

export type RequiredSpotifyAlbum = Readonly<{
  spotifyId: string;
  spotifyUri: string;
  shareUrl: string;
  embedUrl: string;
}>;

const REQUIRED_ALBUMS = [
  {
    articleSlug: 'weekly-six-vol06-hikaru-utada-first-love',
    artistNames: ['hikaru utada', 'utada hikaru', '宇多田ヒカル'],
    title: 'first love',
    spotifyId: '29U9LtzSF0ftWiLNNw1CP6',
  },
  {
    articleSlug: 'weekly-six-vol06-bird-bird',
    artistNames: ['bird'],
    title: 'bird',
    spotifyId: '3EOrVV22ME6Otivn1dk2Vh',
  },
] as const;

function normalize(value: string | null | undefined): string {
  return value?.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase() ?? '';
}

export function getRequiredSpotifyAlbum(
  record: SpotifyAlbumRecordIdentity,
): RequiredSpotifyAlbum | null {
  const slug = normalize(record.articleSlug);
  const artist = normalize(record.artist);
  const title = normalize(record.title);
  const required = REQUIRED_ALBUMS.find((item) =>
    slug === item.articleSlug ||
    (title === item.title && item.artistNames.some((name) => artist === normalize(name))),
  );

  if (!required) return null;
  return {
    spotifyId: required.spotifyId,
    spotifyUri: `spotify:album:${required.spotifyId}`,
    shareUrl: `https://open.spotify.com/album/${required.spotifyId}`,
    embedUrl: `https://open.spotify.com/embed/album/${required.spotifyId}`,
  };
}
