import { createRoot } from 'react-dom/client';
import {
  captureHandoffTokenHash,
  getSupabaseProjectStatus,
  isHandoffCallbackPath,
  verifyMagicLinkToken,
} from './lib/auth-handoff';

const handoffRoute = isHandoffCallbackPath(
  window.location.pathname,
  import.meta.env.BASE_URL,
);
const handoffInput = handoffRoute
  ? captureHandoffTokenHash(window.location, window.history)
  : null;
const handoffProjectStatus = handoffInput?.status === 'token'
  ? getSupabaseProjectStatus(import.meta.env.VITE_SUPABASE_URL)
  : null;
const handoffProjectMatches = handoffProjectStatus === 'match';

const root = createRoot(document.getElementById('root')!, {
  onCaughtError: (error, errorInfo) => {
    console.error(error, errorInfo.componentStack);
  },
});

async function startApp(): Promise<void> {
  if (handoffInput) {
    let initialError:
      | 'missing'
      | 'invalid'
      | 'project_mismatch'
      | 'unavailable'
      | null = null;
    let verify: (() => Promise<'success' | 'invalid'>) | null = null;

    if (handoffInput.status === 'missing') {
      initialError = 'missing';
    } else if (handoffInput.status === 'invalid') {
      initialError = 'invalid';
    } else if (handoffProjectStatus === 'unavailable') {
      initialError = 'unavailable';
    } else if (handoffProjectStatus !== 'match') {
      initialError = 'project_mismatch';
    } else {
      const { supabaseClient } = await import('./lib/supabase');
      if (!supabaseClient) {
        initialError = 'unavailable';
      } else {
        const tokenHash = handoffInput.tokenHash;
        verify = async () => {
          const result = await verifyMagicLinkToken(
            supabaseClient,
            handoffProjectMatches,
            tokenHash,
          );
          return result === 'success' ? 'success' : 'invalid';
        };
      }
    }

    const [, { default: AuthHandoffCallback }, { ErrorBoundary }] = await Promise.all([
      import('./index.css'),
      import('./pages/auth-handoff-callback'),
      import('@/components/error-boundary'),
    ]);
    root.render(
      <ErrorBoundary>
        <AuthHandoffCallback
          initialError={initialError}
          verify={verify}
        />
      </ErrorBoundary>,
    );
    return;
  }

  const [, { default: App }, { ErrorBoundary }] = await Promise.all([
    import('./index.css'),
    import('./App'),
    import('@/components/error-boundary'),
  ]);
  root.render(
    <ErrorBoundary>
      <App />
    </ErrorBoundary>,
  );
}

void startApp().catch(async () => {
  const [, { ErrorBoundary }] = await Promise.all([
    import('./index.css'),
    import('@/components/error-boundary'),
  ]);
  root.render(
    <ErrorBoundary>
      <main className="auth-handoff-page">
        <section className="auth-handoff-card" role="alert">
          <h1>画面を開けませんでした</h1>
          <p>ページを再読み込みして、もう一度お試しください。</p>
        </section>
      </main>
    </ErrorBoundary>,
  );
});
