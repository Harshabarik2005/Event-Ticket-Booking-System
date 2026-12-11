export async function migrate(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      email text NOT NULL UNIQUE,
      password_hash text NOT NULL
    )
  `);
  await pool.query(`
    ALTER TABLE users ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'user'
      CHECK (role IN ('user', 'admin'))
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
      ADD COLUMN IF NOT EXISTS code text,
      ADD COLUMN IF NOT EXISTS venue text,
      ADD COLUMN IF NOT EXISTS category text,
      ADD COLUMN IF NOT EXISTS ticket_price_minor integer CHECK (ticket_price_minor BETWEEN 0 AND 999999999),
      ADD COLUMN IF NOT EXISTS seats_available integer CHECK (seats_available >= 0);
    CREATE UNIQUE INDEX IF NOT EXISTS events_code_unique ON events (code);
  `);
}
