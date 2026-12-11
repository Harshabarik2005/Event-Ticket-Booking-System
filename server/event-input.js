import { isSeatCount } from '../shared/seat-count.js';

export class EventInputError extends Error {}

function requiredText(value, field, limit) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text || text.length > limit || text.includes('\0')) {
    throw new EventInputError(field + ' is required and must be ' + limit + ' characters or fewer.');
  }
  return text;
}

export function validCalendarDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000-')) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function startsAt(value) {
  if (typeof value === 'string') {
    const match = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(value);
    if (match && validCalendarDate(match[1])) {
      const date = new Date(value);
      if (Number.isFinite(date.getTime())) return date.toISOString();
    }
  }
  throw new EventInputError('Start time must be a valid date and time with a timezone.');
}

export function priceInPaise(value, field = 'Ticket price') {
  if (typeof value !== 'number' || !/^\d{1,7}(?:\.\d{1,2})?$/.test(String(value))) {
    throw new EventInputError(field + ' must be from 0 to 9,999,999.99 with at most two decimal places.');
  }
  return Math.round(value * 100);
}

export function eventValues(details = {}) {
  const code = requiredText(details?.code, 'Event code', 48);
  if (!/^[a-z0-9_-]+$/i.test(code)) {
    throw new EventInputError('Event code can contain letters, numbers, hyphens, and underscores.');
  }
  const name = requiredText(details.name, 'Name', 120);
  const venue = requiredText(details.venue, 'Venue', 120);
  const category = requiredText(details.category, 'Category', 50);
  const start = startsAt(details.startsAt);
  const price = priceInPaise(details.ticketPrice);
  const seats = details.seatsAvailable;
  if (!isSeatCount(seats)) {
    throw new EventInputError('Available seats must be a whole number from 0 to 2,147,483,647.');
  }
  return [code.toUpperCase(), name, venue, category, start, price, seats];
}
