import { useEffect, useState } from 'react';
import { ApiError, authorizedRequest } from './api.js';
import { EventCard } from './EventCard.jsx';
import { AddSeatsForm } from './AddSeatsForm.jsx';
import { EventEditor } from './EventEditor.jsx';
import { EventFilters } from './EventFilters.jsx';
import { TicketBookingForm } from './TicketBookingForm.jsx';
import { formatPrice } from './price.js';

export function UpcomingEvents({ token, onSessionExpired }) {
  const [role, setRole] = useState(null);
  const [profileError, setProfileError] = useState(false);
  const [profileAttempt, setProfileAttempt] = useState(0);
  const [events, setEvents] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [activeForm, setActiveForm] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [filters, setFilters] = useState(() => new URLSearchParams());
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setRole(null);
    setProfileError(false);
    authorizedRequest(token, '/api/auth/me', { signal: controller.signal })
      .then(profile => {
        if (!controller.signal.aborted) setRole(profile.user.role);
      })
      .catch(error => {
        if (controller.signal.aborted) return;
        if (error instanceof ApiError && error.status === 401) onSessionExpired();
        else setProfileError(true);
      });
    return () => controller.abort();
  }, [token, onSessionExpired, profileAttempt]);

  useEffect(() => {
    const controller = new AbortController();
    setLoadError('');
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
      setLoadError(error instanceof ApiError && error.status === 400
        ? error.message
        : 'Could not load events. Try refreshing the page.');
    });
    return () => controller.abort();
  }, [token, onSessionExpired, revision, filters]);

  function openForm(kind, event) {
    setFeedback(null);
    setActiveForm({ kind, event });
  }

  function closeForm() {
    setActiveForm(null);
  }

  function finishAction(message, isError = false) {
    closeForm();
    setFeedback({ message, isError });
    setRevision(revision => revision + 1);
  }

  function bookingConfirmed(receipt, eventName) {
    const quantity = receipt.tickets === 1 ? '1 ticket' : receipt.tickets + ' tickets';
    finishAction('Booking confirmed for ' + eventName + '. ' + quantity + ' · ' + formatPrice(receipt.totalPrice));
  }

  async function remove(event) {
    if (!window.confirm('Delete ' + event.name + '?')) return;
    setFeedback(null);
    setDeleting(true);
    try {
      await authorizedRequest(token, '/api/events/' + event.id, { method: 'DELETE' });
      finishAction('Event deleted.');
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        onSessionExpired();
      } else {
        const message = error instanceof ApiError ? error.message : 'Could not delete the event. Try again.';
        setFeedback({ message, isError: true });
      }
    } finally {
      setDeleting(false);
    }
  }

  const showAdminActions = role === 'admin' && !activeForm;

  return (
    <section className="mx-auto max-w-3xl">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-4xl font-bold tracking-tight text-emerald-950 sm:text-5xl">Upcoming events</h1>
        {showAdminActions && (
          <button type="button" disabled={deleting} onClick={() => openForm('editor', {})}
            className="rounded-lg bg-emerald-900 px-4 py-2 font-semibold text-white disabled:opacity-60">
            Create event
          </button>
        )}
      </div>
      {profileError && (
        <div className="mt-4">
          <p role="alert" className="text-red-800">Could not load your account permissions.</p>
          <button type="button" onClick={() => setProfileAttempt(attempt => attempt + 1)}
            className="font-semibold text-emerald-800 underline underline-offset-4">Retry permissions</button>
        </div>
      )}
      {feedback && (
        <p role={feedback.isError ? 'alert' : 'status'} className={feedback.isError ? 'mt-4 text-red-800' : 'mt-4 text-emerald-800'}>
          {feedback.message}
        </p>
      )}
      {activeForm?.kind === 'editor' && (
        <EventEditor key={activeForm.event.id ?? 'new'} token={token} record={activeForm.event}
          onCancel={closeForm} onSaved={finishAction} onSessionExpired={onSessionExpired} />
      )}
      {activeForm?.kind === 'booking' && (
        <TicketBookingForm key={activeForm.event.id} token={token} event={activeForm.event}
          onCancel={closeForm} onConfirmed={bookingConfirmed} onUnavailable={message => finishAction(message, true)}
          onSessionExpired={onSessionExpired} />
      )}
      {activeForm?.kind === 'seats' && (
        <AddSeatsForm key={activeForm.event.id} token={token} event={activeForm.event}
          onCancel={closeForm} onSaved={finishAction} onSessionExpired={onSessionExpired} />
      )}
      <EventFilters onApply={setFilters} />
      <div className="mt-8 space-y-4">
        {loadError && <p role="alert" className="rounded-2xl border border-stone-200 bg-white p-6 text-red-800">{loadError}</p>}
        {!loadError && events === null && <p role="status">Loading upcoming events…</p>}
        {!loadError && events?.length === 0 && (
          <p className="rounded-2xl border border-stone-200 bg-white p-6 text-lg font-semibold text-stone-700">
            {filters.size ? 'No events match these filters.' : 'No upcoming events yet.'}
          </p>
        )}
        {!loadError && events?.map(event => (
          <EventCard event={event} key={event.id}
            onEdit={showAdminActions ? event => openForm('editor', event) : undefined}
            onAddSeats={showAdminActions ? event => openForm('seats', event) : undefined}
            onBook={!activeForm && !deleting ? event => openForm('booking', event) : undefined}
            onDelete={remove} deleting={deleting} />
        ))}
      </div>
    </section>
  );
}
