const eventDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });

export function EventCard({ event, onEdit, onDelete, deleting }) {
  return (
    <article aria-label={event.name} className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-xl font-bold text-emerald-950">{event.name}</h2>
        {event.ticketPrice != null && <p className="font-semibold text-emerald-900">{currency.format(event.ticketPrice)}</p>}
      </div>
      <p className="mt-1 text-sm text-stone-600">{[event.category, event.venue].filter(Boolean).join(' · ')}</p>
      <time dateTime={event.startsAt} className="mt-3 block text-sm text-stone-700">
        {eventDate.format(new Date(event.startsAt))}
      </time>
      <p className="mt-3 text-sm text-stone-600">
        {[event.code, event.seatsAvailable === 0 ? 'Sold out' : event.seatsAvailable != null && event.seatsAvailable + ' seats']
          .filter(Boolean).join(' · ')}
      </p>
      {onEdit && (
        <div className="mt-4 flex gap-5">
          <button type="button" disabled={deleting} onClick={() => onEdit(event)}
            className="font-semibold text-emerald-800 underline underline-offset-4">Edit</button>
          <button type="button" disabled={deleting} onClick={() => onDelete(event)}
            className="font-semibold text-red-800 underline underline-offset-4 disabled:opacity-60">Delete</button>
        </div>
      )}
    </article>
  );
}
