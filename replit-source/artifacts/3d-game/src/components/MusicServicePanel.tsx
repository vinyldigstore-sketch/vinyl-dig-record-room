import type { Album } from '../data/albums';
import type { ArticleSpotifyState } from '../hooks/useArticleSpotifyLinks';
import type { SpotifyLinkStatus } from '../hooks/usePersonalRecordSpotifyLinks';
import type { SpotifyPlaybackController } from '../hooks/useSpotifyPlayback';
import type { SpotifyPlaybackUpdate } from './SpotifyIframeApiEnhancement';
import type {
  MusicServiceEntries,
} from '../lib/music-service-links';
import SpotifyStreamingPanel from './SpotifyStreamingPanel';
import SpotifyEmbedPlayer from './SpotifyEmbedPlayer';
import { getRequiredSpotifyAlbum } from '../lib/required-spotify-albums';
import './MusicServicePanel.css';

export type MusicServicePanelProps = {
  album: Album;
  entries: MusicServiceEntries;
  spotifyEntrySource: 'article' | 'supabase' | 'catalog' | 'saved' | null;
  spotifyPersistenceStatus: SpotifyLinkStatus | 'idle';
  spotifyPersistenceLoadStatus: 'idle' | 'loading' | 'loaded' | 'error';
  articleSpotify: ArticleSpotifyState & {
    selectCandidate: (shareUrl: string) => void;
    refresh: () => void;
  };
  playerActive: boolean;
  onOpenPlayer: () => void;
  onClosePlayer: () => void;
  spotifyPlayback: SpotifyPlaybackController;
  onSpotifyLogout: () => void;
  selectedSpotifyTrackUri: string | null;
  onSpotifyTrackSelectionChange: (uri: string | null) => void;
  onPlaySpotifyTrack: (uri: string) => void;
  onStopPlayback: () => void;
  stopFeedback: string | null;
  onSpotifyEmbedPlaybackUpdate: (update: SpotifyPlaybackUpdate | null) => void;
  disabled?: boolean;
};

