import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { ErrorBoundary, type ErrorFallbackProps } from './error-boundary';
import SpotifyIframeApiEnhancement, {
  type SpotifyPlaybackUpdate,
} from './SpotifyIframeApiEnhancement';

type SpotifyEmbedPlayerProps = {
  embedUrl: string;
  spotifyUri: string;
  entityType: 'track' | 'album' | 'playlist';
  shareUrl: string;
  title: string;
  onPlaybackUpdate?: (update: SpotifyPlaybackUpdate | null) => void;
};

type FrameLoadState = 'loading' | 'loaded' | 'error';
type ApiPlaybackState = 'ready' | 'playing' | 'paused' | 'buffering';

const spotifyIframeAllow = 'autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture';

type SpotifyPlayerBoundaryContextValue = {
  shareUrl: string;
  onApiBoundaryError: () => void;
};

const SpotifyPlayerBoundaryContext = createContext<SpotifyPlayerBoundaryContextValue>({
  shareUrl: '',
  onApiBoundaryError: () => undefined,
});

function formatTime(milliseconds: number | null): string | null {
  if (milliseconds === null || !Number.isFinite(milliseconds) || milliseconds < 0) return null;
  const seconds = Math.floor(milliseconds / 1000);
  return `${Math.floor(seconds / 60)}:${(seconds % 60).toString().padStart(2, '0')}`;
}

function SpotifyPlayerBoundaryFallback({ resetError }: ErrorFallbackProps) {
  const { shareUrl, onApiBoundaryError } = useContext(SpotifyPlayerBoundaryContext);

  useEffect(() => {
    onApiBoundaryError();
  }, [onApiBoundaryError]);

  return (
    <div className="spotify-player-error" role="alert">
      <p>再生状態の拡張を利用できません。上のSpotify公式プレーヤーは引き続き操作できます。</p>
      <a href={shareUrl} target="_blank" rel="noreferrer noopener">Spotifyで開く</a>
      <button type="button" onClick={resetError}>再生状態の拡張を再試行</button>
    </div>
  );
}

