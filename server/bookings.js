import { inTransaction } from './database.js';
import { ActionError } from './action-error.js';
import { assertEventIsUpcoming, lockEventInventory } from './event-inventory.js';
import { isSeatCount } from '../shared/seat-count.js';
import { isUuid } from './ids.js';

const totalPrice = '(total_price_minor * 0.01)::numeric(20, 2)::text AS "totalPrice"';

export async function findUserBookings(pool, userId) {
  const { rows } = await pool.query(`
    SELECT b.id, b.event_id AS "eventId", e.name AS "eventName", e.starts_at AS "startsAt",
      b.booked_at AS "bookedAt", b.tickets, b.status,
      ${totalPrice},
      (b.status = 'confirmed' AND e.starts_at > statement_timestamp()) AS "canCancel"
    FROM bookings AS b
    JOIN events AS e ON e.id = b.event_id
    WHERE b.user_id = $1
    ORDER BY b.booked_at DESC, b.id DESC
  `, [userId]);
  return rows;
}

export async function cancelBooking(pool, bookingId, userId) {
  return inTransaction(pool, async client => {
    const { rows: [owned] } = await client.query(
      'SELECT event_id FROM bookings WHERE id = $1 AND user_id = $2', [bookingId, userId],
    );
    if (!owned) throw new ActionError(404, 'Booking not found.');
    await lockEventInventory(client, owned.event_id);
    await assertEventIsUpcoming(client, owned.event_id);

    const { rows: [cancelled] } = await client.query(`
      UPDATE bookings SET status = 'cancelled'
      WHERE id = $1 AND user_id = $2 AND status = 'confirmed'
      RETURNING id, status, tickets
    `, [bookingId, userId]);
    if (!cancelled) throw new ActionError(409, 'This booking has already been cancelled.');
    await client.query(
      'UPDATE events SET seats_available = seats_available + $2 WHERE id = $1', [owned.event_id, cancelled.tickets],
    );
    return { id: cancelled.id, status: cancelled.status };
  });
}

export async function bookTickets(pool, eventId, userId, tickets, {requestId, expectedUnitPriceMinor} = {}) {
  if (!isSeatCount(tickets, 1)) {
    throw new ActionError(400, 'Tickets must be a whole number from 1 to 2,147,483,647.');
  }

  if (requestId !== undefined && (typeof requestId !== 'string' || !isUuid(requestId))) {
  throw new ActionError(400, 'Booking request ID must be a UUID.');
  }

  return inTransaction(pool, async client => {
    const event = await lockEventInventory(client, eventId);
    if (!event) throw new ActionError(404, 'Event not found.');
    if (requestId !== undefined) {
      const prior = await client.query(`
      SELECT 1
      FROM bookings
      WHERE user_id = $1 AND event_id = $2 AND request_id = $3
      `, [userId, eventId, requestId]);
      if (prior.rowCount > 0) {
        throw new ActionError(409, 'This request already created a booking. Check My Bookings.');
      }
    }
    await assertEventIsUpcoming(client, eventId);
    if (event.seats_available === null || event.ticket_price_minor === null) {
      throw new ActionError(409, 'Ticket booking is unavailable for this event.');
    }
    if (expectedUnitPriceMinor !== undefined && expectedUnitPriceMinor !== event.ticket_price_minor) {
      throw new ActionError(409, 'The ticket price changed. Review the new price and confirm again.');
    }
    if (event.seats_available < tickets) throw new ActionError(409, 'Not enough seats are available.');

    const { rows: [inventory] } = await client.query(
      'UPDATE events SET seats_available = seats_available - $2 WHERE id = $1 RETURNING seats_available',
      [eventId, tickets],
    );
    const { rows: [booking] } = await client.query(`
      INSERT INTO bookings (event_id, user_id, tickets, unit_price_minor, request_id)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING id, user_id AS "userId", event_id AS "eventId", tickets, status,
      booked_at AS "bookedAt", ${totalPrice}
      `, [eventId, userId, tickets, event.ticket_price_minor, requestId ?? null]
    );
    return { ...booking, seatsAvailable: inventory.seats_available };
  });
}
