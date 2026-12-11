import { useEffect, useState } from 'react';
import { ApiError, authorizedRequest } from './api.js';
import { formatPrice } from './price.js';
import { useEventStarted } from './useEventStarted.js';

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function BookingCard({ booking, pendingId, onCancel }) {
  const quantity = booking.tickets === 1 ? '1 ticket' : booking.tickets + ' tickets';
  const confirmed = booking.status === 'confirmed';
  const started = useEventStarted(booking.startsAt);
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
      {confirmed && booking.canCancel && !started && (
        <button type="button" onClick={() => onCancel(booking)} disabled={pendingId !== null}
          className="mt-4 rounded-lg border border-stone-300 px-4 py-2 font-semibold text-red-800 disabled:opacity-60">
          {pendingId === booking.id ? 'Cancelling…' : 'Cancel booking'}
        </button>
      )}
    </article>
  );
}

export function MyBookings({ token, onSessionExpired }) {
  const [bookings, setBookings] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [feedback, setFeedback] = useState(null);
  const [pendingId, setPendingId] = useState(null);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoadError('');
    authorizedRequest(token, '/api/bookings/me', { signal: controller.signal }).then(items => {
      if (!controller.signal.aborted) setBookings(items);
    }).catch(error => {
      if (controller.signal.aborted) return;
      if (error instanceof ApiError && error.status === 401) onSessionExpired();
      else setLoadError('Could not load your bookings. Try refreshing the page.');
    });
    return () => controller.abort();
  }, [token, onSessionExpired, revision]);

  async function cancel(booking) {
    if (pendingId !== null || !window.confirm('Cancel your booking for ' + booking.eventName + '?')) return;
    setPendingId(booking.id);
    setFeedback(null);
    try {
      const result = await authorizedRequest(token, '/api/bookings/' + booking.id + '/cancel', { method: 'POST' });
      setBookings(items => items.map(item => item.id === result.id
        ? { ...item, status: result.status, canCancel: false }
        : item));
      setFeedback({ message: 'Booking cancelled. Seats returned to the event.', isError: false });
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        onSessionExpired();
      } else {
        const message = error instanceof ApiError ? error.message : 'Could not confirm cancellation. Refresh your bookings to check the status.';
        setFeedback({ message, isError: true });
        if (error instanceof ApiError && (error.status === 409 || error.status === 404)) {
          setRevision(revision => revision + 1);
        }
      }
    } finally {
      setPendingId(null);
    }
  }

  return (
    <section className="mx-auto max-w-3xl">
      <h1 className="text-4xl font-bold tracking-tight text-emerald-950 sm:text-5xl">My Bookings</h1>
      {feedback && (
        <p role={feedback.isError ? 'alert' : 'status'} className={feedback.isError ? 'mt-4 text-red-800' : 'mt-4 text-emerald-800'}>
          {feedback.message}
        </p>
      )}
      <div className="mt-8 space-y-4">
        {loadError && <p role="alert" className="rounded-2xl border border-stone-200 bg-white p-6 text-red-800">{loadError}</p>}
        {!loadError && bookings === null && <p role="status">Loading your bookings…</p>}
        {bookings?.length === 0 && (
          <p className="rounded-2xl border border-stone-200 bg-white p-6 text-lg font-semibold text-stone-700">
            You have no bookings yet.
          </p>
        )}
        {bookings?.map(booking => (
          <BookingCard key={booking.id} booking={booking} pendingId={pendingId} onCancel={cancel} />
        ))}
      </div>
    </section>
  );
}
