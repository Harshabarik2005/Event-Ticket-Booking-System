import express from 'express';
import { randomBytes, createHash } from 'node:crypto';
import { hashPassword, matchesPassword } from './passwords.js';

function tokenDigest(token) {
  return createHash('sha256').update(token).digest('hex');
}

function normalizeEmail(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

export function createApp(pool) {
  const app = express();
  app.use(express.json());
  app.post('/api/auth/register', async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    const password = req.body?.password;
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Enter a valid email address.' });
    }
    if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
      return res.status(400).json({ error: 'Use a password between 8 and 128 characters.' });
    }
    const hash = await hashPassword(password);
    const { rows } = await pool.query(
      'INSERT INTO users (email, password_hash) VALUES ($1, $2) ON CONFLICT (email) DO NOTHING RETURNING id, email',
      [email, hash],
    );
    if (!rows.length) return res.status(409).json({ error: 'An account already uses this email.' });
    res.status(201).json({ user: rows[0] });
  });
  app.post('/api/auth/login', async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    const password = req.body?.password;
    if (!email || typeof password !== 'string' || password.length > 128) {
      return res.status(401).json({ error: 'Email or password is incorrect.' });
    }
    const { rows: [user] } = await pool.query('SELECT id, password_hash FROM users WHERE email = $1', [email]);
    const matches = await matchesPassword(password, user?.password_hash);
    if (!user || !matches) {
      return res.status(401).json({ error: 'Email or password is incorrect.' });
    }
    const token = randomBytes(32).toString('base64url');
    await pool.query(
      "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + interval '1 hour')",
      [tokenDigest(token), user.id],
    );
    res.set('Cache-Control', 'no-store').json({ token });
  });
  app.get('/api/events', async (req, res, next) => {
    const token = /^Bearer ([a-zA-Z0-9_-]{43})$/i.exec(req.get('Authorization') ?? '')?.[1];
    if (token) {
      const { rowCount } = await pool.query(
        'SELECT user_id FROM sessions WHERE token_hash = $1 AND expires_at > now()',
        [tokenDigest(token)],
      );
      if (rowCount) return next();
    }
    res.set('WWW-Authenticate', 'Bearer').status(401).json({ error: 'Sign in to view events.' });
  });
  app.get('/api/events', async (req, res) => {
    const { rows } = await pool.query(`
      SELECT id, name, starts_at AS "startsAt" FROM events
      WHERE starts_at > now() ORDER BY starts_at, id
    `);
    res.json(rows);
  });
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Send a valid JSON request.' });
    }
    console.error(error.message);
    res.status(500).json({ error: 'Something went wrong. Try again.' });
  });
  return app;
}
