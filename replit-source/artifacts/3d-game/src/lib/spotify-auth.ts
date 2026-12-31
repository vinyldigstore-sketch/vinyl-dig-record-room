export const SPOTIFY_CALLBACK_PATH = '/spotify/callback';
export const SPOTIFY_SCOPES = [
  'streaming',
  'user-read-email',
  'user-read-private',
  'user-modify-playback-state',
] as const;

export const INVALID_REDIRECT_URI_MESSAGE =
  'このプレビューURLではRedirect URIを確定できません。ブラウザーで実際のReplitプレビューURLを開いてください';

export const SPOTIFY_POPUP_CALLBACK_MESSAGE =
  'vinyl-dig.spotify.oauth-callback.v1';
export const SPOTIFY_EMBED_CONTEXT_REQUEST_MESSAGE =
  'vinyl-dig.spotify.embed-context-request.v1';
export const SPOTIFY_EMBED_CONTEXT_RESPONSE_MESSAGE =
  'vinyl-dig.spotify.embed-context-response.v1';

const replitPreviewHostnamePattern = /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.replit\.dev$/i;
const replitProductionHostname = 'required-impeccable-operatingenvironment.replit.app';
const wordpressPublicOrigin = 'https://vinyldigstore.com';
const pendingAuthorizationKey = 'vinyl-dig.spotify.pkce.pending.v1';
const refreshTokenKey = 'vinyl-dig.spotify.pkce.refresh.v1';
const pendingAuthorizationMaxAgeMs = 10 * 60 * 1000;
const verifierPattern = /^[A-Za-z0-9_-]{43,128}$/;

export type PendingSpotifyAuthorization = {
  state: string;
  verifier: string;
  createdAt: number;
  returnUrl?: string | null;
};

export type SpotifyPopupCallbackMessage = {
  type: typeof SPOTIFY_POPUP_CALLBACK_MESSAGE;
  code: string | null;
  state: string | null;
  error: string | null;
};

export type SpotifyTokenResponse = {
  access_token: string;
  token_type: string;
  expires_in: number;
  refresh_token?: string;
  scope?: string;
};

export class SpotifyAuthError extends Error {
  readonly category: 'storage' | 'state' | 'cancelled' | 'token' | 'network' | 'response' | 'configuration';
  readonly providerCode: string | null;

  constructor(
    category: SpotifyAuthError['category'],
    message: string,
    providerCode: string | null = null,
  ) {
    super(message);
    this.name = 'SpotifyAuthError';
    this.category = category;
    this.providerCode = providerCode;
  }
}

function getSpotifyCallbackPath(basePath = import.meta.env?.BASE_URL ?? '/'): string {
  const normalizedBase = basePath.startsWith('/') ? basePath : `/${basePath}`;
  const directory = normalizedBase.endsWith('/') ? normalizedBase : `${normalizedBase}/`;
  return `${directory}spotify/callback`;
}

export function getSpotifyRedirectUri(
  origin = window.location.origin,
  basePath = import.meta.env?.BASE_URL ?? '/',
): string | null {
  try {
    const parsed = new URL(origin);
    const hostname = parsed.hostname.toLowerCase();
    const isAllowedHost =
      replitPreviewHostnamePattern.test(hostname) ||
      hostname === replitProductionHostname ||
      hostname === 'vinyldigstore-sketch.github.io';
    if (
      parsed.protocol !== 'https:' ||
      parsed.username ||
      parsed.password ||
      parsed.port ||
      !isAllowedHost
    ) return null;
    return new URL(getSpotifyCallbackPath(basePath), parsed.origin).toString();
  } catch {
    return null;
  }
}

export function isSpotifyEmbedded(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

function createEmbedRequestId(): string {
  const randomSuffix = Math.random().toString(36).slice(2) || '0';
  return `${Date.now()}-${randomSuffix}`;
}

export function normalizeSpotifyReturnUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const parsed = new URL(value);
    if (parsed.origin !== wordpressPublicOrigin) return null;
    for (const key of ['code', 'state', 'access_token', 'refresh_token', 'token']) {
      parsed.searchParams.delete(key);
    }
    return `${parsed.origin}${parsed.pathname || '/'}${parsed.search}`;
  } catch {
    return null;
  }
}

