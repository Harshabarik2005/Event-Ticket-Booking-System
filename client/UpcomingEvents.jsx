import { useEffect, useState } from 'react';
import { ApiError, authorizedRequest } from './api.js';
import { EventEditor } from './EventEditor.jsx';
import { EventFilters } from './EventFilters.jsx';
import { EventCard, formatPrice } from './EventCard.jsx';
import { TicketBookingForm } from './TicketBookingForm.jsx';

export function UpcomingEvents({ token, onSessionExpired }) {
  const [role, setRole] = useState(null);
  const [events, setEvents] = useState(null);
  const [error, setError] = useState('');
  const [editor, setEditor] = useState(null);
  const [bookingEvent, setBookingEvent] = useState(null);
  const [bookingError, setBookingError] = useState('');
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
    setBookingEvent(null);
    setBookingError('');
    setNotice(message);
    setRevision(revision => revision + 1);
  }

  function openEditor(event) {
    setBookingEvent(null);
    setEditor(event);
  }

  function openBooking(event) {
    setEditor(null);
    setNotice('');
    setBookingError('');
    setBookingEvent(event);
  }

  function confirmed(receipt, eventName) {
    const quantity = receipt.tickets === 1 ? '1 ticket' : receipt.tickets + ' tickets';
    saved('Booking confirmed for ' + eventName + '. ' + quantity + ' · ' + formatPrice(receipt.totalPrice));
  }

  function bookingUnavailable(message) {
    setBookingEvent(null);
    setBookingError(message);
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
          <button type="button" onClick={() => openEditor({})} className="rounded-lg bg-emerald-900 px-4 py-2 font-semibold text-white">
            Create event
          </button>
        )}
      </div>
      {notice && <p role="status" className="mt-4 text-emerald-800">{notice}</p>}
      {bookingError && <p role="alert" className="mt-4 text-red-800">{bookingError}</p>}
      {deleteError && <p role="alert" className="mt-4 text-red-800">{deleteError}</p>}
      {editor && (
        <EventEditor key={editor.id ?? 'new'} token={token} record={editor}
          onCancel={() => setEditor(null)} onSaved={saved} onSessionExpired={onSessionExpired} />
      )}
      {bookingEvent && (
        <TicketBookingForm key={bookingEvent.id} event={bookingEvent} token={token}
          onCancel={() => setBookingEvent(null)} onConfirmed={confirmed} onUnavailable={bookingUnavailable}
          onSessionExpired={onSessionExpired} />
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
          <EventCard event={event} key={event.id} onEdit={role === 'admin' ? openEditor : undefined}
            onDelete={remove} onBook={openBooking} deleting={deleting} />
        ))}
      </div>
    </section>
  );
}