function SpotifyEmbedPlayer({
  embedUrl,
  spotifyUri,
  entityType,
  shareUrl,
  title,
  onPlaybackUpdate,
}: SpotifyEmbedPlayerProps) {
  const [frameLoadState, setFrameLoadState] = useState<FrameLoadState>('loading');
  const [apiUnavailable, setApiUnavailable] = useState(false);
  const [apiEnhanced, setApiEnhanced] = useState(false);
  const [apiPlaybackState, setApiPlaybackState] = useState<ApiPlaybackState | null>(null);
  const [playingUri, setPlayingUri] = useState<string | null>(null);
  const [position, setPosition] = useState<number | null>(null);
  const [duration, setDuration] = useState<number | null>(null);
  const [currentTrackTitle, setCurrentTrackTitle] = useState<string | null>(null);
  const [trackTitleLoading, setTrackTitleLoading] = useState(false);
  const [trackTitleUnavailable, setTrackTitleUnavailable] = useState(false);

  const shouldUseApiEnhancement = useCallback(() => !apiUnavailable, [apiUnavailable]);
  const handleApiReady = useCallback(() => {
    setApiEnhanced(true);
    setApiUnavailable(false);
    setApiPlaybackState('ready');
  }, []);
  const handleApiUnavailable = useCallback(() => {
    setApiEnhanced(false);
    setApiUnavailable(true);
    setApiPlaybackState(null);
    onPlaybackUpdate?.(null);
  }, [onPlaybackUpdate]);
  const handleApiBoundaryError = useCallback(() => {
    setApiEnhanced(false);
    setApiUnavailable(true);
    setApiPlaybackState(null);
    onPlaybackUpdate?.(null);
  }, [onPlaybackUpdate]);
  const handlePlaybackUpdate = useCallback((update: SpotifyPlaybackUpdate) => {
    const hasTrack = typeof update.playingURI === 'string' && update.playingURI.trim().length > 0;
    const isActuallyPlaying = hasTrack &&
      update.isPaused === false &&
      update.isBuffering !== true;
    setApiPlaybackState(update.isBuffering === true
      ? 'buffering'
      : isActuallyPlaying
        ? 'playing'
        : update.isPaused === true
          ? 'paused'
          : 'ready');
    setPlayingUri(typeof update.playingURI === 'string' ? update.playingURI : null);
    setPosition(typeof update.position === 'number' ? update.position : null);
    setDuration(typeof update.duration === 'number' ? update.duration : null);
    onPlaybackUpdate?.(update);
  }, [onPlaybackUpdate]);

  useEffect(() => {
    if (!playingUri || !apiEnhanced) {
      setCurrentTrackTitle(null);
      setTrackTitleLoading(false);
      setTrackTitleUnavailable(false);
      return;
    }

    const trackId = /^spotify:track:([A-Za-z0-9]{22})$/.exec(playingUri)?.[1];
    if (!trackId) {
      setCurrentTrackTitle(null);
      setTrackTitleLoading(false);
      setTrackTitleUnavailable(true);
      return;
    }

    const abortController = new AbortController();
    setCurrentTrackTitle(null);
    setTrackTitleLoading(true);
    setTrackTitleUnavailable(false);

    const trackUrl = `https://open.spotify.com/track/${trackId}`;
    const oEmbedUrl = `https://open.spotify.com/oembed?url=${encodeURIComponent(trackUrl)}`;
    void fetch(oEmbedUrl, { signal: abortController.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error('spotify-oembed-unavailable');
        return response.json() as Promise<{ title?: unknown }>;
      })
      .then((metadata) => {
        if (abortController.signal.aborted) return;
        if (typeof metadata.title === 'string' && metadata.title.trim()) {
          setCurrentTrackTitle(metadata.title.trim());
        } else {
          setTrackTitleUnavailable(true);
        }
      })
      .catch(() => {
        if (!abortController.signal.aborted) setTrackTitleUnavailable(true);
      })
      .finally(() => {
        if (!abortController.signal.aborted) setTrackTitleLoading(false);
      });

    return () => abortController.abort();
  }, [apiEnhanced, playingUri]);

  useEffect(() => {
    setFrameLoadState('loading');
    setApiUnavailable(false);
    setApiEnhanced(false);
    setApiPlaybackState(null);
    setPlayingUri(null);
    setPosition(null);
    setDuration(null);
    onPlaybackUpdate?.(null);
  }, [embedUrl, onPlaybackUpdate]);

  useEffect(() => {
    if (apiUnavailable || apiEnhanced) return;
    const fallbackTimer = window.setTimeout(() => setApiUnavailable(true), 6000);
    return () => window.clearTimeout(fallbackTimer);
  }, [apiEnhanced, apiUnavailable, embedUrl]);

  const positionLabel = formatTime(position);
  const durationLabel = formatTime(duration);
  const statusLabel = apiEnhanced && apiPlaybackState
    ? {
        ready: 'Spotifyプレーヤー準備完了',
        playing: 'Spotifyで再生中',
        paused: 'Spotifyで一時停止中',
        buffering: 'Spotifyから読み込み中',
      }[apiPlaybackState]
    : frameLoadState === 'loading'
      ? 'Spotify公式プレーヤーを読み込み中…'
      : frameLoadState === 'loaded'
        ? 'Spotifyの埋め込み画面を読み込みました。再生状態はプレーヤー内で確認してください。'
        : 'Spotifyの埋め込み画面を読み込めません。Spotifyで開いてください。';
  const embedHeight = entityType === 'track' ? 152 : 352;

  return (
    <div className="spotify-player">
      <div className="spotify-player-status" role="status" aria-live="polite" data-testid="status-spotify-playback">
        <span className={`spotify-state-dot is-${apiPlaybackState ?? frameLoadState}`} aria-hidden="true" />
        <span>{statusLabel}</span>
        {apiEnhanced && positionLabel && durationLabel && (
          <span className="spotify-time">{positionLabel} / {durationLabel}</span>
        )}
      </div>

      {apiEnhanced && playingUri && (
        <div className="spotify-current-track" data-testid="text-spotify-current-track">
          <span>現在の曲</span>
          {currentTrackTitle
            ? <strong>{currentTrackTitle}</strong>
            : trackTitleLoading
              ? <em>Spotifyから曲名を取得中…</em>
              : trackTitleUnavailable
                ? <em>Spotifyから曲名を取得できません</em>
                : null}
        </div>
      )}

      <div
        className="spotify-player-frame"
        style={{ height: `${embedHeight}px` }}
        data-testid="container-spotify-player"
      >
        {apiUnavailable && !apiEnhanced && (
          <iframe
            className="spotify-direct-iframe"
            src={embedUrl}
            title={title}
            loading="eager"
            height={embedHeight}
            style={{ height: `${embedHeight}px` }}
            allow={spotifyIframeAllow}
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
            onLoad={() => {
              setFrameLoadState('loaded');
            }}
            onError={() => setFrameLoadState('error')}
            data-testid="frame-spotify-player"
          />
        )}
        <SpotifyPlayerBoundaryContext.Provider value={{ shareUrl, onApiBoundaryError: handleApiBoundaryError }}>
          <ErrorBoundary
            resetKey={spotifyUri}
            FallbackComponent={SpotifyPlayerBoundaryFallback}
          >
            <SpotifyIframeApiEnhancement
              spotifyUri={spotifyUri}
              entityType={entityType}
              height={embedHeight}
              active={apiEnhanced}
              shouldEnhance={shouldUseApiEnhancement}
              onReady={handleApiReady}
              onPlaybackUpdate={handlePlaybackUpdate}
              onUnavailable={handleApiUnavailable}
            />
          </ErrorBoundary>
        </SpotifyPlayerBoundaryContext.Provider>
      </div>

      {(frameLoadState === 'error' || (apiEnhanced && apiPlaybackState === null)) && (
        <div className="spotify-player-error" role="alert">
          <p>公式プレーヤーを読み込めない場合はSpotifyで開いてください。</p>
          <a href={shareUrl} target="_blank" rel="noreferrer noopener">Spotifyで開く</a>
        </div>
      )}
    </div>
  );
}

export default SpotifyEmbedPlayer;
