export const EXPECTED_SUPABASE_PROJECT_REF = 'jogisbfsyjeqxduaebhy';

export type HandoffFragmentResult =
  | Readonly<{ status: 'token'; tokenHash: string }>
  | Readonly<{ status: 'missing' }>
  | Readonly<{ status: 'invalid' }>;

type HandoffLocation = Pick<Location, 'hash' | 'pathname'>;
type HandoffHistory = Pick<History, 'replaceState'>;

export type MagicLinkVerifier = {
  auth: {
    verifyOtp: (input: {
      token_hash: string;
      type: 'magiclink';
    }) => Promise<{
      data?: { session?: unknown };
      error?: unknown;
    }>;
  };
};

export type SupabaseProjectStatus = 'match' | 'mismatch' | 'unavailable';

export function isHandoffCallbackPath(pathname: string, baseUrl: string): boolean {
  const basePath = `/${baseUrl.split('/').filter(Boolean).join('/')}`.replace(/\/+$/, '');
  const expectedPath = `${basePath}/auth/handoff`.replace(/^\/\//, '/');
  const normalizedPath = pathname.replace(/\/+$/, '') || '/';
  return normalizedPath === expectedPath;
}

export function captureHandoffTokenHash(
  location: HandoffLocation,
  history: HandoffHistory,
): HandoffFragmentResult {
  const rawFragment = location.hash;

  // Clear the fragment synchronously before parsing further or importing auth code.
  history.replaceState(null, '', location.pathname);

  if (!rawFragment || rawFragment === '#') return { status: 'missing' };

  let params: URLSearchParams;
  try {
    params = new URLSearchParams(rawFragment.slice(1));
  } catch {
    return { status: 'invalid' };
  }

  const entries = [...params.entries()];
  const values = params.getAll('token_hash');
  if (
    entries.length !== 1 ||
    entries[0]?.[0] !== 'token_hash' ||
    values.length !== 1
  ) {
    return { status: 'invalid' };
  }

  const tokenHash = values[0]?.trim() ?? '';
  if (!tokenHash || tokenHash.length > 2048 || /[\u0000-\u0020\u007f]/.test(tokenHash)) {
    return { status: 'invalid' };
  }

  return { status: 'token', tokenHash };
}

export function isExpectedSupabaseProjectUrl(value: string | undefined): boolean {
  if (!value) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' &&
      url.hostname === `${EXPECTED_SUPABASE_PROJECT_REF}.supabase.co` &&
      !url.username &&
      !url.password &&
      !url.port &&
      (url.pathname === '' || url.pathname === '/') &&
      !url.search &&
      !url.hash;
  } catch {
    return false;
  }
}

export function getSupabaseProjectStatus(value: string | undefined): SupabaseProjectStatus {
  if (!value) return 'unavailable';
  return isExpectedSupabaseProjectUrl(value) ? 'match' : 'mismatch';
}

export function isCurrentSupabaseProjectMatch(): boolean {
  return getSupabaseProjectStatus(import.meta.env.VITE_SUPABASE_URL) === 'match';
}

export async function verifyMagicLinkToken(
  client: MagicLinkVerifier,
  projectMatches: boolean,
  tokenHash: string,
): Promise<'success' | 'project_mismatch' | 'invalid'> {
  if (!projectMatches) return 'project_mismatch';
  if (!tokenHash || tokenHash.length > 2048 || /[\u0000-\u0020\u007f]/.test(tokenHash)) {
    return 'invalid';
  }

  try {
    const { data, error } = await client.auth.verifyOtp({
      token_hash: tokenHash,
      type: 'magiclink',
    });
    return !error && data?.session ? 'success' : 'invalid';
  } catch {
    return 'invalid';
  }
}
