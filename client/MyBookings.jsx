import { useEffect, useState } from 'react';
import { ApiError, authorizedRequest } from './api.js';
import { formatPrice } from './price.js';

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function BookingCard({ booking }) {
  const quantity = booking.tickets === 1 ? '1 ticket' : booking.tickets + ' tickets';
  const confirmed = booking.status === 'confirmed';
  return (
    <article aria-label={booking.eventName} className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
        <h2 className="text-xl font-bold text-emerald-950">{booking.eventName}</h2>
        <p className={confirmed ? 'font-semibold text-emerald-900' : 'font-semibold text-stone-600'}>
          {confirmed ? 'Confirmed' : 'Cancelled'}
        </p>
      </div>
      <time dateTime={booking.startsAt} className="mt-2 block text-stone-700">
        {dateTime.format(new Date(booking.startsAt))}
      </time>
      <p className="mt-3 font-semibold text-stone-800">{quantity} · {formatPrice(booking.totalPrice)}</p>
      <p className="mt-1 text-sm text-stone-600">
        Booked <time dateTime={booking.bookedAt}>{dateTime.format(new Date(booking.bookedAt))}</time>
      </p>
    </article>
  );
}

export function MyBookings({ token, onSessionExpired }) {
  const [bookings, setBookings] = useState(null);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    authorizedRequest(token, '/api/bookings/me', { signal: controller.signal }).then(items => {
      if (!controller.signal.aborted) setBookings(items);
    }).catch(error => {
      if (controller.signal.aborted) return;
      if (error instanceof ApiError && error.status === 401) onSessionExpired();
      else setLoadError('Could not load your bookings. Try refreshing the page.');
    });
    return () => controller.abort();
  }, [token, onSessionExpired]);

  return (
    <section className="mx-auto max-w-3xl">
      <h1 className="text-4xl font-bold tracking-tight text-emerald-950 sm:text-5xl">My Bookings</h1>
      <div className="mt-8 space-y-4">
        {loadError && <p role="alert" className="rounded-2xl border border-stone-200 bg-white p-6 text-red-800">{loadError}</p>}
        {!loadError && bookings === null && <p role="status">Loading your bookings…</p>}
        {bookings?.length === 0 && (
          <p className="rounded-2xl border border-stone-200 bg-white p-6 text-lg font-semibold text-stone-700">
            You have no bookings yet.
          </p>
        )}
        {bookings?.map(booking => <BookingCard key={booking.id} booking={booking} />)}
      </div>
    </section>
  );
}
