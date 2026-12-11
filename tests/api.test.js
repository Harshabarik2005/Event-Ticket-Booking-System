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

test('R2: registration rejects invalid details without creating accounts', async () => {
  const before = await database.pool.query('SELECT count(*) FROM users');
  const invalid = [
    {},
    { email: 'bad-address', password: 'valid password' },
    { email: 'short@example.org', password: 'short' },
    { email: 'long@example.org', password: 'x'.repeat(129) },
    { email: 'type@example.org', password: 12345678 },
  ];
  for (const body of invalid) {
    const response = await post('/api/auth/register', body);
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /email|password/i);
  }
  const after = await database.pool.query('SELECT count(*) FROM users');
  assert.deepEqual(after.rows, before.rows);
});

test('R3: equivalent email addresses identify one account even under concurrent registration', async () => {
  const credentials = { email: 'Duplicate@example.org', password: 'original password' };
  const original = await post('/api/auth/register', credentials);
  assert.equal(original.status, 201);
  const originalHash = await database.pool.query('SELECT password_hash FROM users WHERE email = $1', ['duplicate@example.org']);
  const duplicate = await post('/api/auth/register', {
    email: '  DUPLICATE@example.org ', password: 'replacement password',
  });
  assert.equal(duplicate.status, 409);
  assert.match((await duplicate.json()).error, /account|email/i);
  const currentHash = await database.pool.query('SELECT password_hash FROM users WHERE email = $1', ['duplicate@example.org']);
  assert.deepEqual(currentHash.rows, originalHash.rows);
  const competing = await Promise.all([
    post('/api/auth/register', { ...credentials, email: 'race@example.org' }),
    post('/api/auth/register', { ...credentials, email: ' Race@Example.org ' }),
  ]);
  assert.deepEqual(competing.map(response => response.status).sort(), [201, 409]);
});

test('L2: wrong passwords and unknown emails receive the same error and no token', async () => {
  const credentials = { email: 'login-errors@example.org', password: 'valid password' };
  assert.equal((await post('/api/auth/register', credentials)).status, 201);
  const wrong = await post('/api/auth/login', { ...credentials, password: 'wrong password' });
  const unknown = await post('/api/auth/login', { ...credentials, email: 'unknown@example.org' });
  assert.equal(wrong.status, 401);
  assert.equal(unknown.status, 401);
  const error = await wrong.json();
  assert.deepEqual(error, { error: 'Email or password is incorrect.' });
  assert.deepEqual(await unknown.json(), error);
});
