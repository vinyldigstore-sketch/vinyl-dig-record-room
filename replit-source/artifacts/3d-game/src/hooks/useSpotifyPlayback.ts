import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  clearPendingAuthorization,
  clearSpotifyTokens,
  createSpotifyAuthorizationUrl,
  exchangeSpotifyAuthorizationCode,
  getSpotifyEmbeddedReturnUrl,
  getSpotifyRedirectUri,
  INVALID_REDIRECT_URI_MESSAGE,
  isInvalidGrant,
  isSpotifyCallbackUrl,
  isSpotifyEmbedded,
  isSpotifyPopupCallbackMessage,
  readPendingAuthorization,
  readRefreshToken,
  refreshSpotifyAccessToken,
  SPOTIFY_POPUP_CALLBACK_MESSAGE,
  SpotifyAuthError,
  writeRefreshToken,
  type SpotifyPopupCallbackMessage,
  type SpotifyTokenResponse,
} from '../lib/spotify-auth';

export type SpotifyAuthStatus =
  | 'checking'
  | 'unconfigured'
  | 'signed_out'
  | 'authorizing'
  | 'authenticated'
  | 'error';

export type SpotifySdkStatus = 'idle' | 'loading' | 'ready' | 'not_ready' | 'error';
export type SpotifyAlbumTrackStatus = 'idle' | 'loading' | 'success' | 'empty' | 'error';
export type SpotifyCatalogTrack = {
  id: string;
  uri: string;
  name: string;
  artists: string[];
  durationMs: number;
  isPlayable: boolean;
};

export type SpotifyNowPlaying = {
  uri: string | null;
  name: string;
  artists: string[];
  albumName: string;
  albumImageUrl: string | null;
  durationMs: number;
  positionMs: number;
  paused: boolean;
};
export type SpotifyPlaybackController = ReturnType<typeof useSpotifyPlayback>;

type SpotifySdkError = { message?: string };
type SpotifySdkReady = { device_id?: string };
type SpotifySdkTrack = {
  uri?: string;
  name?: string;
  artists?: Array<{ name?: string }>;
  album?: { name?: string; images?: Array<{ url?: string }> };
  duration_ms?: number;
};
type SpotifySdkState = {
  paused?: boolean;
  position?: number;
  duration?: number;
  track_window?: { current_track?: SpotifySdkTrack };
};
type SpotifyPlaybackRequest =
  | { uris: string[] }
  | { context_uri: string; offset: { uri: string } };

type SpotifyPlayer = {
  addListener: (eventName: string, listener: (payload: unknown) => void) => boolean;
  removeListener: (eventName: string, listener: (payload: unknown) => void) => boolean;
  connect: () => Promise<boolean>;
  disconnect: () => void;
  getCurrentState: () => Promise<SpotifySdkState | null>;
  getVolume: () => Promise<number>;
  setVolume: (volume: number) => Promise<void>;
  pause: () => Promise<void>;
  resume: () => Promise<void>;
  togglePlay: () => Promise<void>;
  previousTrack: () => Promise<void>;
  nextTrack: () => Promise<void>;
  seek: (positionMs: number) => Promise<void>;
  activateElement: () => Promise<void>;
};

type SpotifySdk = {
  Player: new (options: {
    name: string;
    volume: number;
    getOAuthToken: (callback: (token: string) => void) => void;
  }) => SpotifyPlayer;
};

declare global {
  interface Window {
    Spotify?: SpotifySdk;
    onSpotifyWebPlaybackSDKReady?: () => void;
  }
}

type InitializationResult =
  | { token: SpotifyTokenResponse; returnTo?: string | null }
  | { error: string; cancelled?: boolean; invalidGrant?: boolean }
  | { signedOut: true };

let spotifySdkPromise: Promise<SpotifySdk> | null = null;
const spotifySdkScriptUrl = 'https://sdk.scdn.co/spotify-player.js';
const spotifyTrackUriPattern = /^spotify:track:([A-Za-z0-9]{22})$/;
const spotifyAlbumUriPattern = /^spotify:album:([A-Za-z0-9]{22})$/;

function readString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function readNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function safeSdkMessage(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return 'Spotifyプレーヤーで問題が発生しました。';
  const message = readString((payload as SpotifySdkError).message)?.toLowerCase() ?? '';
  if (message.includes('premium') || message.includes('account')) {
    return 'Spotify Premiumアカウントとアプリの許可状態を確認してください。';
  }
  if (message.includes('authentication') || message.includes('token')) {
    return 'Spotifyの認証が切れました。Spotifyを再接続してください。';
  }
  return 'Spotifyプレーヤーで問題が発生しました。公式埋め込みをお試しください。';
}

