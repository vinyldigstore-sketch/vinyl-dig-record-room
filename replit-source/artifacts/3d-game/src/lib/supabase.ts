import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export type VariableState = 'present' | 'missing' | 'empty';
export type SupabaseConfigurationState = 'missing' | 'invalid' | 'configured';

export type SupabaseInitializationDiagnostics = Readonly<{
  code: string;
  summary: string;
  urlVariable: VariableState;
  anonKeyVariable: VariableState;
  publishableKeyVariable: VariableState;
  selectedKeyVariable: 'anon' | 'publishable' | 'none';
  urlFormat: string;
  keyFormat: string;
}>;

export type SupabaseEndpointProbeResult = Readonly<{
  state: 'accepted' | 'rejected' | 'unexpected_status' | 'network_error' | 'not_run';
  httpStatus: number | null;
  summary: string;
}>;

type SupabaseConfiguration =
  | {
      status: 'missing' | 'invalid';
      diagnostics: SupabaseInitializationDiagnostics;
      missingVariables: string[];
    }
  | {
      status: 'configured';
      diagnostics: SupabaseInitializationDiagnostics;
      client: SupabaseClient;
      publicClient: SupabaseClient;
      missingVariables: [];
    };

function getVariableState(value: string | undefined): VariableState {
  if (value === undefined) return 'missing';
  return value.trim() ? 'present' : 'empty';
}

function hasWrappingQuotes(value: string): boolean {
  return (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"));
}

function getPublicKeyFormat(key: string): 'publishable' | 'legacy-anon' | 'privileged' | 'unknown' {
  if (/^sb_secret_[A-Za-z0-9_-]+$/.test(key)) return 'privileged';
  if (/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) return 'publishable';

  const segments = key.split('.');
  if (segments.length !== 3 || !segments[0].startsWith('eyJ')) return 'unknown';

  try {
    const payloadBase64 = segments[1].replace(/-/g, '+').replace(/_/g, '/');
    const paddedPayload = payloadBase64.padEnd(Math.ceil(payloadBase64.length / 4) * 4, '=');
    const payload = JSON.parse(atob(paddedPayload)) as { role?: unknown };
    if (payload.role === 'anon') return 'legacy-anon';
    if (payload.role === 'service_role') return 'privileged';
  } catch {
    return 'unknown';
  }

  return 'unknown';
}

function initializeSupabase(): SupabaseConfiguration {
  const rawUrl = import.meta.env.VITE_SUPABASE_URL;
  const rawAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
  const rawPublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  const urlVariable = getVariableState(rawUrl);
  const anonKeyVariable = getVariableState(rawAnonKey);
  const publishableKeyVariable = getVariableState(rawPublishableKey);
  const selectedKeyVariable = publishableKeyVariable === 'present'
    ? 'publishable'
    : anonKeyVariable === 'present'
      ? 'anon'
      : 'none';
  const rawKey = selectedKeyVariable === 'anon'
    ? rawAnonKey
    : selectedKeyVariable === 'publishable'
      ? rawPublishableKey
      : undefined;

  const diagnostic = (
    code: string,
    summary: string,
    urlFormat = 'not_checked',
    keyFormat = 'not_checked',
  ): SupabaseInitializationDiagnostics => ({
    code,
    summary,
    urlVariable,
    anonKeyVariable,
    publishableKeyVariable,
    selectedKeyVariable,
    urlFormat,
    keyFormat,
  });

  const missingVariables: string[] = [];
  if (urlVariable !== 'present') missingVariables.push('VITE_SUPABASE_URL');
  if (selectedKeyVariable === 'none') {
    missingVariables.push('VITE_SUPABASE_ANON_KEY または VITE_SUPABASE_PUBLISHABLE_KEY');
  }

  if (missingVariables.length > 0) {
    const emptyValueExists = urlVariable === 'empty' ||
      (selectedKeyVariable === 'none' &&
        (anonKeyVariable === 'empty' || publishableKeyVariable === 'empty'));
    return {
      status: 'missing',
      missingVariables,
      diagnostics: diagnostic(
        emptyValueExists ? 'required_environment_empty' : 'required_environment_missing',
        emptyValueExists
          ? '必須の環境変数が空です。'
          : '必須の環境変数が設定されていません。',
      ),
    };
  }

  const url = rawUrl as string;
  const key = rawKey as string;

  if (url !== url.trim() || /\s/.test(url)) {
    return {
      status: 'invalid',
      missingVariables: [],
      diagnostics: diagnostic('url_contains_whitespace', 'URLに空白が含まれています。', 'whitespace'),
    };
  }
  if (hasWrappingQuotes(url)) {
    return {
      status: 'invalid',
      missingVariables: [],
      diagnostics: diagnostic('url_contains_quotes', 'URLに不要な引用符が含まれています。', 'quoted'),
    };
  }
  if (key !== key.trim() || /\s/.test(key)) {
    return {
      status: 'invalid',
      missingVariables: [],
      diagnostics: diagnostic('key_contains_whitespace', '公開キーに空白が含まれています。', 'not_checked', 'whitespace'),
    };
  }
  if (hasWrappingQuotes(key)) {
    return {
      status: 'invalid',
      missingVariables: [],
      diagnostics: diagnostic('key_contains_quotes', '公開キーに不要な引用符が含まれています。', 'not_checked', 'quoted'),
    };
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
  } catch {
    return {
      status: 'invalid',
      missingVariables: [],
      diagnostics: diagnostic('url_parse_error', 'URLを解析できません。', 'parse_error'),
    };
  }

  const isLocalDevelopment =
    parsedUrl.hostname === 'localhost' || parsedUrl.hostname === '127.0.0.1';
  if (parsedUrl.protocol !== 'https:' && !(isLocalDevelopment && parsedUrl.protocol === 'http:')) {
    return {
      status: 'invalid',
      missingVariables: [],
      diagnostics: diagnostic('url_protocol_invalid', 'Supabase URLはHTTPS形式が必要です。', 'invalid_protocol'),
    };
  }
  if (parsedUrl.username || parsedUrl.password) {
    return {
      status: 'invalid',
      missingVariables: [],
      diagnostics: diagnostic('url_credentials_not_allowed', 'URLに認証情報を含めないでください。', 'credentials_present'),
    };
  }
  if ((parsedUrl.pathname !== '' && parsedUrl.pathname !== '/') ||
      parsedUrl.search.length > 0 || parsedUrl.hash.length > 0) {
    return {
      status: 'invalid',
      missingVariables: [],
      diagnostics: diagnostic('url_must_be_project_base', 'プロジェクトのベースURLを指定してください。', 'extra_path_or_query'),
    };
  }

  const keyFormat = getPublicKeyFormat(key);
  if (keyFormat === 'privileged') {
    return {
      status: 'invalid',
      missingVariables: [],
      diagnostics: diagnostic('privileged_key_rejected', '公開キーではないキー形式を拒否しました。', 'valid_https_base', 'privileged_key_rejected'),
    };
  }
  if (keyFormat === 'unknown') {
    return {
      status: 'invalid',
      missingVariables: [],
      diagnostics: diagnostic('public_key_format_unrecognized', '公開キーの形式を確認できません。', 'valid_https_base', 'unrecognized'),
    };
  }

  try {
    const client = createClient(url, key, {
      auth: {
        flowType: 'pkce',
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: true,
      },
    });
    const publicClient = createClient(url, key, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
        detectSessionInUrl: false,
        storageKey: 'vinyl-dig-record-room-public-catalog',
      },
    });

    return {
      status: 'configured',
      missingVariables: [],
      client,
      publicClient,
      diagnostics: diagnostic(
        'client_initialized',
        'クライアント初期化に成功しました。外部接続やプロジェクト一致は未確認です。',
        'valid_https_base',
        keyFormat,
      ),
    };
  } catch {
    return {
      status: 'invalid',
      missingVariables: [],
      diagnostics: diagnostic(
        'client_creation_error',
        'Supabaseクライアントを生成できませんでした。',
        'valid_https_base',
        keyFormat,
      ),
    };
  }
}

