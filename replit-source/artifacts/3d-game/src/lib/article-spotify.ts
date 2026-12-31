import {
  parseMusicServiceLink,
  type MusicServiceLink,
} from './music-service-links';

export type ArticleSpotifyCandidate = MusicServiceLink & {
  spotifyEntityType: 'track' | 'album' | 'playlist';
};

export type ArticleSpotifyReference = Readonly<{
  recordId: string;
  articleUrl: string | null | undefined;
  articleSlug: string | null | undefined;
}>;

export type ArticleSpotifyFetchResult = Readonly<{
  status: 'unavailable' | 'error' | 'empty' | 'unparsed' | 'success';
  candidates: ArticleSpotifyCandidate[];
  duplicateCount: number;
  spotifyReferenceDetected: boolean;
  message: string | null;
}>;

const WORDPRESS_ORIGIN = 'https://vinyldigstore.com';
const ALLOWED_ARTICLE_HOSTS = new Set(['vinyldigstore.com', 'www.vinyldigstore.com']);
const MAX_RESPONSE_BYTES = 1_000_000;
const REQUEST_TIMEOUT_MS = 10_000;

type WordPressPost = {
  slug?: unknown;
  content?: { rendered?: unknown };
};

function validateArticleReference(articleUrl: string | null | undefined, articleSlug: string | null | undefined): string | null {
  if (!articleUrl || !articleSlug || articleSlug !== articleSlug.trim() || articleSlug.length > 200) return null;

  try {
    const parsed = new URL(articleUrl);
    if (
      parsed.protocol !== 'https:' ||
      !ALLOWED_ARTICLE_HOSTS.has(parsed.hostname.toLowerCase()) ||
      parsed.username ||
      parsed.password ||
      (parsed.port && parsed.port !== '443')
    ) return null;
  } catch {
    return null;
  }

  return articleSlug;
}

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&amp;/gi, '&')
    .replace(/&#0*38;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*34;/gi, '"')
    .replace(/&#0*39;/gi, "'")
    .replace(/&apos;/gi, "'");
}

function normalizeCandidate(raw: string): ArticleSpotifyCandidate | null {
  const cleaned = decodeHtmlEntities(raw.trim()).replace(/[),.;\]}]+$/g, '');
  const parsed = parseMusicServiceLink('spotify', cleaned, '');
  if (!parsed.ok || !parsed.link.spotifyEntityType) return null;

  return {
    ...parsed.link,
    spotifyEntityType: parsed.link.spotifyEntityType,
  };
}

export function extractSpotifyCandidateAudit(html: string): {
  candidates: ArticleSpotifyCandidate[];
  duplicateCount: number;
  spotifyReferenceDetected: boolean;
} {
  const spotifyReferenceDetected =
    /spotify(?:\.com|:)/i.test(html);
  const rawCandidates: string[] = [];
  const iframePattern = /<iframe\b[^>]*\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
  for (const match of html.matchAll(iframePattern)) {
    const value = match[1] ?? match[2] ?? match[3];
    if (value) rawCandidates.push(value);
  }

  const iframeSpotifyCandidates = rawCandidates
    .map(normalizeCandidate)
    .filter((candidate): candidate is ArticleSpotifyCandidate => candidate !== null);
  if (iframeSpotifyCandidates.length === 0) {
    rawCandidates.length = 0;
    const attributePattern = /\b(?:src|href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
    for (const match of html.matchAll(attributePattern)) {
      const value = match[1] ?? match[2] ?? match[3];
      if (value) rawCandidates.push(value);
    }
    const visibleText = html
      .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<[^>]*>/g, ' ');
    const urlPattern = /https?:\/\/[^\s"'<>]+/gi;
    for (const match of visibleText.matchAll(urlPattern)) rawCandidates.push(match[0]);
  }

  const counts = new Map<string, { candidate: ArticleSpotifyCandidate; count: number }>();
  for (const raw of rawCandidates) {
    const candidate = normalizeCandidate(raw);
    if (!candidate) continue;
    const current = counts.get(candidate.shareUrl);
    counts.set(candidate.shareUrl, {
      candidate,
      count: (current?.count ?? 0) + 1,
    });
  }

  return {
    candidates: [...counts.values()].map(({ candidate }) => candidate),
    duplicateCount: [...counts.values()].reduce((total, value) => total + Math.max(0, value.count - 1), 0),
    spotifyReferenceDetected,
  };
}

export function extractSpotifyCandidates(html: string): ArticleSpotifyCandidate[] {
  return extractSpotifyCandidateAudit(html).candidates;
}

function splitIntoChunks<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
}

