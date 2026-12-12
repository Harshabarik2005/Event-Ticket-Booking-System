import { useState } from 'react';
import { MAX_SEATS } from '../shared/seat-count.js';
import { ApiError, authorizedRequest } from './api.js';

const fieldClass = 'mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2';

function localStart(startsAt) {
  if (!startsAt) return '';
  const date = new Date(startsAt);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, -1);
}

export function EventEditor({ token, record, onCancel, onSaved, onSessionExpired }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  async function save(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setError('');
    setPending(true);
    try {
      const details = {
        code: fields.get('code'),
        name: fields.get('name'),
        venue: fields.get('venue'),
        category: fields.get('category'),
        startsAt: new Date(fields.get('startsAt')).toISOString(),
        ticketPrice: Number(fields.get('ticketPrice')),
        seatsAvailable: Number(fields.get('seatsAvailable')),
      };
      if (record.id) {
        details.revision = record.revision;
        details.expectedSeatsAvailable = record.seatsAvailable;
      }
      const path = record.id ? '/api/events/' + record.id : '/api/events';
      await authorizedRequest(token, path, { method: record.id ? 'PUT' : 'POST', body: details });
      onSaved(record.id ? 'Event updated.' : 'Event published.');
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onSessionExpired();
      else setError(error instanceof ApiError ? error.message : 'Could not save the event. Try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <section aria-labelledby="event-editor-heading" className="mt-6 rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
      <h2 id="event-editor-heading" className="text-2xl font-bold text-emerald-950">{record.id ? 'Edit event' : 'New event'}</h2>
      {error && <p role="alert" className="mt-3 text-red-800">{error}</p>}
      <form onSubmit={save}>
        <fieldset disabled={pending} className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-semibold">Event code
            <input className={fieldClass} name="code" defaultValue={record.code ?? ''} required maxLength={48} />
          </label>
          <label className="text-sm font-semibold">Event name
            <input className={fieldClass} name="name" defaultValue={record.name ?? ''} required maxLength={120} />
          </label>
          <label className="text-sm font-semibold">Venue
            <input className={fieldClass} name="venue" defaultValue={record.venue ?? ''} required maxLength={120} />
          </label>
          <label className="text-sm font-semibold">Category
            <input className={fieldClass} name="category" defaultValue={record.category ?? ''} required maxLength={50} />
          </label>
          <label className="text-sm font-semibold">Starts at (local time)
            <input className={fieldClass} name="startsAt" type="datetime-local" step="any" defaultValue={localStart(record.startsAt)} required />
          </label>
          <label className="text-sm font-semibold">Ticket price (INR)
            <input className={fieldClass} name="ticketPrice" type="number" min="0" max="9999999.99" step="0.01" defaultValue={record.ticketPrice ?? ''} required />
          </label>
          <label className="text-sm font-semibold">Available seats
            <input className={fieldClass} name="seatsAvailable" type="number" min="0" max={MAX_SEATS} step="1" defaultValue={record.seatsAvailable ?? ''} required />
          </label>
        </fieldset>
        <div className="mt-5 flex gap-4">
          <button type="submit" disabled={pending} className="rounded-lg bg-emerald-900 px-4 py-2 font-semibold text-white disabled:opacity-60">
            {pending ? 'Saving…' : 'Save event'}
          </button>
          <button type="button" disabled={pending} onClick={onCancel} className="px-2 font-semibold text-stone-700">Cancel</button>
        </div>
      </form>
    </section>
  );
}
