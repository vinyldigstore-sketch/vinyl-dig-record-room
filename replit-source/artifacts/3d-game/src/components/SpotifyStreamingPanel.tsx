import { Component, useEffect, type ErrorInfo, type ReactNode } from 'react';
import type { Album } from '../data/albums';
import type { MusicServiceLink } from '../lib/music-service-links';
import type {
  SpotifyPlaybackController,
  SpotifySdkStatus,
} from '../hooks/useSpotifyPlayback';
import './MusicServicePanel.css';

type SpotifyStreamingPanelProps = {
  album: Album;
  link: MusicServiceLink | null;
  playback: SpotifyPlaybackController;
  onLogout: () => void;
  selectedTrackUri: string | null;
  onSelectedTrackUriChange: (uri: string | null) => void;
  onPlayTrack: (uri: string) => void;
  onStopAllPlayback: () => void;
};

type BoundaryState = { failed: boolean };

class SpotifyStreamingBoundary extends Component<
  { children: ReactNode },
  BoundaryState
> {
  state: BoundaryState = { failed: false };

  static getDerivedStateFromError(): BoundaryState {
    return { failed: true };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Do not log provider errors or any auth-related state.
  }

  render(): ReactNode {
    if (this.state.failed) {
      return (
        <div className="spotify-stream-message is-error" role="alert">
          Spotify再生に問題があります。公式プレーヤーをお試しください。
          <button type="button" onClick={() => this.setState({ failed: false })}>再試行</button>
        </div>
      );
    }
    return this.props.children;
  }
}

function formatDuration(milliseconds: number): string {
  const totalSeconds = Math.floor(milliseconds / 1000);
  return `${Math.floor(totalSeconds / 60)}:${String(totalSeconds % 60).padStart(2, '0')}`;
}

function sdkLabel(status: SpotifySdkStatus): string {
  switch (status) {
    case 'loading': return '再生機器を準備中';
    case 'ready': return '再生機器の準備完了';
    case 'not_ready': return '再生機器に未接続';
    case 'error': return '再生機器を利用できません';
    default: return '接続後に再生機器を準備します';
  }
}

