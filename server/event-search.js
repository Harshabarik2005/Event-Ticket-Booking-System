import { EventInputError, priceInPaise, validCalendarDate } from './event-input.js';

function filterText(value, field, limit) {
  if (value === undefined) return '';
  if (typeof value !== 'string' || value.length > limit || value.includes('\0')) {
    throw new EventInputError(field + ' filter must be ' + limit + ' characters or fewer.');
  }
  return value.trim();
}

function filterDate(value, field) {
  if (value === undefined || value === '') return '';
  if (!validCalendarDate(value)) throw new EventInputError(field + ' must be a valid UTC calendar date.');
  return value;
}

function filterPrice(value, field) {
  if (value === undefined || value === '') return null;
  if (typeof value !== 'string' || !/^\d{1,7}(?:\.\d{1,2})?$/.test(value)) {
    throw new EventInputError(field + ' must be a nonnegative price with at most two decimal places.');
  }
  return priceInPaise(Number(value), field);
}

export function upcomingQuery(query) {
  const name = filterText(query.name, 'Name', 120);
  const venue = filterText(query.venue, 'Venue', 120);
  const category = filterText(query.category, 'Category', 50);
  const fromDate = filterDate(query.fromDate, 'From date');
  const toDate = filterDate(query.toDate, 'To date');
  const minPrice = filterPrice(query.minPrice, 'Minimum price');
  const maxPrice = filterPrice(query.maxPrice, 'Maximum price');
  if (fromDate && toDate && fromDate > toDate) {
    throw new EventInputError('From date must be on or before to date.');
  }
  if (minPrice !== null && maxPrice !== null && minPrice > maxPrice) {
    throw new EventInputError('Minimum price must be at or below maximum price.');
  }

  const conditions = ['starts_at > now()'];
  const values = [];
  function add(value, condition) {
    values.push(value);
    conditions.push(condition('$' + values.length));
  }
  if (name) add(name, param => `strpos(lower(name), lower(${param})) > 0`);
  if (venue) add(venue, param => `strpos(lower(venue), lower(${param})) > 0`);
  if (category) add(category, param => `lower(category) = lower(${param})`);
  if (fromDate) add(fromDate, param => `starts_at >= (${param}::date::timestamp AT TIME ZONE 'UTC')`);
  if (toDate) add(toDate, param => `starts_at < ((${param}::date + 1)::timestamp AT TIME ZONE 'UTC')`);
  if (minPrice !== null) add(minPrice, param => `ticket_price_minor >= ${param}`);
  if (maxPrice !== null) add(maxPrice, param => `ticket_price_minor <= ${param}`);
  return { where: conditions.join(' AND '), values };
}