export async function getSpotifyEmbeddedReturnUrl(): Promise<string | null> {
  if (!isSpotifyEmbedded()) return null;
  const embeddedReturnUrl = new URLSearchParams(window.location.search)
    .get('wp_return_url');
  const fallback = normalizeSpotifyReturnUrl(embeddedReturnUrl) ??
    normalizeSpotifyReturnUrl(document.referrer) ??
    `${wordpressPublicOrigin}/`;
  const requestId = createEmbedRequestId();
  return new Promise((resolve) => {
    let settled = false;
    let timeoutId = 0;
    const finish = (returnUrl: string | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      window.removeEventListener('message', handleMessage);
      resolve(returnUrl);
    };
    const handleMessage = (event: MessageEvent<unknown>) => {
      if (event.origin !== wordpressPublicOrigin || event.source !== window.parent) return;
      if (!event.data || typeof event.data !== 'object') return;
      const message = event.data as { type?: unknown; requestId?: unknown; returnUrl?: unknown };
      if (
        message.type !== SPOTIFY_EMBED_CONTEXT_RESPONSE_MESSAGE ||
        message.requestId !== requestId
      ) return;
      finish(normalizeSpotifyReturnUrl(message.returnUrl) ?? fallback);
    };
    window.addEventListener('message', handleMessage);
    timeoutId = window.setTimeout(() => finish(fallback), 750);
    try {
      window.parent.postMessage({
        type: SPOTIFY_EMBED_CONTEXT_REQUEST_MESSAGE,
        requestId,
      }, wordpressPublicOrigin);
    } catch {
      finish(fallback);
    }
  });
}

export function isSpotifyPopupCallbackMessage(
  value: unknown,
): value is SpotifyPopupCallbackMessage {
  if (!value || typeof value !== 'object') return false;
  const message = value as Partial<SpotifyPopupCallbackMessage>;
  return message.type === SPOTIFY_POPUP_CALLBACK_MESSAGE &&
    (message.code === null || typeof message.code === 'string') &&
    (message.state === null || typeof message.state === 'string') &&
    (message.error === null || typeof message.error === 'string');
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return window.btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function randomBase64Url(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  window.crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
}

async function createCodeChallenge(verifier: string): Promise<string> {
  const encoded = new TextEncoder().encode(verifier);
  const digest = await window.crypto.subtle.digest('SHA-256', encoded);
  return toBase64Url(new Uint8Array(digest));
}

function savePendingAuthorization(pending: PendingSpotifyAuthorization): void {
  try {
    window.sessionStorage.setItem(pendingAuthorizationKey, JSON.stringify(pending));
  } catch {
    throw new SpotifyAuthError(
      'storage',
      'このブラウザーで認証情報を一時保存できません。プライベートブラウズ設定を確認してください。',
    );
  }
}

export function readPendingAuthorization(): PendingSpotifyAuthorization | null {
  try {
    const serialized = window.sessionStorage.getItem(pendingAuthorizationKey);
    if (!serialized) return null;
    const parsed: unknown = JSON.parse(serialized);
    if (!parsed || typeof parsed !== 'object') {
      clearPendingAuthorization();
      return null;
    }
    const candidate = parsed as Partial<PendingSpotifyAuthorization>;
    if (
      typeof candidate.state !== 'string' ||
      !verifierPattern.test(candidate.state) ||
      typeof candidate.verifier !== 'string' ||
      !verifierPattern.test(candidate.verifier) ||
      typeof candidate.createdAt !== 'number' ||
      !Number.isFinite(candidate.createdAt) ||
      candidate.createdAt > Date.now() + 60_000 ||
      Date.now() - candidate.createdAt > pendingAuthorizationMaxAgeMs
    ) {
      clearPendingAuthorization();
      return null;
    }
    return {
      state: candidate.state,
      verifier: candidate.verifier,
      createdAt: candidate.createdAt,
      returnUrl: normalizeSpotifyReturnUrl(candidate.returnUrl),
    };
  } catch {
    clearPendingAuthorization();
    return null;
  }
}

export function clearPendingAuthorization(): void {
  try {
    window.sessionStorage.removeItem(pendingAuthorizationKey);
  } catch {
    // Session storage can be unavailable in restrictive browser modes.
  }
}

export function readRefreshToken(): string | null {
  try {
    const token = window.sessionStorage.getItem(refreshTokenKey);
    if (!token?.trim()) {
      window.sessionStorage.removeItem(refreshTokenKey);
      return null;
    }
    return token.trim();
  } catch {
    return null;
  }
}

export function writeRefreshToken(token: string): void {
  if (!token.trim()) {
    throw new SpotifyAuthError('response', 'Spotifyの再接続が必要です。');
  }
  try {
    window.sessionStorage.setItem(refreshTokenKey, token.trim());
  } catch {
    throw new SpotifyAuthError(
      'storage',
      'ログイン状態をこのタブに保存できません。ブラウザーの保存設定を確認してください。',
    );
  }
}

export function clearSpotifyTokens(): void {
  try {
    window.sessionStorage.removeItem(refreshTokenKey);
    window.sessionStorage.removeItem(pendingAuthorizationKey);
  } catch {
    // Logging out must still clear in-memory state when storage is unavailable.
  }
}

export async function createSpotifyAuthorizationUrl(
  clientId: string,
  options: { returnUrl?: string | null } = {},
): Promise<string> {
  const normalizedClientId = clientId.trim();
  if (!normalizedClientId) {
    throw new SpotifyAuthError('configuration', 'Spotify Client IDが設定されていません。');
  }
  const redirectUri = getSpotifyRedirectUri();
  if (!redirectUri) {
    throw new SpotifyAuthError('configuration', INVALID_REDIRECT_URI_MESSAGE);
  }
  if (!window.crypto?.getRandomValues || !window.crypto?.subtle) {
    throw new SpotifyAuthError(
      'response',
      'このブラウザーでは安全なPKCE認証を利用できません。',
    );
  }

  const pending: PendingSpotifyAuthorization = {
    state: randomBase64Url(32),
    verifier: randomBase64Url(32),
    createdAt: Date.now(),
    returnUrl: normalizeSpotifyReturnUrl(options.returnUrl),
  };
  savePendingAuthorization(pending);

  let challenge: string;
  try {
    challenge = await createCodeChallenge(pending.verifier);
  } catch {
    clearPendingAuthorization();
    throw new SpotifyAuthError('response', 'PKCE認証の準備に失敗しました。');
  }

  const authorizeUrl = new URL('https://accounts.spotify.com/authorize');
  authorizeUrl.search = new URLSearchParams({
    client_id: normalizedClientId,
    response_type: 'code',
    redirect_uri: redirectUri,
    state: pending.state,
    code_challenge_method: 'S256',
    code_challenge: challenge,
    scope: SPOTIFY_SCOPES.join(' '),
  }).toString();
  return authorizeUrl.toString();
}

async function requestToken(
  params: URLSearchParams,
): Promise<SpotifyTokenResponse> {
  if (!params.get('client_id')?.trim()) {
    throw new SpotifyAuthError('configuration', 'Spotify Client IDが設定されていません。');
  }
  if (
    params.get('grant_type') === 'authorization_code' &&
    (!params.get('code')?.trim() ||
      !params.get('redirect_uri')?.trim() ||
      !params.get('code_verifier')?.trim())
  ) {
    throw new SpotifyAuthError('configuration', 'Spotify認証に必要な情報が不足しています。再接続してください。');
  }
  if (
    params.get('grant_type') === 'refresh_token' &&
    !params.get('refresh_token')?.trim()
  ) {
    throw new SpotifyAuthError('configuration', 'Spotifyの再接続が必要です。');
  }

  let response: Response;
  try {
    response = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params,
      credentials: 'omit',
    });
  } catch {
    throw new SpotifyAuthError('network', 'Spotify認証サーバーに接続できませんでした。');
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new SpotifyAuthError('response', 'Spotify認証サーバーから応答を確認できませんでした。');
  }

  if (!response.ok || !payload || typeof payload !== 'object') {
    const errorCode = typeof (payload as { error?: unknown } | null)?.error === 'string'
      ? (payload as { error: string }).error
      : '';
    throw new SpotifyAuthError(
      'token',
      errorCode === 'invalid_grant'
        ? 'Spotifyの認証情報が期限切れか無効です。再接続してください。'
        : errorCode === 'invalid_client'
          ? 'Spotify Client IDまたはRedirect URIの設定を確認してください。'
          : 'Spotifyの認証に失敗しました。設定とアクセス許可を確認してください。',
      errorCode || null,
    );
  }

  const candidate = payload as Partial<SpotifyTokenResponse>;
  if (
    typeof candidate.access_token !== 'string' ||
    !candidate.access_token.trim() ||
    typeof candidate.token_type !== 'string' ||
    candidate.token_type.toLowerCase() !== 'bearer' ||
    typeof candidate.expires_in !== 'number' ||
    !Number.isFinite(candidate.expires_in) ||
    candidate.expires_in <= 0 ||
    (candidate.refresh_token !== undefined &&
      (typeof candidate.refresh_token !== 'string' || !candidate.refresh_token.trim()))
  ) {
    throw new SpotifyAuthError('response', 'Spotify認証の応答形式を確認できませんでした。');
  }
  return candidate as SpotifyTokenResponse;
}