function SpotifyStreamingPanelContent({
  album,
  link,
  playback,
  onLogout,
  selectedTrackUri,
  onSelectedTrackUriChange,
  onPlayTrack,
  onStopAllPlayback,
}: SpotifyStreamingPanelProps) {
  const albumUri = link?.spotifyEntityType === 'album' ? link.spotifyUri ?? null : null;
  const directTrackUri = link?.spotifyEntityType === 'track' ? link.spotifyUri ?? null : null;
  const selectedTrack = playback.albumTracks.find((track) => track.uri === selectedTrackUri) ?? null;
  const isAuthenticated = playback.authStatus === 'authenticated';
  const sdkReady = playback.sdkStatus === 'ready';
  const nowPlaying = playback.playback;

  useEffect(() => {
    if (albumUri && isAuthenticated) {
      void playback.loadAlbumTracks(albumUri);
    } else {
      playback.clearAlbumTracks();
    }
    return () => playback.clearAlbumTracks();
  }, [
    albumUri,
    isAuthenticated,
    playback.clearAlbumTracks,
    playback.loadAlbumTracks,
  ]);

  const connectLabel = playback.authStatus === 'authorizing'
    ? '接続中…'
    : playback.authStatus === 'checking'
      ? '接続を確認中…'
      : 'Spotifyに接続';

  const handlePlay = (uri: string) => onPlayTrack(uri);

  return (
    <section className="spotify-streaming-panel" aria-labelledby="spotify-streaming-title" data-testid="panel-spotify-streaming">
      <div className="spotify-stream-heading">
        <div>
          <h3 id="spotify-streaming-title">Spotifyでルーム内再生</h3>
        </div>
        <span className={`spotify-connect-status is-${playback.authStatus}`} data-testid="status-spotify-auth">
          {playback.authStatus === 'authenticated'
            ? 'SPOTIFY接続済み'
            : playback.authStatus === 'unconfigured'
              ? '未設定'
              : playback.authStatus === 'authorizing'
                ? '接続中'
                : playback.authStatus === 'checking'
                  ? '確認中'
                  : playback.authStatus === 'error'
                    ? '接続エラー'
                    : '未接続'}
        </span>
      </div>

      {!playback.clientIdConfigured && (
        <div className="spotify-stream-message" role="status" data-testid="status-spotify-client-id">
          <strong>Spotify接続の設定が必要です。</strong>
        </div>
      )}

      {playback.clientIdConfigured && playback.authStatus !== 'authenticated' && (
        <button
          className="spotify-connect-button"
          type="button"
          onClick={() => void playback.connect()}
          disabled={playback.authStatus === 'checking' || playback.authStatus === 'authorizing'}
          data-testid="button-spotify-connect"
        >
          {connectLabel}
        </button>
      )}

      {playback.authMessage && playback.clientIdConfigured && (
        <p className="spotify-stream-message is-error" role="alert" data-testid="status-spotify-auth-error">
          Spotifyに接続できませんでした。
        </p>
      )}
      {playback.authFallbackUrl && (
        <a
          className="spotify-auth-fallback-link"
          href={playback.authFallbackUrl}
          target="_blank"
          rel="opener"
          referrerPolicy="no-referrer"
          data-testid="link-spotify-top-level-fallback"
        >
          別タブでSpotifyログインを続ける
        </a>
      )}

      {isAuthenticated && (
        <div className="spotify-session-row">
          <span>Spotify接続中</span>
          <button
            type="button"
            onClick={() => onLogout()}
            data-testid="button-spotify-logout"
          >
            ログアウト
          </button>
        </div>
      )}

      <div className={`spotify-sdk-state is-${playback.sdkStatus}`} role="status" data-testid="status-spotify-sdk">
        <span className="spotify-state-indicator" aria-hidden="true" />
        <span>{sdkLabel(playback.sdkStatus)}</span>
      </div>
      {playback.sdkMessage && (
        <p className="spotify-stream-message is-error" role="alert" data-testid="status-spotify-sdk-error">
          {playback.sdkMessage}
        </p>
      )}

      {link?.spotifyEntityType === 'playlist' && (
        <p className="spotify-stream-message" role="status">
          プレイリストは公式プレーヤーで再生できます。
        </p>
      )}
      {link?.spotifyEntityType === 'track' && directTrackUri && (
        <div className="spotify-track-source">
          <span>このレコードに紐づく曲 · {album.artist} / {album.title}</span>
          <p className="spotify-stream-message">
            このリンクは単曲です。アルバム曲順での連続再生にはアルバムリンクが必要です。
          </p>
          <button
            className="spotify-connect-button"
            type="button"
            onClick={() => void handlePlay(directTrackUri)}
            disabled={!isAuthenticated || !sdkReady}
            data-testid="button-spotify-play-record-track"
          >
            この曲をルームで再生
          </button>
        </div>
      )}

      {albumUri && isAuthenticated && (
        <div className="spotify-album-track-picker">
          <div className="spotify-track-picker-heading">
            <strong>アルバムの曲を選択</strong>
            <button
              type="button"
              onClick={() => void playback.loadAlbumTracks(albumUri)}
              disabled={playback.albumTracksStatus === 'loading'}
            >
              曲一覧を再取得
            </button>
          </div>
          <p className="spotify-stream-message">
            再生を始める曲を選ぶと、その曲からアルバムの曲順で連続再生します。
          </p>
          {playback.albumTracksStatus === 'loading' && <p role="status">Spotifyから曲一覧を取得しています…</p>}
          {playback.albumTracksMessage && (
            <p className={playback.albumTracksStatus === 'error' ? 'is-error' : ''} role={playback.albumTracksStatus === 'error' ? 'alert' : 'status'}>
              {playback.albumTracksMessage}
            </p>
          )}
          {playback.albumTracks.length > 0 && (
            <div className="spotify-track-list" role="radiogroup" aria-label={`${album.title}の曲`}>
              {playback.albumTracks.map((track, index) => (
                <button
                  key={track.uri}
                  className={`spotify-track-option${selectedTrackUri === track.uri ? ' is-selected' : ''}`}
                  type="button"
                  role="radio"
                  aria-checked={selectedTrackUri === track.uri}
                  disabled={!track.isPlayable}
                  onClick={() => onSelectedTrackUriChange(track.uri)}
                  data-testid={`button-spotify-album-track-${index + 1}`}
                >
                  <span className="spotify-track-number">{String(index + 1).padStart(2, '0')}</span>
                  <span className="spotify-track-option-copy">
                    <strong>{track.name}</strong>
                    <small>{track.artists.join(', ')}{!track.isPlayable ? ' · 再生不可' : ''}</small>
                  </span>
                  <span className="spotify-track-duration">{formatDuration(track.durationMs)}</span>
                </button>
              ))}
            </div>
          )}
          {selectedTrack && (
            <button
              className="spotify-connect-button"
              type="button"
              onClick={() => void handlePlay(selectedTrack.uri)}
              disabled={!sdkReady || !selectedTrack.isPlayable}
              data-testid="button-spotify-play-selected-track"
            >
              選択した曲をルームで再生
            </button>
          )}
        </div>
      )}

      {nowPlaying && (
        <div className="spotify-now-playing" data-testid="panel-spotify-now-playing">
          {nowPlaying.albumImageUrl ? (
            <img src={nowPlaying.albumImageUrl} alt={`${nowPlaying.albumName} cover`} loading="lazy" referrerPolicy="no-referrer" />
          ) : (
            <div className="spotify-now-playing-placeholder" aria-hidden="true" />
          )}
          <div className="spotify-now-playing-copy">
            <span>再生中</span>
            <strong>{nowPlaying.name}</strong>
            <small>{nowPlaying.artists.join(', ')}{nowPlaying.albumName ? ` · ${nowPlaying.albumName}` : ''}</small>
            <small>{formatDuration(nowPlaying.positionMs)} / {formatDuration(nowPlaying.durationMs)}</small>
          </div>
        </div>
      )}

      {isAuthenticated && (
        <div className="spotify-playback-controls" aria-label="Spotify再生操作">
          <button type="button" onClick={() => void playback.previous()} disabled={!sdkReady} aria-label="前の曲" data-testid="button-spotify-previous">前の曲</button>
          <button type="button" onClick={() => void playback.togglePlay()} disabled={!sdkReady || !nowPlaying} data-testid="button-spotify-toggle">
            {nowPlaying?.paused ? '再生' : '一時停止'}
          </button>
          <button type="button" onClick={onStopAllPlayback} disabled={!sdkReady || !nowPlaying} data-testid="button-spotify-stop">停止</button>
          <button type="button" onClick={() => void playback.next()} disabled={!sdkReady} aria-label="次の曲" data-testid="button-spotify-next">次の曲</button>
          <label className="spotify-volume-control">
            <span>音量</span>
            <input
              type="range"
              min="0"
              max="1"
              step="0.01"
              value={playback.volume}
              onChange={(event) => void playback.setVolume(Number(event.target.value))}
              disabled={!sdkReady}
              aria-label="Spotify音量"
              data-testid="input-spotify-volume"
            />
          </label>
          {playback.playbackMessage && (
            <p className="spotify-stream-message is-error" role="alert" data-testid="status-spotify-playback-error">
              {playback.playbackMessage}
            </p>
          )}
        </div>
      )}

    </section>
  );
}

export default function SpotifyStreamingPanel(props: SpotifyStreamingPanelProps) {
  return (
    <SpotifyStreamingBoundary>
      <SpotifyStreamingPanelContent {...props} />
    </SpotifyStreamingBoundary>
  );
}
