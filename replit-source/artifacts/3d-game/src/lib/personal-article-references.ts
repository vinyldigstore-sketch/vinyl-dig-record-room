export type PersonalArticleReference = Readonly<{
  articleUrl: string;
  articleSlug: string;
}>;

const storageKey = 'vinyl-dig.record-room.personal-article-references.v1';
const allowedHosts = new Set(['vinyldigstore.com', 'www.vinyldigstore.com']);

function parseReference(value: unknown): PersonalArticleReference | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value.trim());
    if (
      url.protocol !== 'https:' ||
      !allowedHosts.has(url.hostname.toLowerCase()) ||
      url.username ||
      url.password ||
      url.port ||
      url.search ||
      url.hash
    ) return null;
    const articleSlug = url.pathname.split('/').filter(Boolean).at(-1);
    if (!articleSlug || articleSlug.length > 200) return null;
    return { articleUrl: url.toString(), articleSlug };
  } catch {
    return null;
  }
}

function readAll(): Record<string, PersonalArticleReference> {
  if (typeof window === 'undefined') return {};
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(storageKey) ?? '{}');
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    const references: Record<string, PersonalArticleReference> = {};
    for (const [recordId, raw] of Object.entries(value)) {
      const reference = raw && typeof raw === 'object'
        ? parseReference((raw as { articleUrl?: unknown }).articleUrl)
        : null;
      if (recordId && reference) references[recordId] = reference;
    }
    return references;
  } catch {
    return {};
  }
}

export function readPersonalArticleReference(recordId: string): PersonalArticleReference | null {
  return readAll()[recordId] ?? null;
}

export function readPersonalArticleReferences(): Record<string, PersonalArticleReference> {
  return readAll();
}

export function savePersonalArticleReference(
  recordId: string,
  articleUrl: string,
): PersonalArticleReference | null {
  if (!recordId) return null;
  const reference = parseReference(articleUrl);
  if (!reference || typeof window === 'undefined') return null;
  try {
    window.localStorage.setItem(
      storageKey,
      JSON.stringify({ ...readAll(), [recordId]: reference }),
    );
    return reference;
  } catch {
    return null;
  }
}