function loadSpotifyWebPlaybackSdk(): Promise<SpotifySdk> {
  if (window.Spotify) return Promise.resolve(window.Spotify);
  if (spotifySdkPromise) return spotifySdkPromise;

  spotifySdkPromise = new Promise((resolve, reject) => {
    let settled = false;
    const previousReady = window.onSpotifyWebPlaybackSDKReady;
    const existingScript = document.querySelector<HTMLScriptElement>(
      `script[src="${spotifySdkScriptUrl}"]`,
    );
    const script = existingScript ?? document.createElement('script');
    const timeoutId = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      if (window.onSpotifyWebPlaybackSDKReady === readyHandler) {
        window.onSpotifyWebPlaybackSDKReady = previousReady;
      }
      spotifySdkPromise = null;
      reject(new Error('spotify-sdk-timeout'));
    }, 20000);

    const finishWithError = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      if (window.onSpotifyWebPlaybackSDKReady === readyHandler) {
        window.onSpotifyWebPlaybackSDKReady = previousReady;
      }
      spotifySdkPromise = null;
      reject(new Error('spotify-sdk-load-failed'));
    };
    const readyHandler = () => {
      if (settled) return;
      const sdk = window.Spotify;
      if (!sdk) {
        finishWithError();
        return;
      }
      settled = true;
      window.clearTimeout(timeoutId);
      if (window.onSpotifyWebPlaybackSDKReady === readyHandler) {
        window.onSpotifyWebPlaybackSDKReady = previousReady;
      }
      resolve(sdk);
      try {
        previousReady?.();
      } catch {
        // Other page integrations must not prevent the Spotify SDK from resolving.
      }
    };

    window.onSpotifyWebPlaybackSDKReady = readyHandler;
    script.onerror = finishWithError;
    if (!existingScript) {
      script.src = spotifySdkScriptUrl;
      script.async = true;
      document.head.appendChild(script);
    }
  });

  return spotifySdkPromise;
}

function normalizeTrack(track: SpotifySdkTrack, state: SpotifySdkState): SpotifyNowPlaying | null {
  const name = readString(track.name);
  if (!name) return null;
  const artists = Array.isArray(track.artists)
    ? track.artists.map((artist) => readString(artist?.name)).filter((artist): artist is string => !!artist)
    : [];
  const images = Array.isArray(track.album?.images) ? track.album.images : [];
  const albumImageUrl = images
    .map((image) => readString(image?.url))
    .find((url): url is string => !!url && /^https:\/\//i.test(url)) ?? null;
  return {
    uri: readString(track.uri),
    name,
    artists,
    albumName: readString(track.album?.name) ?? '',
    albumImageUrl,
    durationMs: Math.max(0, readNumber(state.duration) ?? readNumber(track.duration_ms) ?? 0),
    positionMs: Math.max(0, readNumber(state.position) ?? 0),
    paused: state.paused !== false,
  };
}

function mapCatalogTrack(value: unknown): SpotifyCatalogTrack | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as {
    id?: unknown;
    uri?: unknown;
    name?: unknown;
    artists?: unknown;
    duration_ms?: unknown;
    is_playable?: unknown;
  };
  const id = readString(row.id);
  const uri = readString(row.uri);
  const name = readString(row.name);
  const durationMs = readNumber(row.duration_ms);
  if (!id || !uri || !name || !spotifyTrackUriPattern.test(uri) || durationMs === null) return null;
  const artists = Array.isArray(row.artists)
    ? row.artists
      .map((artist) => artist && typeof artist === 'object'
        ? readString((artist as { name?: unknown }).name)
        : null)
      .filter((artist): artist is string => !!artist)
    : [];
  return {
    id,
    uri,
    name,
    artists,
    durationMs,
    isPlayable: row.is_playable !== false,
  };
}

function initializationErrorMessage(error: unknown): string {
  if (error instanceof SpotifyAuthError) return error.message;
  return 'Spotifyとの接続を準備できませんでした。設定とネットワークを確認してください。';
}