/**
 * Fetches the published articles for a user's collection in small REST batches.
 * The endpoint and accepted hosts remain fixed to the public VINYL DIG site.
 */
export async function fetchArticleSpotifyCandidatesForRecords(
  references: ArticleSpotifyReference[],
  signal?: AbortSignal,
): Promise<Record<string, ArticleSpotifyFetchResult>> {
  const results: Record<string, ArticleSpotifyFetchResult> = {};
  const validReferences = new Map<string, ArticleSpotifyReference[]>();

  for (const reference of references) {
    const slug = validateArticleReference(reference.articleUrl, reference.articleSlug);
    if (!slug) {
      results[reference.recordId] = {
        status: 'unavailable',
        candidates: [],
        duplicateCount: 0,
        spotifyReferenceDetected: false,
        message: null,
      };
      continue;
    }
    const group = validReferences.get(slug) ?? [];
    group.push(reference);
    validReferences.set(slug, group);
  }

  const entries = [...validReferences.entries()];
  const chunks = splitIntoChunks(entries, 8);
  for (const [chunkIndex, chunk] of chunks.entries()) {
    if (signal?.aborted) break;
    if (chunkIndex > 0) {
      await new Promise<void>((resolve) => window.setTimeout(resolve, 180));
    }
    const slugs = chunk.map(([slug]) => slug);
    try {
      const controller = new AbortController();
      const abortFromCaller = () => controller.abort();
      if (signal?.aborted) controller.abort();
      else signal?.addEventListener('abort', abortFromCaller, { once: true });
      const timeoutId = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
      try {
        const endpoint = new URL('/wp-json/wp/v2/posts', WORDPRESS_ORIGIN);
        for (const slug of slugs) endpoint.searchParams.append('slug[]', slug);
        endpoint.searchParams.set('_fields', 'slug,content');
        const response = await fetch(endpoint, {
          method: 'GET',
          credentials: 'omit',
          redirect: 'follow',
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        });
        if (new URL(response.url).origin !== WORDPRESS_ORIGIN) {
          throw new Error('article-redirect-not-allowed');
        }
        if (!response.ok || !response.headers.get('content-type')?.toLowerCase().includes('application/json')) {
          throw new Error('article-response-unavailable');
        }
        const body = await readBoundedBody(response);
        let payload: unknown;
        try {
          payload = JSON.parse(body);
        } catch {
          throw new Error('article-response-invalid');
        }
        if (!Array.isArray(payload)) throw new Error('article-response-invalid');

        for (const slug of slugs) {
          const post = payload.find((item): item is WordPressPost =>
            !!item && typeof item === 'object' && (item as WordPressPost).slug === slug,
          );
          const html = post?.content && typeof post.content === 'object' &&
            typeof post.content.rendered === 'string'
            ? post.content.rendered
            : null;
          const result: ArticleSpotifyFetchResult = html === null
            ? { status: 'error', candidates: [], duplicateCount: 0, spotifyReferenceDetected: false, message: 'WordPress記事を確認できませんでした。' }
            : (() => {
                const audit = extractSpotifyCandidateAudit(html);
                const status = audit.candidates.length > 0
                  ? 'success'
                  : audit.spotifyReferenceDetected ? 'unparsed' : 'empty';
                return {
                  status,
                  candidates: audit.candidates,
                  duplicateCount: audit.duplicateCount,
                  spotifyReferenceDetected: audit.spotifyReferenceDetected,
                  message: null,
                };
              })();
          for (const reference of validReferences.get(slug) ?? []) {
            results[reference.recordId] = result;
          }
        }
      } finally {
        window.clearTimeout(timeoutId);
        signal?.removeEventListener('abort', abortFromCaller);
      }
    } catch {
      for (const slug of slugs) {
        for (const reference of validReferences.get(slug) ?? []) {
          results[reference.recordId] = {
            status: 'error',
            candidates: [],
            duplicateCount: 0,
            spotifyReferenceDetected: false,
            message: 'WordPress記事を取得できませんでした。時間をおいて再試行してください。',
          };
        }
      }
    }
  }

  return results;
}

