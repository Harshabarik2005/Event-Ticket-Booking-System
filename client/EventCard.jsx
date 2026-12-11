import { useEventStarted } from './useEventStarted.js';
import { formatPrice } from './price.js';
import { formatDateTime } from './date-time.js';

export function EventCard({ event, onEdit, onDelete, onBook, onAddSeats, deleting }) {
  const started = useEventStarted(event.startsAt);
  const bookable = event.seatsAvailable > 0 && event.ticketPrice != null && !started;
  const seatLabel = event.seatsAvailable === 1 ? '1 seat' : event.seatsAvailable + ' seats';
  return (
    <article aria-label={event.name} className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-xl font-bold text-emerald-950">{event.name}</h2>
        {event.ticketPrice != null && <p className="font-semibold text-emerald-900">{formatPrice(event.ticketPrice)}</p>}
      </div>
      <p className="mt-1 text-sm text-stone-600">{[event.category, event.venue].filter(Boolean).join(' · ')}</p>
      <time dateTime={event.startsAt} className="mt-3 block text-sm text-stone-700">
        {formatDateTime(event.startsAt)}
      </time>
      <p className="mt-3 text-sm text-stone-600">
        {[event.code, event.seatsAvailable === 0 ? 'Sold out' : event.seatsAvailable != null && seatLabel]
          .filter(Boolean).join(' · ')}
      </p>
      <button type="button" onClick={() => onBook(event)} disabled={!bookable || !onBook}
        className="mt-4 rounded-lg bg-emerald-900 px-4 py-2 font-semibold text-white disabled:opacity-50">Book</button>
      {onEdit && (
        <div className="mt-4 flex flex-wrap gap-5">
          <button type="button"
            disabled={deleting || started || event.seatsAvailable == null || event.ticketPrice == null}
            onClick={() => onAddSeats(event)} className="font-semibold text-emerald-800 underline underline-offset-4 disabled:opacity-60">
            Add seats
          </button>
          <button type="button" disabled={deleting} onClick={() => onEdit(event)}
            className="font-semibold text-emerald-800 underline underline-offset-4">Edit</button>
          <button type="button" disabled={deleting} onClick={() => onDelete(event)}
            className="font-semibold text-red-800 underline underline-offset-4 disabled:opacity-60">Delete</button>
        </div>
      )}
    </article>
  );
}
