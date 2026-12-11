import { useEffect, useState } from 'react';
import { ApiError, authorizedRequest } from './api.js';
import { EventEditor } from './EventEditor.jsx';
import { EventFilters } from './EventFilters.jsx';

const eventDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });

function EventCard({ event, onEdit, onDelete, deleting }) {
  return (
    <article aria-label={event.name} className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-xl font-bold text-emerald-950">{event.name}</h2>
        {event.ticketPrice !== null && <p className="font-semibold text-emerald-900">{currency.format(event.ticketPrice)}</p>}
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

export function UpcomingEvents({ token, onSessionExpired }) {
  const [role, setRole] = useState(null);
  const [events, setEvents] = useState(null);
  const [error, setError] = useState('');
  const [editor, setEditor] = useState(null);
  const [notice, setNotice] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [filters, setFilters] = useState(() => new URLSearchParams());
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    authorizedRequest(token, '/api/auth/me', { signal: controller.signal })
      .then(profile => setRole(profile.user.role))
      .catch(() => {});
    return () => controller.abort();
  }, [token]);

  useEffect(() => {
    const controller = new AbortController();
    setError('');
    setEvents(null);
    const path = filters.size ? '/api/events/search?' + filters.toString() : '/api/events';
    authorizedRequest(token, path, { signal: controller.signal }).then(events => {
      if (!controller.signal.aborted) setEvents(events);
    }).catch(error => {
      if (controller.signal.aborted) return;
      if (error instanceof ApiError && error.status === 401) {
        onSessionExpired();
        return;
      }
      setError(error instanceof ApiError && error.status === 400
        ? error.message
        : 'Could not load events. Try refreshing the page.');
    });
    return () => controller.abort();
  }, [token, onSessionExpired, revision, filters]);

  function saved(message) {
    setEditor(null);
    setNotice(message);
    setRevision(revision => revision + 1);
  }

  async function remove(event) {
    if (!window.confirm('Delete ' + event.name + '?')) return;
    setDeleteError('');
    setNotice('');
    setDeleting(true);
    try {
      await authorizedRequest(token, '/api/events/' + event.id, { method: 'DELETE' });
      saved('Event deleted.');
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onSessionExpired();
      else setDeleteError(error instanceof ApiError ? error.message : 'Could not delete the event. Try again.');
    } finally {
      setDeleting(false);
    }
  }

  return (
    <section className="mx-auto max-w-3xl">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-4xl font-bold tracking-tight text-emerald-950 sm:text-5xl">Upcoming events</h1>
        {role === 'admin' && !editor && (
          <button type="button" onClick={() => setEditor({})} className="rounded-lg bg-emerald-900 px-4 py-2 font-semibold text-white">
            Create event
          </button>
        )}
      </div>
      {notice && <p role="status" className="mt-4 text-emerald-800">{notice}</p>}
      {deleteError && <p role="alert" className="mt-4 text-red-800">{deleteError}</p>}
      {editor && (
        <EventEditor key={editor.id ?? 'new'} token={token} record={editor}
          onCancel={() => setEditor(null)} onSaved={saved} onSessionExpired={onSessionExpired} />
      )}
      <EventFilters onApply={setFilters} />
      <div className="mt-8 space-y-4">
        {error && <p role="alert" className="rounded-2xl border border-stone-200 bg-white p-6 text-red-800">{error}</p>}
        {!error && events === null && <p role="status">Loading upcoming events…</p>}
        {!error && events?.length === 0 && (
          <p className="rounded-2xl border border-stone-200 bg-white p-6 text-lg font-semibold text-stone-700">
            {filters.size ? 'No events match these filters.' : 'No upcoming events yet.'}
          </p>
        )}
        {!error && events?.map(event => (
          <EventCard event={event} key={event.id} onEdit={role === 'admin' ? setEditor : undefined}
            onDelete={remove} deleting={deleting} />
        ))}
      </div>
    </section>
  );
}
