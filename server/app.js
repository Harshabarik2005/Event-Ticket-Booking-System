import express from 'express';
import { hashPassword } from './passwords.js';

export function createApp(pool) {
  const app = express();
  app.use(express.json());
  app.post('/api/auth/register', async (req, res) => {
    const email = req.body.email.trim().toLowerCase();
    const hash = await hashPassword(req.body.password);
    const { rows } = await pool.query(
      'INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id, email',
      [email, hash],
    );
    res.status(201).json({ user: rows[0] });
  });
  return app;
}
