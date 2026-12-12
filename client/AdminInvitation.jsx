import { useState } from 'react';
import { ApiError, authorizedRequest } from './api.js';

export function AdminInvitation({ token, onSessionExpired }) {
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  async function accept(event) {
    event.preventDefault();
    if (pending) return;
    const code = new FormData(event.currentTarget).get('code').trim();
    setError('');
    setPending(true);
    try {
      await authorizedRequest(token, '/api/auth/admin-invite', { method: 'POST', body: { code } });
      window.location.hash = 'events';
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onSessionExpired();
      else setError(error instanceof ApiError ? error.message : 'Could not confirm your invitation. Try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="mx-auto max-w-md rounded-2xl border border-stone-200 bg-white p-6 shadow-sm sm:p-9">
      <h1 className="text-3xl font-bold tracking-tight text-emerald-950">Admin invitation</h1>
      <p className="mt-3 text-stone-700">Enter the code sent to your registered email. Codes expire after 15 minutes.</p>
      {error && <p role="alert" className="mt-4 text-red-800">{error}</p>}
      <form onSubmit={accept} className="mt-6">
        <label htmlFor="invite-code" className="block text-sm font-semibold">Invitation code</label>
        <input id="invite-code" name="code" type="password" autoComplete="one-time-code" required disabled={pending}
          className="mt-2 w-full rounded-lg border border-stone-300 px-3 py-2" />
        <button type="submit" disabled={pending}
          className="mt-4 w-full rounded-lg bg-emerald-900 px-4 py-2 font-semibold text-white disabled:opacity-60">
          {pending ? 'Checking…' : 'Accept invitation'}
        </button>
      </form>
    </section>
  );
}
