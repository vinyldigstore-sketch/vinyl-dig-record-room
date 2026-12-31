import type { Album } from '../data/albums';
import {
  knownArticleMappings,
  type KnownArticleMapping,
} from '../data/known-article-mappings';

export type ArticleMappingReviewStatus =
  | 'already_linked'
  | 'update_candidate'
  | 'duplicate'
  | 'not_found'
  | 'personal_record'
  | 'reference_conflict';

export type ArticleMappingReviewRow = Readonly<{
  article: KnownArticleMapping;
  status: ArticleMappingReviewStatus;
  matchedRecord: Album | null;
  matchingRecords: readonly Album[];
  matchingRecordCount: number;
  conflictingReferenceCount: number;
}>;

export type ArticleMappingReview = Readonly<{
  rows: ArticleMappingReviewRow[];
  readyForReview: boolean;
  alreadyLinked: number;
  updateCandidates: number;
  unresolved: number;
  duplicates: number;
}>;

export function normalizeExactCatalogName(value: string): string {
  return value
    .normalize('NFKC')
    .replace(/[‘’`]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase();
}

function normalizedUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || !['vinyldigstore.com', 'www.vinyldigstore.com'].includes(url.hostname)) {
      return null;
    }
    url.hostname = 'vinyldigstore.com';
    url.search = '';
    url.hash = '';
    url.pathname = `${url.pathname.replace(/\/+$/, '')}/`;
    return url.toString();
  } catch {
    return null;
  }
}

function sameArticleReference(album: Album, article: KnownArticleMapping): boolean {
  return album.articleSlug === article.articleSlug &&
    normalizedUrl(album.articleUrl) === normalizedUrl(article.articleUrl);
}

export function reviewCollectionArticleMappings(albums: readonly Album[]): ArticleMappingReview {
  const rows = knownArticleMappings.map((article): ArticleMappingReviewRow => {
    const matchingRecords = albums.filter((album) =>
      normalizeExactCatalogName(album.artist) === normalizeExactCatalogName(article.artist) &&
      normalizeExactCatalogName(album.title) === normalizeExactCatalogName(article.album),
    );
    const conflictingReferenceCount = albums.filter((album) =>
      (album.articleSlug === article.articleSlug ||
        normalizedUrl(album.articleUrl) === normalizedUrl(article.articleUrl)) &&
      !matchingRecords.some((match) => match.id === album.id),
    ).length;

    if (matchingRecords.length > 1) {
      return {
        article,
        status: 'duplicate',
        matchedRecord: null,
        matchingRecords,
        matchingRecordCount: matchingRecords.length,
        conflictingReferenceCount,
      };
    }
    if (matchingRecords.length === 0) {
      return {
        article,
        status: conflictingReferenceCount > 0 ? 'reference_conflict' : 'not_found',
        matchedRecord: null,
        matchingRecords,
        matchingRecordCount: 0,
        conflictingReferenceCount,
      };
    }

    const matchedRecord = matchingRecords[0];
    if (matchedRecord.collectionRecordKind !== 'shared') {
      return {
        article,
        status: 'personal_record',
        matchedRecord,
        matchingRecords,
        matchingRecordCount: 1,
        conflictingReferenceCount,
      };
    }

    return {
      article,
      status: sameArticleReference(matchedRecord, article) ? 'already_linked' : 'update_candidate',
      matchedRecord,
      matchingRecords,
      matchingRecordCount: 1,
      conflictingReferenceCount,
    };
  });

  const writableRows = rows.filter((row) =>
    row.status === 'already_linked' || row.status === 'update_candidate',
  );
  const distinctRecordIds = new Set(writableRows.map((row) => row.matchedRecord?.id).filter(Boolean));
  const readyForReview = rows.length === knownArticleMappings.length &&
    writableRows.length === knownArticleMappings.length &&
    distinctRecordIds.size === knownArticleMappings.length;

  return {
    rows,
    readyForReview,
    alreadyLinked: rows.filter((row) => row.status === 'already_linked').length,
    updateCandidates: rows.filter((row) => row.status === 'update_candidate').length,
    unresolved: rows.filter((row) =>
      row.status === 'not_found' || row.status === 'personal_record' || row.status === 'reference_conflict',
    ).length,
    duplicates: rows.filter((row) => row.status === 'duplicate').length,
  };
}