export function exchangeSpotifyAuthorizationCode(options: {
  clientId: string;
  code: string;
  redirectUri: string;
  verifier: string;
}): Promise<SpotifyTokenResponse> {
  const expectedRedirectUri = getSpotifyRedirectUri();
  if (!expectedRedirectUri || options.redirectUri !== expectedRedirectUri) {
    throw new SpotifyAuthError('configuration', INVALID_REDIRECT_URI_MESSAGE);
  }
  return requestToken(new URLSearchParams({
    client_id: options.clientId.trim(),
    grant_type: 'authorization_code',
    code: options.code,
    redirect_uri: options.redirectUri,
    code_verifier: options.verifier,
  }));
}

export function refreshSpotifyAccessToken(options: {
  clientId: string;
  refreshToken: string;
}): Promise<SpotifyTokenResponse> {
  return requestToken(new URLSearchParams({
    client_id: options.clientId.trim(),
    grant_type: 'refresh_token',
    refresh_token: options.refreshToken,
  }));
}

export function isInvalidGrant(error: unknown): error is SpotifyAuthError {
  return error instanceof SpotifyAuthError && error.providerCode === 'invalid_grant';
}

export function isSpotifyCallbackUrl(
  url: URL,
  basePath = import.meta.env?.BASE_URL ?? '/',
): boolean {
  return url.pathname === getSpotifyCallbackPath(basePath);
}
