import { useState } from 'react';
import { ApiError, sendCredentials } from './api.js';

const fieldStyle = 'w-full rounded-lg border border-stone-300 bg-white px-3 py-2.5';

export function AccountAccess({ onSignIn, initialNotice = '' }) {
  const [isRegistering, setRegistering] = useState(false);
  const [email, setEmail] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(initialNotice);

  function switchMode() {
    setRegistering(!isRegistering);
    setError('');
    setNotice('');
  }

  async function submit(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setPending(true);
    setError('');
    setNotice('');
    try {
      const result = await sendCredentials(isRegistering ? 'register' : 'login', {
        email, password: fields.get('password'),
      });
      if (!isRegistering) {
        onSignIn(result.token);
        return;
      }
      setRegistering(false);
      setNotice('Account created. Sign in to continue.');
    } catch (error) {
      setError(error instanceof ApiError ? error.message : 'Could not connect. Try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="mx-auto max-w-md rounded-2xl border border-stone-200 bg-white p-6 shadow-sm sm:p-9">
      <h1 className="text-3xl font-bold tracking-tight text-emerald-950">
        {isRegistering ? 'Create an account' : 'Sign in'}
      </h1>
      {notice && <p className="mt-4 text-emerald-800" role="status">{notice}</p>}
      {error && <p className="mt-4 text-red-800" role="alert">{error}</p>}
      <form className="mt-6 space-y-4" key={String(isRegistering)} onSubmit={submit}>
        <div>
          <label className="mb-1.5 block text-sm font-semibold" htmlFor="email">Email address</label>
          <input className={fieldStyle} id="email" name="email" type="email" autoComplete="username"
            value={email} onChange={event => setEmail(event.target.value)} required maxLength={254} />
        </div>
        <div>
          <label className="mb-1.5 block text-sm font-semibold" htmlFor="password">Password</label>
          <input className={fieldStyle} id="password" name="password" type="password" required maxLength={128}
            autoComplete={isRegistering ? 'new-password' : 'current-password'}
            minLength={isRegistering ? 8 : undefined} aria-describedby={isRegistering ? 'password-help' : undefined} />
          {isRegistering && <p className="mt-1.5 text-sm text-stone-600" id="password-help">Use at least 8 characters.</p>}
        </div>
        <button className="w-full rounded-lg bg-emerald-900 px-4 py-2.5 font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
          type="submit" disabled={pending}>
          {pending ? 'Please wait…' : isRegistering ? 'Create account' : 'Sign in'}
        </button>
      </form>
      <button className="mt-5 font-semibold text-emerald-800 underline underline-offset-4"
        type="button" disabled={pending} onClick={switchMode}>
        {isRegistering ? 'Back to sign in' : 'Create an account'}
      </button>
    </section>
  );
}
