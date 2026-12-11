import { BookingError, assertEventIsUpcoming, lockEventInventory } from './bookings.js';
import { inTransaction } from './database.js';

export async function addEventSeats(pool, eventId, seats) {
  if (!Number.isInteger(seats) || seats < 1 || seats > 2147483647) {
    throw new BookingError(400, 'Seats to add must be a whole number from 1 to 2,147,483,647.');
  }
  return inTransaction(pool, async client => {
    const inventory = await lockEventInventory(client, eventId);
    if (!inventory) throw new BookingError(404, 'Event not found.');
    await assertEventIsUpcoming(client, eventId);
    if (inventory.seats_available === null || inventory.ticket_price_minor === null) {
      throw new BookingError(409, 'Seat inventory and ticket price must be configured first.');
    }
    const { rows: [event] } = await client.query(`
      UPDATE events SET seats_available = seats_available + $2
      WHERE id = $1 AND seats_available::bigint + $2 + (
        SELECT COALESCE(SUM(tickets), 0) FROM bookings WHERE event_id = $1 AND status = 'confirmed'
      ) <= 2147483647
      RETURNING id, seats_available AS "seatsAvailable"
    `, [eventId, seats]);
    if (!event) throw new BookingError(409, 'Total event capacity cannot exceed 2,147,483,647 seats.');
    return event;
  });
}
