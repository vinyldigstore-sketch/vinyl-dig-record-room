import { useEffect, useState, type FormEvent } from 'react';
import { useSupabaseAuth } from '../hooks/useSupabaseAuth';

type SupabaseAuthPanelProps = {
  onAuthStateChange?: (
    userId: string | null,
    state: 'checking' | 'signed_in' | 'signed_out' | 'unavailable',
  ) => void;
};

export default function SupabaseAuthPanel({ onAuthStateChange }: SupabaseAuthPanelProps) {
  const {
    configuration,
    user,
    isLoading,
    isSubmitting,
    error,
    signIn,
    signOut,
  } = useSupabaseAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const authUiState = configuration.status !== 'configured'
    ? 'unavailable'
    : isLoading
      ? 'checking'
      : user
        ? 'signed_in'
        : 'signed_out';

  useEffect(() => {
    onAuthStateChange?.(
      authUiState === 'signed_in' ? user?.id ?? null : null,
      authUiState,
    );
  }, [authUiState, onAuthStateChange, user?.id]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (await signIn(email, password)) setPassword('');
  };

  return (
    <section className="account-panel" aria-labelledby="account-panel-title" data-testid="panel-supabase-auth">
      <div className="account-heading">
        <span className="account-kicker">VINYL DIG MEMBER</span>
        <h2 id="account-panel-title">共通アカウント</h2>
      </div>

      {configuration.status === 'configured' && isLoading && (
        <p className="account-status" role="status" data-testid="status-auth-loading">
          ログイン状態を確認しています…
        </p>
      )}

      {configuration.status !== 'configured' && (
        <p className="account-status" role="status" data-testid="status-auth-unavailable">
          現在、共通ログインを利用できません。
        </p>
      )}

      {configuration.status === 'configured' && !isLoading && !user && (
        <form className="account-form" onSubmit={(event) => void handleSubmit(event)}>
          <p className="account-status">MY RECORD COLLECTIONと同じアカウントでログイン</p>
          <label className="account-field">
            <span>メールアドレス</span>
            <input
              type="email"
              name="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
              data-testid="input-auth-email"
            />
          </label>
          <label className="account-field">
            <span>パスワード</span>
            <input
              type="password"
              name="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
              data-testid="input-auth-password"
            />
          </label>
          <button className="account-button" type="submit" disabled={isSubmitting} data-testid="button-auth-login">
            {isSubmitting ? '確認しています…' : 'ログイン'}
          </button>
        </form>
      )}

      {configuration.status === 'configured' && !isLoading && user && (
        <div className="account-signed-in">
          <p className="account-status" role="status" data-testid="status-auth-signed-in">
            ログイン中
          </p>
          <button
            className="account-button account-button-secondary"
            type="button"
            onClick={() => void signOut()}
            disabled={isSubmitting}
            data-testid="button-auth-logout"
          >
            {isSubmitting ? '処理しています…' : 'ログアウト'}
          </button>
        </div>
      )}

      {error && (
        <div className="account-error-block" role="alert" data-testid="status-auth-error">
          <p className="account-error">{error}</p>
        </div>
      )}

    </section>
  );
}
