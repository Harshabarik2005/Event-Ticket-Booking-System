import { useState } from 'react';
import { MAX_SEATS } from '../shared/seat-count.js';
import { ApiError, authorizedRequest } from './api.js';
import { useEventStarted } from './useEventStarted.js';
import { formatSeatCount } from './seat-label.js';

export function AddSeatsForm({ event, token, onCancel, onSaved, onSessionExpired }) {
  const [pending, setPending] = useState(false);
  const [requestId] = useState(() => crypto.randomUUID());
  const [error, setError] = useState('');
  const started = useEventStarted(event.startsAt);

  async function save(submitEvent) {
    submitEvent.preventDefault();
    if (pending || started) return;
    const seats = Number(new FormData(submitEvent.currentTarget).get('seats'));
    setError('');
    setPending(true);
    try {
      const result = await authorizedRequest(token, '/api/events/' + event.id + '/add-seats', {
        method: 'POST', body: { seats, requestId },
      });
      onSaved('Seats added. ' + formatSeatCount(result.seatsAvailable) + ' available.');
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        onSessionExpired();
      } else {
        setError(error instanceof ApiError ? error.message : 'Could not confirm the addition. Refresh the event before trying again.');
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <section aria-labelledby="add-seats-heading" className="mt-6 rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
      <h2 id="add-seats-heading" className="text-xl font-bold text-emerald-950">Add seats for {event.name}</h2>
      {error && <p role="alert" className="mt-3 text-red-800">{error}</p>}
      {started && <p role="status" className="mt-3 text-stone-700">This event has already started.</p>}
      <form onSubmit={save} className="mt-4">
        <label className="block text-sm font-semibold" htmlFor="seats-to-add">Seats to add</label>
        <input id="seats-to-add" name="seats" type="number" min="1" max={MAX_SEATS} step="1"
          required autoFocus disabled={pending || started}
          className="mt-1 w-36 rounded-lg border border-stone-300 px-3 py-2" />
        <div className="mt-4 flex flex-wrap gap-4">
          <button type="submit" disabled={pending || started}
            className="rounded-lg bg-emerald-900 px-4 py-2 font-semibold text-white disabled:opacity-60">
            {pending ? 'Adding…' : 'Add seats'}
          </button>
          <button type="button" disabled={pending} onClick={onCancel}
            className="px-2 font-semibold text-stone-700">Cancel</button>
        </div>
      </form>
    </section>
  );
}
