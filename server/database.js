export async function migrate(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      email text NOT NULL UNIQUE,
      password_hash text NOT NULL
    )
  `);
  await pool.query(`
    ALTER TABLE users
      ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
      ADD COLUMN IF NOT EXISTS admin_invite_hash text,
      ADD COLUMN IF NOT EXISTS admin_invite_expires_at timestamptz
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS auth_limits (
      key text PRIMARY KEY,
      attempts integer NOT NULL,
      expires_at timestamptz NOT NULL
    );
    CREATE INDEX IF NOT EXISTS auth_limits_expiry ON auth_limits (expires_at);
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash text PRIMARY KEY,
      user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
      expires_at timestamptz NOT NULL
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS events (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      name text NOT NULL,
      starts_at timestamptz NOT NULL
    )
  `);
  await pool.query(`
    ALTER TABLE events
      ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1,
      ADD COLUMN IF NOT EXISTS code text,
      ADD COLUMN IF NOT EXISTS venue text,
      ADD COLUMN IF NOT EXISTS category text,
      ADD COLUMN IF NOT EXISTS ticket_price_minor integer CHECK (ticket_price_minor BETWEEN 0 AND 999999999),
      ADD COLUMN IF NOT EXISTS seats_available integer CHECK (seats_available >= 0);
    CREATE UNIQUE INDEX IF NOT EXISTS events_code_unique ON events (code);
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS bookings (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
      event_id uuid NOT NULL REFERENCES events (id) ON DELETE RESTRICT,
      tickets integer NOT NULL CHECK (tickets > 0),
      unit_price_minor integer NOT NULL CHECK (unit_price_minor BETWEEN 0 AND 999999999),
      total_price_minor bigint GENERATED ALWAYS AS (unit_price_minor::bigint * tickets) STORED,
      booked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
      status text NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed', 'cancelled'))
    );
    CREATE INDEX IF NOT EXISTS bookings_event_id_index ON bookings (event_id);
    CREATE INDEX IF NOT EXISTS bookings_user_history_index ON bookings (user_id, booked_at DESC, id DESC);
  `);
  await pool.query(`
    ALTER TABLE bookings ADD COLUMN IF NOT EXISTS request_id uuid;
    CREATE UNIQUE INDEX IF NOT EXISTS bookings_request_unique
      ON bookings (user_id, event_id, request_id) WHERE request_id IS NOT NULL;
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS seat_additions (
      event_id uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      admin_id uuid NOT NULL REFERENCES users(id),
      request_id uuid NOT NULL,
      PRIMARY KEY (event_id, admin_id, request_id)
    )
  `);
}

export async function inTransaction(pool, work) {
  const client = await pool.connect();
  let discard;
  try {
    await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      discard = rollbackError;
    }
    throw error;
  } finally {
    client.release(discard);
  }
}
