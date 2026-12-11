import express from 'express';
import { hashPassword } from './passwords.js';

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
  app.post('/api/auth/login', (req, res) => {
    res.status(401).json({ error: 'Email or password is incorrect.' });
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
