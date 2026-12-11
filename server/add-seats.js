import { BookingError } from './bookings.js';

export async function addEventSeats(pool, eventId, seats) {
  if (!Number.isInteger(seats) || seats < 1 || seats > 2147483647) {
    throw new BookingError(400, 'Seats to add must be a whole number from 1 to 2,147,483,647.');
  }
  const { rows: [event] } = await pool.query(`
    UPDATE events SET seats_available = seats_available + $2
    WHERE id = $1
    RETURNING id, seats_available AS "seatsAvailable"
  `, [eventId, seats]);
  if (!event) throw new BookingError(404, 'Event not found.');
  return event;
}