export function useSpotifyPlayback() {
  const clientId = import.meta.env.VITE_SPOTIFY_CLIENT_ID?.trim() ?? '';
  const redirectUri = typeof window === 'undefined'
    ? null
    : getSpotifyRedirectUri();
  const [authStatus, setAuthStatus] = useState<SpotifyAuthStatus>(
    clientId ? 'checking' : 'unconfigured',
  );
  const [authMessage, setAuthMessage] = useState<string | null>(null);
  const [authFallbackUrl, setAuthFallbackUrl] = useState<string | null>(null);
  const [sdkStatus, setSdkStatus] = useState<SpotifySdkStatus>('idle');
  const [sdkMessage, setSdkMessage] = useState<string | null>(null);
  const [deviceId, setDeviceId] = useState<string | null>(null);
  const [playback, setPlayback] = useState<SpotifyNowPlaying | null>(null);
  const [volume, setVolumeState] = useState(0.7);
  const [albumTracks, setAlbumTracks] = useState<SpotifyCatalogTrack[]>([]);
  const [albumTracksStatus, setAlbumTracksStatus] = useState<SpotifyAlbumTrackStatus>('idle');
  const [albumTracksMessage, setAlbumTracksMessage] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<number | null>(null);
  const [playbackMessage, setPlaybackMessage] = useState<string | null>(null);
  const playerRef = useRef<SpotifyPlayer | null>(null);
  const accessTokenRef = useRef<string | null>(null);
  const refreshTokenRef = useRef<string | null>(null);
  const expiresAtRef = useRef<number | null>(null);
  const volumeRef = useRef(0.7);
  const refreshPromiseRef = useRef<Promise<string> | null>(null);
  const initializationPromiseRef = useRef<Promise<InitializationResult> | null>(null);
  const authGenerationRef = useRef(0);
  const authPopupRef = useRef<Window | null>(null);
  const albumRequestIdRef = useRef(0);
  const getAccessTokenRef = useRef<() => Promise<string>>(async () => {
    throw new Error('spotify-token-unavailable');
  });
  const cleanCallbackQuery = (url: URL) => {
    try {
      window.history.replaceState(null, '', `${url.pathname}${url.hash}`);
    } catch {
      // OAuth still fails safely if the browser forbids URL cleanup.
    }
  };
  const clearSpotifyAuthentication = useCallback((message: string | null) => {
    authGenerationRef.current += 1;
    clearSpotifyTokens();
    refreshTokenRef.current = null;
    accessTokenRef.current = null;
    expiresAtRef.current = null;
    refreshPromiseRef.current = null;
    initializationPromiseRef.current = null;
    albumRequestIdRef.current += 1;

    const player = playerRef.current;
    playerRef.current = null;
    const authPopup = authPopupRef.current;
    authPopupRef.current = null;
    setAuthFallbackUrl(null);
    try {
      authPopup?.close();
    } catch {
      // Auth state cleanup must not depend on popup teardown.
    }
    try {
      player?.disconnect();
    } catch {
      // Token cleanup must complete even if Spotify SDK teardown fails.
    }

    setExpiresAt(null);
    setPlayback(null);
    setDeviceId(null);
    setAlbumTracks([]);
    setAlbumTracksStatus('idle');
    setAlbumTracksMessage(null);
    setPlaybackMessage(null);
    setSdkStatus('idle');
    setSdkMessage(null);
    setAuthStatus(clientId ? 'signed_out' : 'unconfigured');
    setAuthMessage(message);
  }, [clientId]);

  const applyTokenResponse = useCallback((response: SpotifyTokenResponse, oldRefreshToken?: string) => {
    const nextRefreshToken = response.refresh_token ?? oldRefreshToken ?? refreshTokenRef.current;
    if (!nextRefreshToken) {
      throw new SpotifyAuthError('response', 'Spotifyの再接続が必要です。');
    }
    writeRefreshToken(nextRefreshToken);
    const nextExpiresAt = Date.now() + response.expires_in * 1000;
    refreshTokenRef.current = nextRefreshToken;
    accessTokenRef.current = response.access_token;
    expiresAtRef.current = nextExpiresAt;
    setExpiresAt(nextExpiresAt);
    setAuthStatus('authenticated');
    setAuthMessage(null);
    return response.access_token;
  }, []);

  const refreshAccessToken = useCallback((): Promise<string> => {
    if (refreshPromiseRef.current) return refreshPromiseRef.current;
    const refreshToken = refreshTokenRef.current ?? readRefreshToken();
    if (!clientId || !refreshToken) {
      return Promise.reject(new SpotifyAuthError('token', 'Spotifyに再接続してください。'));
    }
    const generation = authGenerationRef.current;
    refreshTokenRef.current = refreshToken;
    const refreshPromise = refreshSpotifyAccessToken({ clientId, refreshToken })
      .then((response) => {
        if (generation !== authGenerationRef.current) {
          throw new SpotifyAuthError('cancelled', 'Spotify接続が解除されました。');
        }
        return applyTokenResponse(response, refreshToken);
      })
      .catch((error: unknown) => {
        if (generation !== authGenerationRef.current) throw error;
        const message = initializationErrorMessage(error);
        if (isInvalidGrant(error)) {
          clearSpotifyAuthentication('Spotifyのログイン期限が切れたか、接続が無効になりました。再接続してください。');
        } else {
          setAuthMessage(message);
        }
        throw error;
      })
      .finally(() => {
        if (generation === authGenerationRef.current) refreshPromiseRef.current = null;
      });
    refreshPromiseRef.current = refreshPromise;
    return refreshPromise;
  }, [applyTokenResponse, clearSpotifyAuthentication, clientId]);

  const getValidAccessToken = useCallback(async () => {
    const currentToken = accessTokenRef.current;
    const currentExpiry = expiresAtRef.current;
    if (currentToken && currentExpiry && currentExpiry - Date.now() > 60_000) {
      return currentToken;
    }
    return refreshAccessToken();
  }, [refreshAccessToken]);
  getAccessTokenRef.current = getValidAccessToken;

  useLayoutEffect(() => {
    const currentUrl = new URL(window.location.href);
    const generation = authGenerationRef.current;
    const hasOAuthResponse = isSpotifyCallbackUrl(currentUrl) &&
      (currentUrl.searchParams.has('code') ||
        currentUrl.searchParams.has('error') ||
        currentUrl.searchParams.has('state'));
    const opener = window.opener;
    if (hasOAuthResponse && opener && opener !== window) {
      const message: SpotifyPopupCallbackMessage = {
        type: SPOTIFY_POPUP_CALLBACK_MESSAGE,
        code: currentUrl.searchParams.get('code'),
        state: currentUrl.searchParams.get('state'),
        error: currentUrl.searchParams.get('error'),
      };
      cleanCallbackQuery(currentUrl);
      try {
        opener.postMessage(message, window.location.origin);
        window.close();
      } catch {
        setAuthStatus('error');
        setAuthMessage('Spotify認証結果を元の画面に戻せませんでした。元の画面で再接続してください。');
      }
      return;
    }
    if (!clientId) {
      setAuthStatus('unconfigured');
      if (hasOAuthResponse) {
        cleanCallbackQuery(currentUrl);
        clearPendingAuthorization();
        setAuthMessage('VITE_SPOTIFY_CLIENT_IDが未設定のため、認証を完了できませんでした。設定後に再接続してください。');
      } else {
        setAuthMessage(null);
      }
      return;
    }

    let active = true;
    const initialize = async (): Promise<InitializationResult> => {
      if (hasOAuthResponse) {
        const code = currentUrl.searchParams.get('code');
        const returnedError = currentUrl.searchParams.get('error');
        const returnedState = currentUrl.searchParams.get('state');
        const pending = readPendingAuthorization();
        cleanCallbackQuery(currentUrl);
        clearPendingAuthorization();
        if (!pending || !returnedState || returnedState !== pending.state) {
          return { error: 'Spotify認証のstateを確認できませんでした。再接続してください。' };
        }
        if (returnedError) {
          return {
            error: returnedError === 'access_denied'
              ? 'Spotifyへの接続はキャンセルされました。必要ならもう一度接続できます。'
              : 'Spotifyの認証が完了しませんでした。もう一度お試しください。',
            cancelled: returnedError === 'access_denied',
          };
        }
        if (!code) return { error: 'Spotifyから認証コードを受け取れませんでした。' };
        const callbackRedirectUri = getSpotifyRedirectUri();
        if (!callbackRedirectUri) {
          return { error: INVALID_REDIRECT_URI_MESSAGE };
        }
        try {
          const token = await exchangeSpotifyAuthorizationCode({
            clientId,
            code,
            redirectUri: callbackRedirectUri,
            verifier: pending.verifier,
          });
          if (!token.refresh_token) {
            return { error: 'Spotifyから更新用トークンを受け取れませんでした。再接続してください。' };
          }
          return { token, returnTo: pending.returnUrl ?? null };
        } catch (error) {
          return { error: initializationErrorMessage(error) };
        }
      }

      const storedRefreshToken = readRefreshToken();
      if (!storedRefreshToken) return { signedOut: true };
      try {
        const token = await refreshSpotifyAccessToken({
          clientId,
          refreshToken: storedRefreshToken,
        });
        return { token: { ...token, refresh_token: token.refresh_token ?? storedRefreshToken } };
      } catch (error) {
        return {
          error: initializationErrorMessage(error),
          invalidGrant: isInvalidGrant(error),
        };
      }
    };

    if (!initializationPromiseRef.current) {
      initializationPromiseRef.current = initialize();
    }
    void initializationPromiseRef.current.then((result) => {
      if (!active || generation !== authGenerationRef.current) return;
      if ('token' in result) {
        try {
          applyTokenResponse(result.token, readRefreshToken() ?? undefined);
          if (result.returnTo) {
            window.location.replace(result.returnTo);
          }
        } catch (error) {
          setAuthStatus('error');
          setAuthMessage(initializationErrorMessage(error));
        }
      } else if ('signedOut' in result) {
        setAuthStatus('signed_out');
      } else if (result.invalidGrant) {
        clearSpotifyAuthentication('Spotifyのログイン期限が切れたか、接続が無効になりました。再接続してください。');
      } else {
        setAuthStatus(result.cancelled ? 'signed_out' : 'error');
        setAuthMessage(result.error);
      }
    }).catch(() => {
      if (!active || generation !== authGenerationRef.current) return;
      setAuthStatus('error');
      setAuthMessage('Spotifyの接続状態を確認できませんでした。');
    });

    return () => {
      active = false;
    };
  }, [applyTokenResponse, clearSpotifyAuthentication, clientId]);

  useEffect(() => {
    const handlePopupCallback = (event: MessageEvent<unknown>) => {
      const popup = authPopupRef.current;
      if (
        event.origin !== window.location.origin ||
        !event.source ||
        event.source === window ||
        (popup && event.source !== popup) ||
        (!popup && !authFallbackUrl) ||
        !isSpotifyPopupCallbackMessage(event.data)
      ) return;

      const message = event.data;
      if (
        (message.code && message.code.length > 2048) ||
        (message.state && message.state.length > 128) ||
        (message.error && message.error.length > 128)
      ) return;

      const pending = readPendingAuthorization();
      if (!pending || !message.state || message.state !== pending.state) return;

      authPopupRef.current = null;
      setAuthFallbackUrl(null);
      setAuthStatus('checking');
      setAuthMessage(null);

      const generation = authGenerationRef.current;
      clearPendingAuthorization();
      if (message.error) {
        setAuthStatus(message.error === 'access_denied' ? 'signed_out' : 'error');
        setAuthMessage(message.error === 'access_denied'
          ? 'Spotifyへの接続はキャンセルされました。必要ならもう一度接続できます。'
          : 'Spotifyの認証が完了しませんでした。もう一度お試しください。');
        return;
      }
      if (!message.code) {
        setAuthStatus('error');
        setAuthMessage('Spotifyから認証コードを受け取れませんでした。');
        return;
      }
      const callbackRedirectUri = getSpotifyRedirectUri();
      if (!callbackRedirectUri) {
        setAuthStatus('error');
        setAuthMessage(INVALID_REDIRECT_URI_MESSAGE);
        return;
      }

      void exchangeSpotifyAuthorizationCode({
        clientId,
        code: message.code,
        redirectUri: callbackRedirectUri,
        verifier: pending.verifier,
      }).then((token) => {
        if (generation !== authGenerationRef.current) return;
        if (!token.refresh_token) {
          setAuthStatus('error');
          setAuthMessage('Spotifyから更新用トークンを受け取れませんでした。再接続してください。');
          return;
        }
        applyTokenResponse(token, readRefreshToken() ?? undefined);
      }).catch((error: unknown) => {
        if (generation !== authGenerationRef.current) return;
        setAuthStatus('error');
        setAuthMessage(initializationErrorMessage(error));
      });
    };

    window.addEventListener('message', handlePopupCallback);
    return () => window.removeEventListener('message', handlePopupCallback);
  }, [applyTokenResponse, authFallbackUrl, clientId]);

  useEffect(() => {
    const popup = authPopupRef.current;
    if (!popup || authStatus !== 'authorizing') return;

    let closeCheck: number | null = null;
    let settleCheck: number | null = null;
    const checkId = window.setInterval(() => {
      if (!popup.closed) return;
      window.clearInterval(checkId);
      closeCheck = null;
      settleCheck = window.setTimeout(() => {
        if (authPopupRef.current !== popup) return;
        authPopupRef.current = null;
        clearPendingAuthorization();
        setAuthStatus('signed_out');
        setAuthMessage('Spotifyへの接続はキャンセルされました。');
      }, 900);
    }, 400);
    closeCheck = checkId;

    return () => {
      if (closeCheck !== null) window.clearInterval(closeCheck);
      if (settleCheck !== null) window.clearTimeout(settleCheck);
    };
  }, [authStatus]);

  useEffect(() => {
    if (authStatus !== 'authenticated' || !expiresAt) return;
    const delay = Math.max(1000, expiresAt - Date.now() - 60_000);
    const timeoutId = window.setTimeout(() => {
      void refreshAccessToken().catch(() => undefined);
    }, delay);
    return () => window.clearTimeout(timeoutId);
  }, [authStatus, expiresAt, refreshAccessToken]);

  useEffect(() => {
    if (authStatus !== 'authenticated' || !clientId) {
      setSdkStatus('idle');
      setDeviceId(null);
      return;
    }

    let disposed = false;
    let player: SpotifyPlayer | null = null;
    const listeners: Array<{ event: string; handler: (payload: unknown) => void }> = [];
    setSdkStatus('loading');
    setSdkMessage(null);

    const addListener = (event: string, handler: (payload: unknown) => void) => {
      listeners.push({ event, handler });
      player?.addListener(event, handler);
    };

    void loadSpotifyWebPlaybackSdk()
      .then((sdk) => {
        if (disposed) return;
        player = new sdk.Player({
          name: 'VINYL DIG · THE RECORD ROOM',
          volume: volumeRef.current,
          getOAuthToken: (callback) => {
            void getAccessTokenRef.current()
              .then((token) => callback(token))
              .catch(() => {
                if (!disposed) setSdkMessage('Spotifyの認証が切れました。再接続してください。');
              });
          },
        });
        playerRef.current = player;

        addListener('ready', (payload) => {
          if (disposed) return;
          const ready = payload as SpotifySdkReady;
          if (typeof ready.device_id === 'string' && ready.device_id) {
            setDeviceId(ready.device_id);
            setSdkStatus('ready');
            setSdkMessage(null);
            void player?.getVolume().then((currentVolume) => {
              if (!disposed && Number.isFinite(currentVolume)) {
                volumeRef.current = currentVolume;
                setVolumeState(currentVolume);
              }
            }).catch(() => undefined);
            void player?.getCurrentState().then((currentState) => {
              if (disposed || !currentState) return;
              const currentTrack = currentState.track_window?.current_track;
              setPlayback(currentTrack ? normalizeTrack(currentTrack, currentState) : null);
            }).catch(() => undefined);
          }
        });
        addListener('not_ready', () => {
          if (disposed) return;
          setDeviceId(null);
          setSdkStatus('not_ready');
          setSdkMessage('Spotify Connectデバイスが一時的に利用できません。');
        });
        addListener('player_state_changed', (payload) => {
          if (disposed) return;
          if (!payload || typeof payload !== 'object') {
            setPlayback(null);
            return;
          }
          const state = payload as SpotifySdkState;
          const track = state.track_window?.current_track;
          setPlayback(track ? normalizeTrack(track, state) : null);
        });
        for (const event of ['initialization_error', 'authentication_error', 'account_error', 'playback_error']) {
          addListener(event, (payload) => {
            if (disposed) return;
            setSdkStatus('error');
            setSdkMessage(safeSdkMessage(payload));
          });
        }
        addListener('autoplay_failed', () => {
          if (disposed) return;
          setSdkMessage('ブラウザーが自動再生を止めました。再生ボタンをもう一度押してください。');
        });

        void player.connect()
          .then((connected) => {
            if (disposed || connected) return;
            setSdkStatus('error');
            setSdkMessage('Spotifyプレーヤーに接続できません。Premium状態とブラウザー対応を確認してください。');
          })
          .catch(() => {
            if (disposed) return;
            setSdkStatus('error');
            setSdkMessage('Spotifyプレーヤーを起動できません。公式埋め込みをお試しください。');
          });
      })
      .catch(() => {
        if (disposed) return;
        try {
          player?.disconnect();
        } catch {
          // SDK construction can fail before a fully connected player exists.
        }
        if (playerRef.current === player) playerRef.current = null;
        setSdkStatus('error');
        setSdkMessage('Spotify Web Playback SDKを読み込めません。公式埋め込みは引き続き利用できます。');
      });

    return () => {
      disposed = true;
      setDeviceId(null);
      setPlayback(null);
      for (const listener of listeners) {
        try {
          player?.removeListener(listener.event, listener.handler);
        } catch {
          // The SDK can finish teardown before React unmounts this hook.
        }
      }
      try {
        player?.disconnect();
      } catch {
        // A failed provider teardown must not affect the record room.
      }
      if (playerRef.current === player) playerRef.current = null;
    };
  }, [authStatus, clientId]);

  const connect = useCallback(async () => {
    if (!clientId) {
      setAuthStatus('unconfigured');
      setAuthMessage('Replitの開発環境にVITE_SPOTIFY_CLIENT_IDを設定してください。');
      return;
    }
    if (!redirectUri) {
      setAuthStatus('error');
      setAuthMessage(INVALID_REDIRECT_URI_MESSAGE);
      return;
    }
    setAuthStatus('authorizing');
    setAuthMessage(null);
    setAuthFallbackUrl(null);
    const embedded = isSpotifyEmbedded();
    let popup: Window | null = null;
    if (embedded) {
      try {
        popup = window.open(
          'about:blank',
          '_blank',
        );
        authPopupRef.current = popup;
      } catch {
        popup = null;
        authPopupRef.current = null;
      }
    }
    try {
      const returnUrl = embedded
        ? await getSpotifyEmbeddedReturnUrl()
        : null;
      const authorizationUrl = await createSpotifyAuthorizationUrl(clientId, {
        returnUrl,
      });
      if (embedded && popup && !popup.closed) {
        popup.location.replace(authorizationUrl);
        return;
      }
      authPopupRef.current = null;
      if (embedded) {
        setAuthStatus('error');
        setAuthMessage('ポップアップを開けませんでした。下のリンクから別タブでSpotifyログインを続けてください。');
        setAuthFallbackUrl(authorizationUrl);
        return;
      }
      window.location.assign(authorizationUrl);
    } catch (error) {
      try {
        popup?.close();
      } catch {
        // Keep the original authorization error if popup teardown fails.
      }
      authPopupRef.current = null;
      setAuthStatus('error');
      setAuthMessage(initializationErrorMessage(error));
    }
  }, [clientId, redirectUri]);

  const logout = useCallback(async () => {
    const player = playerRef.current;
    if (player) {
      try {
        await player.pause();
        await player.seek(0);
      } catch {
        // Always clear local credentials and state even when playback control fails.
      }
    }
    clearSpotifyAuthentication(null);
  }, [clearSpotifyAuthentication]);

  const apiRequest = useCallback(async (
    path: string,
    init: RequestInit = {},
  ): Promise<Response> => {
    const send = async (token: string) => fetch(`https://api.spotify.com/v1${path}`, {
      ...init,
      headers: {
        Accept: 'application/json',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        Authorization: `Bearer ${token}`,
      },
      credentials: 'omit',
    });
    let token = await getValidAccessToken();
    let response = await send(token);
    if (response.status === 401) {
      token = await refreshAccessToken();
      response = await send(token);
    }
    return response;
  }, [getValidAccessToken, refreshAccessToken]);

  const loadAlbumTracks = useCallback(async (albumUri: string) => {
    const albumId = spotifyAlbumUriPattern.exec(albumUri)?.[1];
    const requestId = ++albumRequestIdRef.current;
    if (!albumId) {
      setAlbumTracks([]);
      setAlbumTracksStatus('error');
      setAlbumTracksMessage('Spotifyアルバムのリンクを確認できません。');
      return;
    }
    setAlbumTracks([]);
    setAlbumTracksStatus('loading');
    setAlbumTracksMessage(null);
    try {
      const allTracks: SpotifyCatalogTrack[] = [];
      let offset = 0;
      let hasMore = true;
      while (hasMore && offset < 500) {
        const response = await apiRequest(`/albums/${albumId}/tracks?limit=50&offset=${offset}`);
        if (!response.ok) {
          setAlbumTracksStatus('error');
          setAlbumTracksMessage(
            response.status === 401
              ? 'Spotifyの認証を更新できません。再接続してください。'
              : response.status === 403
                ? 'Spotifyの許可またはアプリの利用枠を確認してください。'
                : response.status === 429
                  ? 'Spotifyへのアクセスが集中しています。時間をおいて再試行してください。'
                  : 'アルバムの曲一覧を取得できませんでした。公式埋め込みをお試しください。',
          );
          return;
        }
        const payload = await response.json() as { items?: unknown; next?: unknown };
        const rawItems = Array.isArray(payload.items) ? payload.items : [];
        const page = rawItems
          .map(mapCatalogTrack)
          .filter((track): track is SpotifyCatalogTrack => !!track);
        allTracks.push(...page);
        offset += rawItems.length;
        hasMore = typeof payload.next === 'string' && payload.next.length > 0 && rawItems.length > 0;
      }
      if (requestId !== albumRequestIdRef.current) return;
      setAlbumTracks(allTracks);
      setAlbumTracksStatus(allTracks.length > 0 ? 'success' : 'empty');
      setAlbumTracksMessage(
        allTracks.length > 0 ? null : 'このアルバムから再生できる曲を見つけられませんでした。',
      );
    } catch {
      if (requestId !== albumRequestIdRef.current) return;
      setAlbumTracksStatus('error');
      setAlbumTracksMessage('Spotifyの曲一覧に接続できません。通信状態を確認してください。');
    }
  }, [apiRequest]);

  const startPlayback = useCallback(async (request: SpotifyPlaybackRequest) => {
    const player = playerRef.current;
    if (!player || !deviceId || sdkStatus !== 'ready') {
      setPlaybackMessage('Spotifyプレーヤーの準備ができていません。Premium状態と接続を確認してください。');
      try {
        await player?.pause();
      } catch {
        // Keep the visible playback state tied to SDK events.
      }
      return false;
    }
    setPlaybackMessage(null);
    try {
      await player.activateElement();
      const response = await apiRequest(`/me/player/play?device_id=${encodeURIComponent(deviceId)}`, {
        method: 'PUT',
        body: JSON.stringify(request),
      });
      if (!response.ok) {
        try {
          await player.pause();
        } catch {
          // Keep the visible playback state tied to SDK events.
        }
        setPlaybackMessage(
          response.status === 403
            ? 'Spotify Premium、再生許可、アプリの利用枠を確認してください。'
            : response.status === 404
              ? '再生デバイスが見つかりません。プレーヤーを再接続してください。'
              : response.status === 429
                ? 'Spotifyへのアクセスが集中しています。少し待ってから再生してください。'
                : 'Spotifyで再生を開始できませんでした。公式埋め込みをお試しください。',
        );
        return false;
      }
      setPlaybackMessage(null);
      return true;
    } catch {
      try {
        await player.pause();
      } catch {
        // Keep the visible playback state tied to SDK events.
      }
      setPlaybackMessage('Spotifyで再生を開始できません。認証とネットワークを確認してください。');
      return false;
    }
  }, [apiRequest, deviceId, sdkStatus]);

  const playTrack = useCallback(async (uri: string) => {
    if (!spotifyTrackUriPattern.test(uri)) {
      setPlaybackMessage('再生にはSpotifyの曲リンクを選択してください。');
      try {
        await playerRef.current?.pause();
      } catch {
        // Keep the visible playback state tied to SDK events.
      }
      return false;
    }
    return startPlayback({ uris: [uri] });
  }, [startPlayback]);

  const playAlbumTrack = useCallback(async (albumUri: string, trackUri: string) => {
    if (!spotifyAlbumUriPattern.test(albumUri) || !spotifyTrackUriPattern.test(trackUri)) {
      setPlaybackMessage('アルバムまたは曲のSpotifyリンクを確認してください。');
      try {
        await playerRef.current?.pause();
      } catch {
        // Keep the visible playback state tied to SDK events.
      }
      return false;
    }
    return startPlayback({ context_uri: albumUri, offset: { uri: trackUri } });
  }, [startPlayback]);

  const runPlayerCommand = useCallback(async (
    command: (player: SpotifyPlayer) => Promise<void>,
    action: string,
  ): Promise<boolean> => {
    const player = playerRef.current;
    if (!player) {
      setPlaybackMessage('Spotifyプレーヤーが接続されていません。');
      return false;
    }
    try {
      await command(player);
      setPlaybackMessage(null);
      return true;
    } catch {
      setPlaybackMessage(`Spotifyで${action}できませんでした。プレーヤーの状態を確認してください。`);
      return false;
    }
  }, []);

  const togglePlay = useCallback(
    () => runPlayerCommand((player) => player.togglePlay(), '再生状態を変更'),
    [runPlayerCommand],
  );
  const pause = useCallback(
    () => runPlayerCommand((player) => player.pause(), '一時停止'),
    [runPlayerCommand],
  );
  const stop = useCallback(
    () => runPlayerCommand(async (player) => {
      await player.pause();
      await player.seek(0);
    }, '停止'),
    [runPlayerCommand],
  );
  const previous = useCallback(
    () => runPlayerCommand((player) => player.previousTrack(), '前の曲へ移動'),
    [runPlayerCommand],
  );
  const next = useCallback(
    () => runPlayerCommand((player) => player.nextTrack(), '次の曲へ移動'),
    [runPlayerCommand],
  );
  const setVolume = useCallback(async (nextVolume: number) => {
    const normalized = Math.min(1, Math.max(0, nextVolume));
    volumeRef.current = normalized;
    setVolumeState(normalized);
    if (playerRef.current) {
      await runPlayerCommand((player) => player.setVolume(normalized), '音量を変更');
    }
  }, [runPlayerCommand]);

  const clearAlbumTracks = useCallback(() => {
    albumRequestIdRef.current += 1;
    setAlbumTracks([]);
    setAlbumTracksStatus('idle');
    setAlbumTracksMessage(null);
  }, []);

  return {
    clientIdConfigured: !!clientId,
    redirectUri,
    authStatus,
    authMessage,
    sdkStatus,
    sdkMessage,
    deviceId,
    playback,
    volume,
    playbackMessage,
    albumTracks,
    albumTracksStatus,
    albumTracksMessage,
    authFallbackUrl,
    connect,
    logout,
    loadAlbumTracks,
    clearAlbumTracks,
    playTrack,
    playAlbumTrack,
    togglePlay,
    pause,
    stop,
    previous,
    next,
    setVolume,
  };
}
