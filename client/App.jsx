import { useCallback, useEffect, useState } from 'react';
import { AccountAccess } from './AccountAccess.jsx';
import { UpcomingEvents } from './UpcomingEvents.jsx';
import { MyBookings } from './MyBookings.jsx';

const sessionKey = 'ticket-booking-session';

function selectedPage() {
  return window.location.hash === '#bookings' ? 'bookings' : 'events';
}

export default function App() {
  const [token, setToken] = useState(() => sessionStorage.getItem(sessionKey));
  const [accountNotice, setAccountNotice] = useState('');
  const [page, setPage] = useState(selectedPage);

  useEffect(() => {
    const updatePage = () => setPage(selectedPage());
    window.addEventListener('hashchange', updatePage);
    return () => window.removeEventListener('hashchange', updatePage);
  }, []);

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
        {token && (
          <nav aria-label="Ticket dashboard" className="mx-auto flex max-w-6xl gap-6 px-6">
            <a href="#events" aria-current={page === 'events' ? 'page' : undefined}
              className="border-b-2 border-transparent pb-2 font-semibold text-emerald-900 aria-[current=page]:border-emerald-800">
              Events
            </a>
            <a href="#bookings" aria-current={page === 'bookings' ? 'page' : undefined}
              className="border-b-2 border-transparent pb-2 font-semibold text-emerald-900 aria-[current=page]:border-emerald-800">
              My Bookings
            </a>
          </nav>
        )}
      </header>
      <main className="mx-auto max-w-6xl px-6 py-12 sm:py-20">
        {!token && <AccountAccess onSignIn={signIn} initialNotice={accountNotice} />}
        {token && page === 'events' && <UpcomingEvents token={token} onSessionExpired={sessionExpired} />}
        {token && page === 'bookings' && <MyBookings token={token} onSessionExpired={sessionExpired} />}
      </main>
    </div>
  );
}
