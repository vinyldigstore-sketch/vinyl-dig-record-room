import type { Album } from '../data/albums';
import { getRecordDetailMetadata } from '../data/record-detail-catalog';
import './RecordDetailHeader.css';

type RecordDetailHeaderProps = {
  album: Album;
};

function hasReleaseYear(value: string): boolean {
  return /^\d{4}$/.test(value.trim());
}

export default function RecordDetailHeader({ album }: RecordDetailHeaderProps) {
  const metadata = getRecordDetailMetadata(album.artist, album.title);
  const genre = album.genre?.trim() || null;
  const year = hasReleaseYear(album.year)
    ? album.year.trim()
    : metadata?.year ?? null;
  const description = metadata?.description ??
    (album.source === 'demo' && album.note.trim() ? album.note.trim() : null);
  const articleUrl = album.articleUrl?.trim() || null;

  return (
    <section
      className="record-detail-header"
      aria-label={`${album.artist} — ${album.title}`}
      data-testid="record-detail-header"
    >
      <div
        className="record-detail-cover"
        style={{ background: `linear-gradient(145deg, ${album.color}, ${album.accent})` }}
        data-testid="record-detail-cover"
      >
        {album.coverImageUrl ? (
          <img
            src={album.coverImageUrl}
            alt={`${album.artist} — ${album.title}`}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={(event) => {
              event.currentTarget.style.display = 'none';
            }}
          />
        ) : (
          <span className="record-detail-cover-mark" aria-hidden="true" />
        )}
      </div>
      <div className="record-detail-copy">
        <p className="record-detail-label" data-testid="record-detail-label">
          {genre || 'ジャンル未登録'}
        </p>
        <h2 className="record-detail-title" data-testid="record-detail-title">
          {album.title}
        </h2>
        <p className="record-detail-artist" data-testid="record-detail-artist">
          {album.artist}
        </p>
        <p
          className={`record-detail-description${description ? '' : ' is-unregistered'}`}
          data-testid="record-detail-description"
        >
          {description || '紹介文は未登録です。'}
        </p>
        <div className="record-detail-meta" data-testid="record-detail-meta">
          <span className={metadata?.rarity ? 'record-detail-rarity' : 'is-unregistered'}>
            {metadata?.rarity || 'レアリティ未登録'}
          </span>
          <span className={year ? '' : 'is-unregistered'}>{year || '年未登録'}</span>
        </div>
        {articleUrl && (
          <a
            className="record-detail-article-link"
            href={articleUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="record-detail-article"
          >
            専用記事を読む ↗
          </a>
        )}
        {!articleUrl && (
          <span className="record-detail-article-link is-unregistered" data-testid="record-detail-article-unavailable">
            記事リンク未登録
          </span>
        )}
      </div>
    </section>
  );
}
