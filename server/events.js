import { Router } from 'express';
import { requireAdmin, requireSession } from './sessions.js';

const eventColumns = `
  id, code, name, venue, category, starts_at AS "startsAt",
  ticket_price_minor::float / 100 AS "ticketPrice", seats_available AS "seatsAvailable"
`;

function eventValues(details) {
  return [
    details.code.trim().toUpperCase(), details.name.trim(), details.venue.trim(),
    details.category.trim(), details.startsAt, Math.round(details.ticketPrice * 100), details.seatsAvailable,
  ];
}

export function createEventsRouter(pool) {
  const router = Router();
  router.use(requireSession(pool));

  router.get('/', async (req, res) => {
    const { rows } = await pool.query(`
      SELECT ${eventColumns} FROM events WHERE starts_at > now() ORDER BY starts_at, id
    `);
    res.json(rows);
  });

  router.post('/', requireAdmin, async (req, res) => {
    const { rows: [event] } = await pool.query(`
      INSERT INTO events (code, name, venue, category, starts_at, ticket_price_minor, seats_available)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      RETURNING ${eventColumns}
    `, eventValues(req.body));
    res.status(201).json(event);
  });

  return router;
}