export const supabaseConfiguration = initializeSupabase();
export const supabaseClient =
  supabaseConfiguration.status === 'configured' ? supabaseConfiguration.client : null;
// Public catalog reads must never inherit a signed-in user's session.
export const supabasePublicClient =
  supabaseConfiguration.status === 'configured' ? supabaseConfiguration.publicClient : null;

export async function probeSupabaseAuthEndpoint(): Promise<SupabaseEndpointProbeResult> {
  if (supabaseConfiguration.status !== 'configured') {
    return {
      state: 'not_run',
      httpStatus: null,
      summary: '初期化できないため、エンドポイント確認を行いませんでした。',
    };
  }

  const url = import.meta.env.VITE_SUPABASE_URL?.trim();
  const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();
  const publicKey = publishableKey || anonKey;
  if (!url || !publicKey) {
    return {
      state: 'not_run',
      httpStatus: null,
      summary: '必要な設定を確認できないため、エンドポイント確認を行いませんでした。',
    };
  }

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(new URL('/auth/v1/settings', url), {
      method: 'GET',
      headers: { apikey: publicKey, accept: 'application/json' },
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      signal: controller.signal,
    });

    try {
      await response.body?.cancel();
    } catch {
      // Ignore body cancellation errors; the response body is never read.
    }

    if (response.ok) {
      return {
        state: 'accepted',
        httpStatus: response.status,
        summary: '認証設定エンドポイントがこのURLと公開キーの組み合わせを受理しました。',
      };
    }
    if (response.status === 401 || response.status === 403) {
      return {
        state: 'rejected',
        httpStatus: response.status,
        summary: 'エンドポイントが公開キーを拒否しました。URLとキーの組み合わせは未確認です。',
      };
    }
    return {
      state: 'unexpected_status',
      httpStatus: response.status,
      summary: 'エンドポイントから想定外のHTTP応答がありました。',
    };
  } catch {
    return {
      state: 'network_error',
      httpStatus: null,
      summary: '通信またはブラウザーの接続制限により確認できませんでした。',
    };
  } finally {
    window.clearTimeout(timeout);
  }
}
