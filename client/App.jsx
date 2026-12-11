import { useCallback, useState } from 'react';
import { AccountAccess } from './AccountAccess.jsx';
import { UpcomingEvents } from './UpcomingEvents.jsx';

const sessionKey = 'ticket-booking-session';

export default function App() {
  const [token, setToken] = useState(() => sessionStorage.getItem(sessionKey));
  const [accountNotice, setAccountNotice] = useState('');

  function signIn(token) {
    sessionStorage.setItem(sessionKey, token);
    setAccountNotice('');
    setToken(token);
  }

  const clearSession = useCallback((notice = '') => {
    sessionStorage.removeItem(sessionKey);
    setAccountNotice(notice);
    setToken(null);
  }, []);

  const sessionExpired = useCallback(() => {
    clearSession('Your session ended. Sign in again.');
  }, [clearSession]);

  return (
    <div className="min-h-dvh">
      <header className="border-b border-stone-200">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
          <span className="text-lg font-bold tracking-tight text-emerald-950">Event tickets</span>
          {token && (
            <button type="button" className="font-semibold text-emerald-800 underline underline-offset-4"
              onClick={() => clearSession()}>Sign out</button>
          )}
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-6 py-12 sm:py-20">
        {token
          ? <UpcomingEvents token={token} onSessionExpired={sessionExpired} />
          : <AccountAccess onSignIn={signIn} initialNotice={accountNotice} />}
      </main>
    </div>
  );
}
