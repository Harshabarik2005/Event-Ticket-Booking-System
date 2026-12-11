import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { once } from 'node:events';
import { createApp } from '../server/app.js';
import { migrate } from '../server/database.js';
import { createTestDatabase } from './support/database.js';

let database;
let server;
let baseUrl;

before(async () => {
  database = await createTestDatabase();
  await migrate(database.pool);
  server = createApp(database.pool).listen(0, '127.0.0.1');
  await once(server, 'listening');
  baseUrl = 'http://127.0.0.1:' + server.address().port;
});

after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  if (database) await database.close();
});

function post(path, body) {
  return fetch(baseUrl + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const registration = { email: '  Sam@Example.org  ', password: 'my ticket password' };

test('R1: registration persists a normalized email and a password hash and returns public fields', async () => {
  const response = await post('/api/auth/register', registration);
  assert.equal(response.status, 201);
  const { user } = await response.json();
  assert.ok(user.id);
  assert.deepEqual(user, { id: user.id, email: 'sam@example.org' });
  const { rows } = await database.pool.query('SELECT email, password_hash FROM users WHERE id = $1', [user.id]);
  assert.equal(rows[0].email, user.email);
  assert.ok(rows[0].password_hash);
  assert.ok(!rows[0].password_hash.includes(registration.password));
});
