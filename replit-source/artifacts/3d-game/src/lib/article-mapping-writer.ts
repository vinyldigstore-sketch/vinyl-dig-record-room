import { supabaseClient } from './supabase';
import { normalizeExactCatalogName } from './collection-article-reconciliation';

export type ArticleMappingWriteProposal = Readonly<{
  recordId: string;
  artist: string;
  album: string;
  articleSlug: string;
  articleUrl: string;
  expectedArticleSlug: string | null;
  expectedArticleUrl: string | null;
}>;

export type ArticleMappingWriteResult = Readonly<{
  status:
    | 'session_missing'
    | 'preflight_failed'
    | 'write_denied'
    | 'write_failed'
    | 'partial'
    | 'success'
    | 'verification_failed';
  verifiedBefore: number;
  changedRows: number;
  verifiedAfter: number;
  message: string;
}>;

type ExistingRecord = {
  id: string;
  artist: string;
  album: string;
  article_slug: string | null;
  article_url: string | null;
  is_published: boolean;
};

function isExistingRecord(value: unknown): value is ExistingRecord {
  if (!value || typeof value !== 'object') return false;
  const row = value as Record<string, unknown>;
  return typeof row.id === 'string' &&
    typeof row.artist === 'string' &&
    typeof row.album === 'string' &&
    (typeof row.article_slug === 'string' || row.article_slug === null) &&
    (typeof row.article_url === 'string' || row.article_url === null) &&
    typeof row.is_published === 'boolean';
}

function expectedCurrentValuesMatch(record: ExistingRecord, proposal: ArticleMappingWriteProposal): boolean {
  return record.article_slug === proposal.expectedArticleSlug &&
    record.article_url === proposal.expectedArticleUrl;
}

function recordIdentityMatches(record: ExistingRecord, proposal: ArticleMappingWriteProposal): boolean {
  return record.is_published &&
    normalizeExactCatalogName(record.artist) === normalizeExactCatalogName(proposal.artist) &&
    normalizeExactCatalogName(record.album) === normalizeExactCatalogName(proposal.album);
}

