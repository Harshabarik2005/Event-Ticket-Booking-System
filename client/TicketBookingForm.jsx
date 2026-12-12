import { useState } from 'react';
import { ApiError, authorizedRequest } from './api.js';
import { useEventStarted } from './useEventStarted.js';
import { formatPrice } from './price.js';

export function TicketBookingForm({ event, token, onCancel, onConfirmed, onUnavailable, onSessionExpired }) {
  const [pending, setPending] = useState(false);
  const [requestId] = useState(() => crypto.randomUUID());
  const [error, setError] = useState('');
  const started = useEventStarted(event.startsAt);

  async function confirm(submitEvent) {
    submitEvent.preventDefault();
    if (started || pending) return;
    const tickets = Number(new FormData(submitEvent.currentTarget).get('tickets'));
    setError('');
    setPending(true);
    try {
      const receipt = await authorizedRequest(token, '/api/events/' + event.id + '/book', {
        method: 'POST',
        body: {
          tickets,
          requestId,
          expectedTicketPrice: event.ticketPrice,
        },
      });
      onConfirmed(receipt, event.name);
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          onSessionExpired();
        } else if (error instanceof ApiError && (error.status === 409 || error.status === 404)) {
          onUnavailable(error.message);
        } else {
          setError(error instanceof ApiError
            ? error.message
            : 'Booking status is unknown. Check My Bookings before starting a new purchase.'
          );
        }
      } finally {
        setPending(false);
      }
    }

  return (
    <section aria-labelledby="booking-heading" className="mt-6 rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
      <h2 id="booking-heading" className="text-xl font-bold text-emerald-950">Book tickets for {event.name}</h2>
      <p id="booking-price" className="mt-2 text-sm text-stone-700">{formatPrice(event.ticketPrice)} per ticket</p>
      {error && <p role="alert" className="mt-3 text-red-800">{error}</p>}
      {started && <p role="status" className="mt-3 text-stone-700">This event has already started.</p>}
      <form onSubmit={confirm} className="mt-4">
        <label className="block text-sm font-semibold" htmlFor="ticket-quantity">Number of tickets</label>
        <input id="ticket-quantity" name="tickets" type="number" min="1" max={event.seatsAvailable}
          step="1" required defaultValue="1" autoFocus disabled={pending || started} aria-describedby="booking-price"
          className="mt-1 w-32 rounded-lg border border-stone-300 px-3 py-2" />
        <div className="mt-4 flex flex-wrap gap-4">
          <button type="submit" disabled={pending || started}
            className="rounded-lg bg-emerald-900 px-4 py-2 font-semibold text-white disabled:opacity-60">
            {pending ? 'Booking…' : 'Confirm booking'}
          </button>
          <button type="button" disabled={pending} onClick={onCancel}
            className="px-2 font-semibold text-stone-700">Cancel</button>
        </div>
      </form>
    </section>
  );
}
