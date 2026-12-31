import { useCallback, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabaseClient, supabaseConfiguration } from '../lib/supabase';

export type AuthFailureDiagnostics = Readonly<{
  code: string | null;
  status: number | null;
  message: string;
}>;

function redactDiagnosticText(value: string): string {
  return value
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[email redacted]')
    .replace(/\bBearer\s+\S+/gi, 'Bearer [redacted]')
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, '[token redacted]')
    .replace(/\bsb_(?:publishable|secret)_[A-Za-z0-9_-]+\b/gi, '[key redacted]')
    .replace(/\b(access_token|refresh_token|api[_-]?key|apikey|password|secret)\s*[:=]\s*[^,\s&;]+/gi, '$1=[redacted]')
    .replace(/https?:\/\/[^\s"'<>]+/gi, '[URL redacted]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240);
}

function getAuthFailureDiagnostics(error: unknown): AuthFailureDiagnostics {
  const candidate = error && typeof error === 'object'
    ? error as { code?: unknown; status?: unknown; message?: unknown }
    : {};
  const code = typeof candidate.code === 'string'
    ? redactDiagnosticText(candidate.code)
    : null;
  const status = typeof candidate.status === 'number' && Number.isFinite(candidate.status)
    ? candidate.status
    : null;
  const rawMessage = typeof candidate.message === 'string'
    ? candidate.message
    : error instanceof Error
      ? error.message
      : 'No error message provided';
  const diagnostics = {
    code,
    status,
    message: redactDiagnosticText(rawMessage) || 'No error message provided',
  };

  // Log only redacted fields, never the original Supabase error object.
  console.warn('[THE RECORD ROOM] Supabase Auth request failed', diagnostics);
  return diagnostics;
}

export function useSupabaseAuth(options: { enabled?: boolean } = {}) {
  const enabled = options.enabled ?? true;
  const client = enabled ? supabaseClient : null;
  const [session, setSession] = useState<Session | null>(null);
  const [isLoading, setIsLoading] = useState(client !== null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [diagnostics, setDiagnostics] = useState<AuthFailureDiagnostics | null>(null);

  useEffect(() => {
    if (!client) {
      setSession(null);
      setIsLoading(false);
      return;
    }

    let active = true;
    const {
      data: { subscription },
    } = client.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return;
      setSession(nextSession);
      setError(null);
      setDiagnostics(null);
      setIsLoading(false);
    });

    void client.auth
      .getSession()
      .then(({ data, error: sessionError }) => {
        if (!active) return;
        setSession(data.session);
        if (sessionError) setError('保存済みのログイン状態を復元できませんでした。');
        setIsLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setError('保存済みのログイン状態を復元できませんでした。');
        setIsLoading(false);
      });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [client]);

  const signIn = useCallback(async (email: string, password: string) => {
    if (!client) return false;

    setIsSubmitting(true);
    setError(null);
    setDiagnostics(null);
    try {
      const { data, error: signInError } = await client.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (signInError) {
        setDiagnostics(getAuthFailureDiagnostics(signInError));
        setError('ログインできませんでした。メールアドレスとパスワードを確認してください。');
        return false;
      }

      setSession(data.session);
      setDiagnostics(null);
      return true;
    } catch (error) {
      setDiagnostics(getAuthFailureDiagnostics(error));
      setError('認証サービスに接続できませんでした。時間をおいて再度お試しください。');
      return false;
    } finally {
      setIsSubmitting(false);
    }
  }, [client]);

  const signOut = useCallback(async () => {
    if (!client) return false;

    setIsSubmitting(true);
    setError(null);
    setDiagnostics(null);
    try {
      const { error: signOutError } = await client.auth.signOut();
      if (signOutError) {
        setDiagnostics(getAuthFailureDiagnostics(signOutError));
        setError('ログアウトできませんでした。時間をおいて再度お試しください。');
        return false;
      }
      setSession(null);
      return true;
    } catch (error) {
      setDiagnostics(getAuthFailureDiagnostics(error));
      setError('ログアウトできませんでした。時間をおいて再度お試しください。');
      return false;
    } finally {
      setIsSubmitting(false);
    }
  }, [client]);

  return {
    configuration: supabaseConfiguration,
    session,
    user: session?.user ?? null,
    isLoading,
    isSubmitting,
    error,
    diagnostics,
    signIn,
    signOut,
  };
}