export async function updateArticleMappingsForSession(
  expectedUserId: string,
  proposals: readonly ArticleMappingWriteProposal[],
): Promise<ArticleMappingWriteResult> {
  const client = supabaseClient;
  if (!client || !expectedUserId) {
    return {
      status: 'session_missing',
      verifiedBefore: 0,
      changedRows: 0,
      verifiedAfter: 0,
      message: 'ログインセッションを確認できません。更新は行っていません。',
    };
  }

  const recordIds = proposals.map((proposal) => proposal.recordId);
  if (
    proposals.length !== 18 ||
    recordIds.some((id) => !id) ||
    new Set(recordIds).size !== proposals.length
  ) {
    return {
      status: 'preflight_failed',
      verifiedBefore: 0,
      changedRows: 0,
      verifiedAfter: 0,
      message: '18件すべてを別々の共有レコードとして確認できません。更新は行っていません。',
    };
  }

  const { data: sessionData, error: sessionError } = await client.auth.getSession();
  if (sessionError || !sessionData.session || sessionData.session.user.id !== expectedUserId) {
    return {
      status: 'session_missing',
      verifiedBefore: 0,
      changedRows: 0,
      verifiedAfter: 0,
      message: 'ログインセッションが切れたか変更されています。更新は行っていません。',
    };
  }

  const { data: links, error: linksError } = await client
    .from('user_records')
    .select('record_id')
    .eq('user_id', sessionData.session.user.id)
    .in('record_id', recordIds);
  if (
    linksError ||
    !Array.isArray(links) ||
    new Set(links.map((link) => link.record_id)).size !== recordIds.length
  ) {
    return {
      status: 'preflight_failed',
      verifiedBefore: 0,
      changedRows: 0,
      verifiedAfter: 0,
      message: '現在のユーザーが所有する18件の共有レコードを確認できません。更新は行っていません。',
    };
  }

  const { data: records, error: recordsError } = await client
    .from('records')
    .select('id, artist, album, article_slug, article_url, is_published')
    .in('id', recordIds)
    .eq('is_published', true);

  if (
    recordsError ||
    !Array.isArray(records) ||
    !records.every(isExistingRecord) ||
    records.length !== proposals.length
  ) {
    return {
      status: 'preflight_failed',
      verifiedBefore: 0,
      changedRows: 0,
      verifiedAfter: 0,
      message: '公開済みレコード18件を再確認できません。更新は行っていません。',
    };
  }

  const recordById = new Map((records as ExistingRecord[]).map((record) => [record.id, record]));
  const preflightPassed = proposals.every((proposal) => {
    const current = recordById.get(proposal.recordId);
    return !!current &&
      recordIdentityMatches(current, proposal) &&
      expectedCurrentValuesMatch(current, proposal);
  });
  if (!preflightPassed) {
    return {
      status: 'preflight_failed',
      verifiedBefore: 0,
      changedRows: 0,
      verifiedAfter: 0,
      message: '確認後にレコード情報が変わったか、完全一致を再確認できません。更新は行っていません。',
    };
  }

  let changedRows = 0;
  for (const proposal of proposals) {
    const current = recordById.get(proposal.recordId);
    if (
      current?.article_slug === proposal.articleSlug &&
      current.article_url === proposal.articleUrl
    ) continue;

    const { data, error } = await client
      .from('records')
      .update({
        article_slug: proposal.articleSlug,
        article_url: proposal.articleUrl,
      })
      .eq('id', proposal.recordId)
      .eq('is_published', true)
      .select('id, article_slug, article_url');

    if (error) {
      return {
        status: changedRows > 0 ? 'partial' : 'write_failed',
        verifiedBefore: proposals.length,
        changedRows,
        verifiedAfter: 0,
        message: changedRows > 0
          ? '更新が途中で停止しました。一部のみ変更された可能性があります。再読み込みして状態を確認してください。'
          : 'Supabaseが記事参照の更新を拒否しました。権限設定は変更していません。',
      };
    }
    if (!Array.isArray(data) || data.length !== 1) {
      return {
        status: changedRows > 0 ? 'partial' : 'write_denied',
        verifiedBefore: proposals.length,
        changedRows,
        verifiedAfter: 0,
        message: changedRows > 0
          ? '更新が途中で停止しました。一部のみ変更された可能性があります。再読み込みして状態を確認してください。'
          : '更新権限を確認できませんでした。RLSは変更せず、更新を停止しました。',
      };
    }
    changedRows += 1;
  }

  const { data: verified, error: verificationError } = await client
    .from('records')
    .select('id, article_slug, article_url')
    .in('id', recordIds);
  const verifiedIds = new Set(
    (Array.isArray(verified) ? verified : [])
      .filter((row) => !!row && typeof row === 'object')
      .filter((row) => {
        const proposal = proposals.find((item) => item.recordId === (row as { id?: unknown }).id);
        return !!proposal &&
          (row as { article_slug?: unknown }).article_slug === proposal.articleSlug &&
          (row as { article_url?: unknown }).article_url === proposal.articleUrl;
      })
      .map((row) => (row as { id: string }).id),
  );

  if (verificationError || verifiedIds.size !== proposals.length) {
    return {
      status: 'verification_failed',
      verifiedBefore: proposals.length,
      changedRows,
      verifiedAfter: verifiedIds.size,
      message: '更新後の18件すべてを検証できませんでした。再読み込みして診断を確認してください。',
    };
  }

  return {
    status: 'success',
    verifiedBefore: proposals.length,
    changedRows,
    verifiedAfter: verifiedIds.size,
    message: changedRows === 0
      ? '18件はすでに正しい記事参照です。データ変更はありません。'
      : '18件すべてを照合し、必要な記事参照だけを更新・再確認しました。',
  };
}
