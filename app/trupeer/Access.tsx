import { useEffect, useState, type FormEvent } from 'react';
import { Layers2, Laptop, PackageCheck, ArrowRight, Check } from 'lucide-react';
import { legacyKey, openWorkspace, type Identity } from './storage';
import type { Account } from '../../shared/contracts';

type Library = Awaited<ReturnType<typeof openWorkspace>>;
export function Access({ enter }: { enter: (data: Library) => void }) {
  const [signup, setSignup] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, warn] = useState('');
  const [legacy, setLegacy] = useState(false);
  useEffect(() => {
    let active = true;
    async function resume() {
      setLegacy(!!legacyKey());
      const mode = sessionStorage.getItem('inkframe-mode');
      if (mode === 'guest' || mode === 'legacy') return openWorkspace(mode);
      const response = await fetch('/api/trupeer/auth/session');
      if (response.status === 401) return;
      if (!response.ok) throw Error();
      return openWorkspace((await response.json()).account);
    }
    resume()
      .then((data) => {
        if (active && data) enter(data);
      })
      .catch(() => {
        if (active) warn('Could not reopen your workspace. Try again or continue as a guest.');
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [enter]);
  async function start(choice: 'legacy' | 'guest' | FormEvent<HTMLFormElement>) {
    if (busy) return;
    setBusy(true);
    warn('');
    try {
      let identity: Identity;
      if (typeof choice === 'string') identity = choice;
      else {
        const fields = new FormData(choice.currentTarget);
        const response = await fetch('/api/trupeer/auth/' + (signup ? 'signup' : 'login'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: String(fields.get('email')).trim(),
            password: fields.get('password'),
          }),
        });
        const result: { account?: Account; error?: string } = await response.json();
        if (!response.ok || !result.account) throw Error(result.error ?? 'Please try again.');
        identity = result.account;
      }
      const data = await openWorkspace(identity);
      if (typeof identity === 'string') sessionStorage.setItem('inkframe-mode', identity);
      else sessionStorage.removeItem('inkframe-mode');
      enter(data);
    } catch (e) {
      warn(e instanceof Error ? e.message : 'Could not open your workspace.');
      setBusy(false);
    }
  }
  return (
    <div className="mk if-access">
      <div className="mk-brand">
        <Layers2 />
        Inkframe
      </div>
      <div className="if-welcome">
        <section className="if-intro">
          <h1>Turn screenshots into clear guides.</h1>
          <p>Write in Markdown, mark up images and share a polished PDF.</p>
          <div className="if-demo" aria-hidden="true">
            <strong>Track your package</strong>
            <p>
              Open My orders and select <b>Track package</b>.
            </p>
            <div>
              <PackageCheck />
              <span>Arriving Friday</span>
              <b>
                Track package <ArrowRight />
              </b>
            </div>
            <small>
              <Check /> Screenshot annotated
            </small>
          </div>
        </section>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void start(e);
          }}
        >
          <h2>{signup ? 'Create an account' : 'Sign in'}</h2>
          <p>Access your documents on any device.</p>
          <label>
            Email
            <input name="email" type="email" autoComplete="email" required maxLength={254} />
          </label>
          <label>
            Password
            <input
              name="password"
              type="password"
              autoComplete={signup ? 'new-password' : 'current-password'}
              required
              minLength={10}
              maxLength={128}
              placeholder={signup ? 'At least 10 characters' : undefined}
            />
          </label>
          {error && <p role="alert">{error}</p>}
          <button disabled={busy} className="mk-primary">
            {signup ? 'Create account' : 'Sign in'} <ArrowRight />
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setSignup(!signup);
              warn('');
            }}
          >
            {signup ? 'Already have an account? Sign in' : 'Create an account'}
          </button>
          <div className="if-or">or</div>
          <button type="button" className="if-guest" disabled={busy} onClick={() => start('guest')}>
            <Laptop />
            Continue as guest
          </button>
          <p>Guest documents stay in this browser. Clearing site data removes them.</p>
          {legacy && (
            <button type="button" disabled={busy} onClick={() => start('legacy')}>
              Open previous browser workspace
            </button>
          )}
        </form>
      </div>
    </div>
  );
}
