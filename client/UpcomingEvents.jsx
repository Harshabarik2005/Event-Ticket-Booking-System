import { useEffect, useState } from 'react';
import { ApiError, request } from './api.js';

const eventDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function UpcomingEvents({ token, onSessionExpired }) {
  const [events, setEvents] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    request('/api/events', {
      headers: { Authorization: 'Bearer ' + token },
      signal: controller.signal,
    }).then(setEvents).catch(error => {
      if (controller.signal.aborted) return;
      if (error instanceof ApiError && error.status === 401) {
        onSessionExpired();
        return;
      }
      setError('Could not load events. Try refreshing the page.');
    });
    return () => controller.abort();
  }, [token, onSessionExpired]);

  return (
    <section className="mx-auto max-w-3xl">
      <h1 className="text-4xl font-bold tracking-tight text-emerald-950 sm:text-5xl">Upcoming events</h1>
      <div className="mt-8 rounded-2xl border border-stone-200 bg-white p-6 shadow-sm sm:p-9">
        {error && <p role="alert" className="text-red-800">{error}</p>}
        {!error && events === null && <p role="status">Loading upcoming events…</p>}
        {events?.length === 0 && (
          <p className="text-lg font-semibold text-stone-700">No upcoming events yet.</p>
        )}
        {events?.length > 0 && (
          <ul className="divide-y divide-stone-200">
            {events.map(event => (
              <li key={event.id} className="py-3">
                <h2 className="text-lg font-semibold">{event.name}</h2>
                <time dateTime={event.startsAt} className="text-sm text-stone-600">
                  {eventDate.format(new Date(event.startsAt))}
                </time>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