function MusicServicePanel({
  album,
  entries,
  spotifyEntrySource,
  spotifyPersistenceStatus,
  spotifyPersistenceLoadStatus,
  articleSpotify,
  playerActive,
  onOpenPlayer,
  onClosePlayer,
  spotifyPlayback,
  onSpotifyLogout,
  selectedSpotifyTrackUri,
  onSpotifyTrackSelectionChange,
  onPlaySpotifyTrack,
  onStopPlayback,
  stopFeedback,
  onSpotifyEmbedPlaybackUpdate,
  disabled = false,
}: MusicServicePanelProps) {
  const service = 'spotify';
  const savedEntry = entries[service];
  const articleEntry = service === 'spotify' ? articleSpotify.selectedCandidate : null;
  const entry = articleEntry ?? savedEntry;
  const requiredSpotifyAlbum = getRequiredSpotifyAlbum(album);

  const serviceName = 'Spotify';
  const musicLinkMessage = (() => {
    if (requiredSpotifyAlbum) {
      if (articleSpotify.status === 'loading') {
        return articleSpotify.message ?? '記事の最新Spotifyアルバムリンクを確認しています。';
      }
      if (articleSpotify.status === 'error') {
        return articleSpotify.message ?? '記事のアルバムリンクを取得できません。古い単曲リンクは表示していません。';
      }
      if (articleEntry?.spotifyUri === requiredSpotifyAlbum.spotifyUri) {
        return '記事のSpotifyアルバムリンクを使用中です。';
      }
      return '記事のSpotifyアルバムリンクを確認できません。';
    }
    if (spotifyEntrySource === 'supabase') return '保存済みSpotifyリンクを使用中です。';
    if (spotifyEntrySource === 'catalog') return '公開カタログに登録されたSpotifyリンクを使用中です。';
    if (spotifyPersistenceStatus === 'saved' && spotifyEntrySource === 'article') {
      return '記事から取得したSpotifyリンクを保存しました。';
    }
    if (spotifyPersistenceStatus === 'saving') return '記事から取得したSpotifyリンクを保存中です。';
    if (spotifyPersistenceStatus === 'error') {
      return '記事から取得したSpotifyリンクを使用中ですが、保存できませんでした。';
    }
    if (spotifyPersistenceStatus === 'preserved') {
      return '記事から取得したSpotifyリンクを使用中です。保存済みリンクは変更していません。';
    }
    if (entry) {
      return articleEntry || spotifyEntrySource === 'article'
        ? '記事から取得したSpotifyリンクを使用中です。'
        : 'このレコードの保存済みリンクを使用中です。';
    }
    if (articleSpotify.status === 'error') return '記事情報を取得できませんでした。';
    if (spotifyPersistenceLoadStatus === 'loading') return '保存済みSpotifyリンクを確認中です。';
    if (spotifyPersistenceLoadStatus === 'error') return '保存済みSpotifyリンクを読み込めませんでした。';
    if (articleSpotify.status === 'loading') return '記事からSpotify情報を取得しています。';
    if (articleSpotify.status === 'unavailable') return '記事リンクが未登録です。';
    if (articleSpotify.status === 'unparsed') return '記事のSpotify情報を読み取れませんでした。';
    if (articleSpotify.status === 'empty') return 'この記事にSpotifyリンクはありません。';
    if (articleSpotify.status === 'success' && articleSpotify.candidates.length > 1) {
      return '記事のSpotifyリンクを選択してください。';
    }
    return 'このレコードのSpotify音源は未登録です。';
  })();
  const embedHeight = entry?.embedUrl
    ? entry.spotifyEntityType === 'track' ? 152 : 352
    : 152;

  return (
    <section className="music-service-panel" aria-labelledby="music-panel-title">
      <header className="music-panel-heading">
        <div>
          <p className="music-panel-overline">THE RECORD ROOM / MUSIC SERVICE</p>
          <h2 id="music-panel-title">このレコードを聴く</h2>
        </div>
        <span className="music-panel-index">公式プレーヤー</span>
      </header>

      <div className="music-album-identity">
        <div className="music-cover" aria-hidden={!album.coverImageUrl}>
          {album.coverImageUrl ? (
            <img src={album.coverImageUrl} alt={`${album.title} cover`} loading="lazy" />
          ) : (
            <span className="music-cover-mark" aria-hidden="true" />
          )}
        </div>
        <div className="music-album-copy">
          <span className="music-identity-label">選択中のレコード</span>
          <p className="music-artist">{album.artist}</p>
          <p className="music-album-title">{album.title}</p>
          <p className="music-track-current" aria-live="polite">
            Spotifyの再生曲名はプレーヤーから取得します
          </p>
        </div>
      </div>

      <p className={`music-link-state${entry ? ' is-saved' : ''}`} role="status" data-testid={`status-music-link-${service}`}>
        {musicLinkMessage}
      </p>
      {album.articleUrl && album.articleSlug && (
        <button
          className="music-refresh-link"
          type="button"
          onClick={articleSpotify.refresh}
          disabled={articleSpotify.status === 'loading'}
          data-testid="button-refresh-article-spotify"
        >
          {articleSpotify.status === 'loading' ? '記事リンクを確認中…' : '記事のSpotifyリンクを更新'}
        </button>
      )}

      {service === 'spotify' && articleSpotify.status === 'success' && articleSpotify.candidates.length > 1 && (
        <div className="article-spotify-candidates" role="group" aria-label="Spotifyリンクを選択">
          {articleSpotify.candidates.map((candidate, index) => {
            const selected = candidate.shareUrl === articleSpotify.selectedCandidate?.shareUrl;
            const kindLabel = candidate.spotifyEntityType === 'track'
              ? '曲'
              : candidate.spotifyEntityType === 'album' ? 'アルバム' : 'プレイリスト';
            return (
              <button
                key={candidate.shareUrl}
                className={`article-spotify-candidate${selected ? ' is-selected' : ''}`}
                type="button"
                onClick={() => articleSpotify.selectCandidate(candidate.shareUrl)}
                disabled={disabled}
                aria-pressed={selected}
                data-testid={`button-article-spotify-candidate-${index + 1}`}
              >
                <span>Spotifyリンク {String.fromCharCode(65 + index)}</span>
                <small>{kindLabel}{selected ? ' · 使用中' : ' · 選択'}</small>
              </button>
            );
          })}
        </div>
      )}

      {service === 'spotify' && (
        <SpotifyStreamingPanel
          album={album}
          link={entry}
          playback={spotifyPlayback}
          onLogout={onSpotifyLogout}
          selectedTrackUri={selectedSpotifyTrackUri}
          onSelectedTrackUriChange={onSpotifyTrackSelectionChange}
          onPlayTrack={onPlaySpotifyTrack}
          onStopAllPlayback={onStopPlayback}
        />
      )}

      <div className="music-embed-wrap">
        <div className="music-embed-heading">
          <span>{serviceName.toUpperCase()} 公式プレーヤー</span>
          <span>このレコードのリンク</span>
        </div>
        {playerActive && entry?.embedUrl ? (
            <>
              <button
                className="music-close-player"
                type="button"
                onClick={onClosePlayer}
                disabled={disabled}
                data-testid="button-close-music-player"
              >
                プレーヤーを閉じる
              </button>
              <button
                className="music-close-player music-stop-player"
                type="button"
                onClick={onStopPlayback}
                disabled={disabled}
                data-testid="button-stop-all-music"
              >
                音楽を停止
              </button>
              {service === 'spotify' && entry.spotifyUri && entry.spotifyEntityType ? (
                <SpotifyEmbedPlayer
                  embedUrl={entry.embedUrl}
                  spotifyUri={entry.spotifyUri}
                  entityType={entry.spotifyEntityType}
                  shareUrl={entry.shareUrl}
                  title={`${album.title} by ${album.artist}`}
                  onPlaybackUpdate={onSpotifyEmbedPlaybackUpdate}
                />
              ) : (
                <iframe
                  className="music-service-embed"
                  src={entry.embedUrl}
                  title={`${serviceName} player for ${album.title} by ${album.artist}`}
                  loading="lazy"
                  height={embedHeight}
                  style={{ height: `${embedHeight}px` }}
                  allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
                  referrerPolicy="strict-origin-when-cross-origin"
                  data-testid="frame-music-service-embed"
                />
              )}
            </>
        ) : (
            <div className="music-embed-closed">
              <p>
                {entry?.embedUrl
                  ? '公式プレーヤーはまだ開いていません。'
                  : `${serviceName}の音源は未登録です。`}
              </p>
              <button
                className="music-save-button"
                type="button"
                onClick={onOpenPlayer}
                disabled={disabled || !entry?.embedUrl}
                data-testid="button-open-music-player"
              >
                {serviceName}公式プレーヤーを開く
              </button>
            </div>
        )}
      </div>
      {stopFeedback && (
        <p className="music-stop-feedback" role="status" aria-live="polite" data-testid="status-stop-all-music">
          {stopFeedback}
        </p>
      )}
    </section>
  );
}

export default MusicServicePanel;
