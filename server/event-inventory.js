import { isSeatCount, MAX_SEATS } from '../shared/seat-count.js';
import { ActionError } from './action-error.js';
import { inTransaction } from './database.js';

export async function lockEventInventory(client, eventId) {
  const { rows: [event] } = await client.query(
    'SELECT ticket_price_minor, seats_available FROM events WHERE id = $1 FOR UPDATE', [eventId],
  );
  return event;
}

export async function assertEventIsUpcoming(client, eventId) {
  const { rows: [{ started }] } = await client.query(
    'SELECT starts_at <= clock_timestamp() AS started FROM events WHERE id = $1', [eventId],
  );
  if (started) throw new ActionError(409, 'This event has already started.');
}

export async function addEventSeats(pool, eventId, seats) {
  if (!isSeatCount(seats, 1)) {
    throw new ActionError(400, 'Seats to add must be a whole number from 1 to 2,147,483,647.');
  }
  return inTransaction(pool, async client => {
    const inventory = await lockEventInventory(client, eventId);
    if (!inventory) throw new ActionError(404, 'Event not found.');
    await assertEventIsUpcoming(client, eventId);
    if (inventory.seats_available === null || inventory.ticket_price_minor === null) {
      throw new ActionError(409, 'Seat inventory and ticket price must be configured first.');
    }
    const { rows: [event] } = await client.query(`
      UPDATE events SET seats_available = seats_available + $2
      WHERE id = $1 AND seats_available::bigint + $2 + (
        SELECT COALESCE(SUM(tickets), 0) FROM bookings WHERE event_id = $1 AND status = 'confirmed'
      ) <= $3
      RETURNING id, seats_available AS "seatsAvailable"
    `, [eventId, seats, MAX_SEATS]);
    if (!event) throw new ActionError(409, 'Total event capacity cannot exceed 2,147,483,647 seats.');
    return event;
  });
}