async function readBoundedBody(response: Response): Promise<string> {
  const contentLength = Number(response.headers.get('content-length'));
  if (Number.isFinite(contentLength) && contentLength > MAX_RESPONSE_BYTES) {
    throw new Error('article-response-too-large');
  }

  if (!response.body) {
    const text = await response.text();
    if (new TextEncoder().encode(text).byteLength > MAX_RESPONSE_BYTES) {
      throw new Error('article-response-too-large');
    }
    return text;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        throw new Error('article-response-too-large');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

export async function fetchArticleSpotifyCandidates(
  articleUrl: string | null | undefined,
  articleSlug: string | null | undefined,
  signal?: AbortSignal,
): Promise<ArticleSpotifyCandidate[]> {
  const slug = validateArticleReference(articleUrl, articleSlug);
  if (!slug) throw new Error('article-reference-not-allowed');

  const controller = new AbortController();
  const abortFromCaller = () => controller.abort();
  if (signal?.aborted) controller.abort();
  else signal?.addEventListener('abort', abortFromCaller, { once: true });
  const timeoutId = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const endpoint = new URL('/wp-json/wp/v2/posts', WORDPRESS_ORIGIN);
    endpoint.searchParams.set('slug', slug);
    endpoint.searchParams.set('_fields', 'slug,content');

    const response = await fetch(endpoint, {
      method: 'GET',
      credentials: 'omit',
      redirect: 'follow',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });

    if (new URL(response.url).origin !== WORDPRESS_ORIGIN) {
      throw new Error('article-redirect-not-allowed');
    }
    if (!response.ok || !response.headers.get('content-type')?.toLowerCase().includes('application/json')) {
      throw new Error('article-response-unavailable');
    }

    const body = await readBoundedBody(response);
    let payload: unknown;
    try {
      payload = JSON.parse(body);
    } catch {
      throw new Error('article-response-invalid');
    }
    if (!Array.isArray(payload)) throw new Error('article-response-invalid');

    const post = payload.find((item): item is WordPressPost =>
      !!item && typeof item === 'object' && (item as WordPressPost).slug === slug,
    );
    const html = post?.content && typeof post.content === 'object' &&
      typeof post.content.rendered === 'string'
      ? post.content.rendered
      : null;
    if (html === null) throw new Error('article-not-found');

    return extractSpotifyCandidates(html);
  } finally {
    window.clearTimeout(timeoutId);
    signal?.removeEventListener('abort', abortFromCaller);
  }
}

export function parseArticleSpotifyCandidate(shareUrl: string): ArticleSpotifyCandidate | null {
  return normalizeCandidate(shareUrl);
}

export const articleSpotifyCacheKey = 'vinyl-dig.record-room.article-spotify.v1';
export const articleSpotifyCacheKeyV2 = 'vinyl-dig.record-room.article-spotify.v2';
export const articleSpotifyCacheKeyV3 = 'vinyl-dig.record-room.article-spotify.v3';
export const articleSpotifyCacheKeyV4 = 'vinyl-dig.record-room.article-spotify.v4';
export const articleSpotifyCacheKeyV5 = 'vinyl-dig.record-room.article-spotify.v5';
export const articleSpotifyCacheMaxAgeMs = 6 * 60 * 60 * 1000;
