import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import { once } from 'node:events';
import { createApp } from '../server/app.js';
import { issueAdminInvite } from '../server/admin.js';
import { migrate } from '../server/database.js';
import { createTestDatabase } from './support/database.js';

let database;
let server;
let baseUrl;

before(async () => {
  database = await createTestDatabase();
  await migrate(database.pool);
  server = createApp(database.pool, { loginAccount: 3, loginSource: 10, registerSource: 8 }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  baseUrl = 'http://127.0.0.1:' + server.address().port;
});

beforeEach(async () => {
  await database.pool.query('TRUNCATE TABLE auth_limits, seat_additions, bookings, sessions, events, users');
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

test('L1: valid login issues an expiring bearer token and stores only its digest', async () => {
  const password = '  exact password  ';
  const register = await post('/api/auth/register', { email: 'signin@example.org', password });
  const { user } = await register.json();
  const login = await post('/api/auth/login', { email: ' SIGNIN@example.org ', password });
  assert.equal(login.status, 200);
  const { token } = await login.json();
  assert.match(token, /^[a-zA-Z0-9_-]{43}$/);
  const tokenHash = createHash('sha256').update(token).digest('hex');
  const { rows } = await database.pool.query(
    'SELECT token_hash, user_id, expires_at FROM sessions WHERE user_id = $1', [user.id],
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].token_hash, tokenHash);
  assert.ok(rows[0].expires_at > new Date(Date.now() + 59 * 60 * 1000));
  assert.ok(rows[0].expires_at <= new Date(Date.now() + 60 * 60 * 1000));
  const trimmed = await post('/api/auth/login', { email: user.email, password: password.trim() });
  assert.equal(trimmed.status, 401);
});

async function signInAs(email) {
  const credentials = { email, password: 'known password' };
  assert.equal((await post('/api/auth/register', credentials)).status, 201);
  const login = await post('/api/auth/login', credentials);
  assert.equal(login.status, 200);
  return (await login.json()).token;
}

function getEvents(token) {
  const headers = token ? { Authorization: 'Bearer ' + token } : {};
  return fetch(baseUrl + '/api/events', { headers });
}

test('D1: missing, invalid, and expired sessions cannot list events', async () => {
  assert.equal((await getEvents()).status, 401);
  assert.equal((await getEvents('a'.repeat(43))).status, 401);
  const token = await signInAs('expired@example.org');
  const digest = createHash('sha256').update(token).digest('hex');
  await database.pool.query("UPDATE sessions SET expires_at = now() - interval '1 second' WHERE token_hash = $1", [digest]);
  const expired = await getEvents(token);
  assert.equal(expired.status, 401);
  assert.match((await expired.json()).error, /sign in/i);
});

test('L3: signing out revokes only the current session', async () => {
  const credentials = {
    email: 'logout-sessions@example.org',
    password: 'two independent logins',
  };
  assert.equal((await post('/api/auth/register', credentials)).status, 201);

  async function login() {
    const response = await post('/api/auth/login', credentials);
    assert.equal(response.status, 200);
    return (await response.json()).token;
  }

  const first = await login();
  const second = await login();
  assert.notEqual(first, second);
  assert.equal((await getEvents(first)).status, 200);
  assert.equal((await getEvents(second)).status, 200);

  const logout = await fetch(baseUrl + '/api/auth/logout', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + first },
  });

  assert.equal(logout.status, 204);
  assert.equal(await logout.text(), '');
  assert.equal((await getEvents(first)).status, 401);
  assert.equal((await getEvents(second)).status, 200);
});

test('D3: only strictly future events appear in the upcoming list', async () => {
  const token = await signInAs('upcoming@example.org');
  await database.pool.query("INSERT INTO events (name, starts_at) VALUES ('Past', now() - interval '1 day'), ('Started', now())");
  assert.deepEqual(await (await getEvents(token)).json(), []);
  await database.pool.query("INSERT INTO events (name, starts_at) VALUES ('Later', now() + interval '2 days'), ('Tomorrow', now() + interval '1 day')");
  const events = await (await getEvents(token)).json();
  assert.deepEqual(events.map(event => event.name), ['Tomorrow', 'Later']);
  assert.ok(events.every(event => event.id && new Date(event.startsAt) > new Date()));
});

test('D2: a signed-in user receives an empty array when there are no events', async () => {
  const token = await signInAs('empty-events@example.org');
  const response = await getEvents(token);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), []);
});

function redeemInvite(token, code) {
  return fetch(baseUrl + '/api/auth/admin-invite', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
  });
}

test('A1: registration cannot grant admin access and promotion changes the stored role', async () => {
  const credentials = { email: 'first-admin@example.org', password: 'an admin test password' };
  const registered = await post('/api/auth/register', { ...credentials, role: 'admin' });
  assert.equal(registered.status, 201);
  const { user } = await registered.json();
  const login = await post('/api/auth/login', credentials);
  const { token } = await login.json();
  const profile = () => fetch(baseUrl + '/api/auth/me', { headers: { Authorization: 'Bearer ' + token } });
  const regular = await profile();
  assert.equal(regular.status, 200);
  assert.deepEqual(await regular.json(), { user: { ...user, role: 'user' } });

  assert.equal(await issueAdminInvite(database.pool, 'missing@example.org'), null);
  const invite = await issueAdminInvite(database.pool, ' FIRST-ADMIN@example.org ');
  assert.equal((await redeemInvite(token, invite.code)).status, 204);
  assert.deepEqual(await (await profile()).json(), { user: { ...user, role: 'admin' } });
});

async function signInAsAdmin(email) {
  const credentials = { email, password: 'an admin test password' };
  assert.equal((await post('/api/auth/register', credentials)).status, 201);
  await database.pool.query("UPDATE users SET role = 'admin' WHERE email = $1", [email]);
  const response = await post('/api/auth/login', credentials);
  assert.equal(response.status, 200);
  return (await response.json()).token;
}

function eventRequest(method, path, token, body) {
  const headers = token ? { Authorization: 'Bearer ' + token } : {};
  if (body) headers['Content-Type'] = 'application/json';
  return fetch(baseUrl + '/api/events' + path, {
    method, headers, body: body ? JSON.stringify(body) : undefined,
  });
}

function eventDetails(code, changes = {}) {
  return {
    code, name: 'Riverside Jazz', venue: 'Main Hall', category: 'Concert',
    startsAt: new Date(Date.now() + 36 * 60 * 60 * 1000).toISOString(),
    ticketPrice: 295.75, seatsAvailable: 40, ...changes,
  };
}

async function publish(token, details) {
  const response = await eventRequest('POST', '', token, details);
  assert.equal(response.status, 201);
  return response.json();
}

test('E1: an admin publishes an event that a signed-in visitor can browse', async () => {
  const admin = await signInAsAdmin('publish-admin@example.org');
  const visitor = await signInAs('publish-visitor@example.org');
  const details = eventDetails('  jazz_01  ');
  const saved = await publish(admin, details);
  assert.match(saved.id, /^[a-f\d-]{36}$/);
  assert.deepEqual(saved, { ...details, revision: 1, id: saved.id, code: 'JAZZ_01' });
  const catalog = await getEvents(visitor);
  assert.equal(catalog.status, 200);
  assert.deepEqual((await catalog.json()).find(event => event.id === saved.id), saved);

  assert.equal((await eventRequest('POST', '', visitor, eventDetails('FORBIDDEN'))).status, 403);
  assert.equal((await eventRequest('POST', '', null, eventDetails('ANONYMOUS'))).status, 401);
  const { rows } = await database.pool.query("SELECT code FROM events WHERE code IN ('FORBIDDEN', 'ANONYMOUS')");
  assert.deepEqual(rows, []);
});

test('E2: invalid event details return a field error and leave the database alone', async () => {
  const token = await signInAsAdmin('validation-admin@example.org');
  const before = await database.pool.query('SELECT count(*) FROM events');
  const cases = [
    [{ code: 'not a code' }, /code/i],
    [{ name: '' }, /name/i],
    [{ venue: null }, /venue/i],
    [{ category: ' ' }, /category/i],
    [{ startsAt: '2031-02-29T12:00:00Z' }, /start/i],
    [{ startsAt: '2030-01-03T12:00:00' }, /start/i],
    [{ ticketPrice: -1 }, /price/i],
    [{ ticketPrice: 1.001 }, /price/i],
    [{ seatsAvailable: 2.5 }, /seat/i],
    [{ seatsAvailable: -1 }, /seat/i],
  ];
  for (const [fields, message] of cases) {
    const result = await eventRequest('POST', '', token, eventDetails('INVALID', fields));
    assert.equal(result.status, 400);
    assert.match((await result.json()).error, message);
  }
  assert.deepEqual((await database.pool.query('SELECT count(*) FROM events')).rows, before.rows);
});

test('E3: duplicate event codes return a conflict, even when requests compete', async () => {
  const token = await signInAsAdmin('duplicate-event-admin@example.org');
  const original = await publish(token, eventDetails('DUPLICATE'));
  const duplicate = await eventRequest('POST', '', token, eventDetails(' duplicate ', { name: 'Replacement' }));
  assert.equal(duplicate.status, 409);
  assert.match((await duplicate.json()).error, /code/i);
  const competing = await Promise.all([
    eventRequest('POST', '', token, eventDetails(' RACE ')),
    eventRequest('POST', '', token, eventDetails('race')),
  ]);
  assert.deepEqual(competing.map(response => response.status).sort(), [201, 409]);
  const { rows } = await database.pool.query("SELECT id, name FROM events WHERE code = 'DUPLICATE'");
  assert.deepEqual(rows, [{ id: original.id, name: original.name }]);
});

test('E4: admin edits preserve the event ID and reject invalid or conflicting changes', async () => {
  const token = await signInAsAdmin('edit-admin@example.org');
  const visitor = await signInAs('edit-visitor@example.org');
  const details = eventDetails('EDIT-ME');
  const original = await publish(token, details);
  await publish(token, eventDetails('TAKEN'));
  const revised = { ...details, name: 'Updated Jazz', venue: 'Studio', ticketPrice: 310.5, seatsAvailable: 0 };
  const path = '/' + original.id;
  const update = await eventRequest('PUT', path, token, {
    ...revised, revision: original.revision, expectedSeatsAvailable: original.seatsAvailable,
  });
  assert.equal(update.status, 200);
  const updated = await update.json();
  assert.deepEqual(updated, { ...revised, revision: original.revision + 1, id: original.id });

  const duplicate = await eventRequest('PUT', path, token, { ...updated, code: ' taken ' });
  assert.equal(duplicate.status, 409);
  assert.match((await duplicate.json()).error, /event code/i);
  assert.equal((await eventRequest('PUT', path, token, { ...revised, venue: '' })).status, 400);
  assert.equal((await eventRequest('PUT', path, visitor, details)).status, 403);
  assert.equal((await eventRequest('PUT', path, null, details)).status, 401);
  const catalog = await (await getEvents(visitor)).json();
  assert.deepEqual(catalog.find(event => event.id === original.id), updated);
});

test('E4: a stale venue edit cannot undo an admin seat addition', async () => {
  const editor = await signInAsAdmin('stale-editor@example.org');
  const manager = await signInAsAdmin('seat-manager@example.org');
  const original = await publish(editor, eventDetails('STALE-EDIT', {
    seatsAvailable: 10,
  }));

  const addition = await addSeats(manager, original.id, { seats: 5 });
  assert.equal(addition.status, 200);
  assert.equal(await readInventory(original.id), 15);

  const edit = await eventRequest('PUT', '/' + original.id, editor, {
    ...original,
    venue: 'Studio B',
    expectedSeatsAvailable: original.seatsAvailable,
  });

  assert.equal(edit.status, 409);
  assert.equal(await readInventory(original.id), 15);

  const catalog = await (await getEvents(editor)).json();
  const saved = catalog.find(event => event.id === original.id);
  assert.equal(saved.venue, original.venue);
});

test('E5: only admins can delete an event and missing event IDs return 404', async () => {
  const token = await signInAsAdmin('delete-admin@example.org');
  const visitor = await signInAs('delete-visitor@example.org');
  const details = eventDetails('REMOVE-ME');
  const event = await publish(token, details);
  const path = '/' + event.id;
  assert.equal((await eventRequest('DELETE', path, visitor)).status, 403);
  assert.equal((await eventRequest('DELETE', path, null)).status, 401);
  const removed = await eventRequest('DELETE', path, token);
  assert.equal(removed.status, 204);
  assert.equal(await removed.text(), '');
  assert.equal((await eventRequest('DELETE', path, token)).status, 404);
  assert.equal((await eventRequest('PUT', path, token, details)).status, 404);
  assert.equal((await eventRequest('DELETE', '/not-a-uuid', token)).status, 404);
  assert.ok(!(await (await getEvents(visitor)).json()).some(entry => entry.id === event.id));
  assert.ok(!(await (await searchEvents(visitor, { name: details.name })).json()).some(entry => entry.id === event.id));
});

function searchEvents(token, filters) {
  return eventRequest('GET', '/search?' + new URLSearchParams(filters), token);
}

test('B2: upcoming search combines text, UTC date, and inclusive price filters', async () => {
  const admin = await signInAsAdmin('search-admin@example.org');
  const visitor = await signInAs('search-visitor@example.org');
  const tomorrow = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
  const after = new Date(Date.now() + 4 * 86400000).toISOString().slice(0, 10);
  const details = { name: 'Harbor 100% Jazz', venue: 'North Hall', category: 'Concert', ticketPrice: 500 };
  const match = await publish(admin, eventDetails('FILTER-MATCH', { ...details, startsAt: tomorrow + 'T23:59:59.999Z' }));
  await publish(admin, eventDetails('FILTER-DATE', { ...details, startsAt: after + 'T00:00:00Z' }));
  await publish(admin, eventDetails('FILTER-PRICE', { ...details, startsAt: tomorrow + 'T10:00:00Z', ticketPrice: 499.99 }));
  await publish(admin, eventDetails('FILTER-VENUE', { ...details, startsAt: tomorrow + 'T10:00:00Z', venue: 'South Hall' }));
  await publish(admin, eventDetails('FILTER-CATEGORY', { ...details, startsAt: tomorrow + 'T10:00:00Z', category: 'Concert Series' }));
  await publish(admin, eventDetails('FILTER-NAME', { ...details, startsAt: tomorrow + 'T10:00:00Z', name: 'Harbor 100X Jazz' }));
  await publish(admin, eventDetails('FILTER-PAST', { ...details, startsAt: '2001-10-01T00:00:00Z' }));

  const filters = { name: '100%', venue: ' NORTH ', category: 'concert', fromDate: tomorrow,
    toDate: tomorrow, minPrice: '500', maxPrice: '500' };
  const response = await searchEvents(visitor, filters);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), [match]);
  assert.equal((await searchEvents(null, filters)).status, 401);
  assert.deepEqual(await (await searchEvents(visitor, {})).json(), await (await getEvents(visitor)).json());
  const named = await (await searchEvents(visitor, { name: 'harbor' })).json();
  assert.equal(named.some(event => event.code === 'FILTER-PAST'), false);
  assert.equal(named.filter(event => event.code.startsWith('FILTER-')).length, 6);
  const oneSided = await (await searchEvents(visitor, { fromDate: after, minPrice: '500' })).json();
  assert.ok(oneSided.some(event => event.code === 'FILTER-DATE'));
  assert.ok(!oneSided.some(event => event.id === match.id));
});

test('B3: event search rejects reversed and malformed ranges with useful errors', async () => {
  const token = await signInAs('range-visitor@example.org');
  for (const [filters, message] of [
    [{ fromDate: '2030-02-02', toDate: '2030-02-01' }, /date/i],
    [{ minPrice: '120', maxPrice: '119.99' }, /price/i],
    [{ fromDate: '2030-02-30' }, /date/i],
    [{ minPrice: '2.125' }, /price/i],
    [{ maxPrice: '-1' }, /price/i],
  ]) {
    const result = await searchEvents(token, filters);
    assert.equal(result.status, 400);
    assert.match((await result.json()).error, message);
  }
});

function book(token, eventId, body) {
  return eventRequest('POST', '/' + eventId + '/book', token, body);
}

async function readInventory(eventId) {
  const { rows: [event] } = await database.pool.query('SELECT seats_available FROM events WHERE id = $1', [eventId]);
  return event.seats_available;
}

async function readBookings(eventId) {
  const { rows } = await database.pool.query('SELECT * FROM bookings WHERE event_id = $1', [eventId]);
  return rows;
}

test('T1: booking stores the buyer, quantity, total and timestamp and decrements inventory', async () => {
  const admin = await signInAsAdmin('reserve-admin@example.org');
  const email = 'reserve-buyer@example.org';
  const buyer = await signInAs(email);
  const event = await publish(admin, eventDetails('BOOK-VALID', { seatsAvailable: 3, ticketPrice: 295.75 }));
  const { rows: [account] } = await database.pool.query('SELECT id FROM users WHERE email = $1', [email]);
  const response = await book(buyer, event.id, { tickets: 2, userId: '00000000-0000-0000-0000-000000000000' });
  assert.equal(response.status, 201);
  const receipt = await response.json();
  assert.match(receipt.id, /^[a-f\d-]{36}$/);
  assert.ok(Number.isFinite(Date.parse(receipt.bookedAt)));
  assert.deepEqual(receipt, {
    id: receipt.id, userId: account.id, eventId: event.id, tickets: 2,
    totalPrice: '591.50', bookedAt: receipt.bookedAt, status: 'confirmed', seatsAvailable: 1,
  });
  assert.equal(await readInventory(event.id), 1);
  const bookings = await readBookings(event.id);
  assert.equal(bookings.length, 1);
  const [stored] = bookings;
  assert.equal(stored.id, receipt.id);
  assert.equal(stored.user_id, account.id);
  assert.equal(stored.tickets, 2);
  assert.equal(stored.unit_price_minor, 29575);
  assert.equal(stored.total_price_minor, '59150');
  assert.equal(stored.booked_at.toISOString(), receipt.bookedAt);
  assert.equal(stored.status, 'confirmed');
});

test('T2: invalid ticket counts return 400 and leave inventory and bookings alone', async () => {
  const admin = await signInAsAdmin('quantity-admin@example.org');
  const buyer = await signInAs('quantity-buyer@example.org');
  const event = await publish(admin, eventDetails('BOOK-QUANTITY', { seatsAvailable: 3 }));
  for (const body of [undefined, {}, { tickets: null }, { tickets: 0 }, { tickets: -1 },
    { tickets: 1.5 }, { tickets: '1' }, { tickets: true }, { tickets: 2147483648 }]) {
    const response = await book(buyer, event.id, body);
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /tickets|whole number/i);
  }
  assert.equal(await readInventory(event.id), 3);
  assert.deepEqual(await readBookings(event.id), []);
});

test('T3: insufficient seats return 409 and exactly the remaining count can sell out an event', async () => {
  const admin = await signInAsAdmin('capacity-admin@example.org');
  const buyer = await signInAs('capacity-buyer@example.org');
  const event = await publish(admin, eventDetails('BOOK-CAPACITY', { seatsAvailable: 2 }));
  const tooMany = await book(buyer, event.id, { tickets: 3 });
  assert.equal(tooMany.status, 409);
  assert.match((await tooMany.json()).error, /seats/i);
  assert.equal(await readInventory(event.id), 2);
  assert.deepEqual(await readBookings(event.id), []);

  const exact = await book(buyer, event.id, { tickets: 2 });
  assert.equal(exact.status, 201);
  assert.equal((await exact.json()).seatsAvailable, 0);
  const soldOut = await book(buyer, event.id, { tickets: 1 });
  assert.equal(soldOut.status, 409);
  assert.match((await soldOut.json()).error, /seats/i);
  assert.equal(await readInventory(event.id), 0);
  assert.equal((await readBookings(event.id)).length, 1);
});

test('T4: bookings require an active session and an existing, upcoming, priced event', async () => {
  const admin = await signInAsAdmin('timing-admin@example.org');
  const buyer = await signInAs('timing-buyer@example.org');
  const started = await publish(admin, eventDetails('BOOK-STARTED', { startsAt: '2000-01-01T00:00:00Z', seatsAvailable: 3 }));
  const result = await book(buyer, started.id, { tickets: 1 });
  assert.equal(result.status, 409);
  assert.match((await result.json()).error, /started/i);
  assert.equal(await readInventory(started.id), 3);
  assert.deepEqual(await readBookings(started.id), []);

  const { rows: [legacy] } = await database.pool.query(
    "INSERT INTO events (name, starts_at) VALUES ('Legacy show', now() + interval '1 day') RETURNING id",
  );
  const incomplete = await book(buyer, legacy.id, { tickets: 1 });
  assert.equal(incomplete.status, 409);
  assert.match((await incomplete.json()).error, /unavailable/i);
  assert.equal(await readInventory(legacy.id), null);
  assert.deepEqual(await readBookings(legacy.id), []);
  assert.equal((await book(buyer, '00000000-0000-0000-0000-000000000000', { tickets: 1 })).status, 404);
  assert.equal((await book(buyer, 'no-such-event', { tickets: 1 })).status, 404);
  assert.equal((await book(null, started.id, { tickets: 1 })).status, 401);
});

test('T8: two retries of the same booking reserve tickets only once', async () => {
  const admin = await signInAsAdmin('retry-admin@example.org');
  const buyer = await signInAs('retry-buyer@example.org');
  const event = await publish(admin, eventDetails('BOOK-RETRY', {
    seatsAvailable: 8,
  }));

  const body = {
    tickets: 2,
    requestId: 'a29bbead-f035-4b10-a6ad-6c2492412381',
  };
  const send = () => book(buyer, event.id, body);

  const responses = await contendForEvent(event.id, [send, send, send]);

  assert.deepEqual(
    responses.map(response => response.status).sort(),
    [201, 409, 409],
  );
  for (const response of responses.filter(response => response.status === 409)) {
    assert.match((await response.json()).error, /already created a booking/i);
  }

  assert.equal(await readInventory(event.id), 6);
  const bookings = await readBookings(event.id);
  assert.equal(bookings.length, 1);
  assert.equal(bookings[0].tickets, 2);
});

async function waitForLockWaiters(blockerPid, expected) {
  const deadline = Date.now() + 8000;
  do {
    const { rows: [result] } = await database.pool.query(`
      WITH RECURSIVE waiting(pid) AS (
        SELECT $1::int
        UNION
        SELECT activity.pid FROM pg_stat_activity AS activity
        JOIN waiting ON waiting.pid = ANY(pg_blocking_pids(activity.pid))
        WHERE activity.datname = current_database() AND activity.wait_event_type = 'Lock'
      )
      SELECT count(*)::int - 1 AS count FROM waiting
    `, [blockerPid]);
    if (result.count >= expected) return;
    await new Promise(resolve => setTimeout(resolve, 25));
  } while (Date.now() < deadline);
  assert.fail('Expected ' + expected + ' requests to wait for the event row lock.');
}

async function contendForEvent(eventId, requestFactories, beforeRelease) {
  const gate = await database.pool.connect();
  let pending = [];
  try {
    await gate.query('BEGIN');
    await gate.query('SELECT id FROM events WHERE id = $1 FOR UPDATE', [eventId]);
    const { rows: [{ pid }] } = await gate.query('SELECT pg_backend_pid() AS pid');
    pending = requestFactories.map(send => send());
    await waitForLockWaiters(pid, pending.length);
    if (beforeRelease) await beforeRelease(gate);
    await gate.query('COMMIT');
  } catch (error) {
    await gate.query('ROLLBACK');
    await Promise.allSettled(pending);
    throw error;
  } finally {
    gate.release();
  }
  return Promise.all(pending);
}

test('T5: two independently authenticated buyers contend for one seat and only one can win', async () => {
  const admin = await signInAsAdmin('race-booking-admin@example.org');
  const emails = ['first-seat-buyer@example.org', 'second-seat-buyer@example.org'];
  const buyers = await Promise.all(emails.map(signInAs));
  const event = await publish(admin, eventDetails('BOOK-LAST-SEAT', { seatsAvailable: 1 }));

  const responses = await contendForEvent(event.id, buyers.map(buyer => () => book(buyer, event.id, { tickets: 1 })));
  const winner = responses.findIndex(response => response.status === 201);
  assert.notEqual(winner, -1);
  assert.equal(responses[1 - winner].status, 409);
  assert.match((await responses[1 - winner].json()).error, /seats/i);
  const receipt = await responses[winner].json();
  const { rows: [winningAccount] } = await database.pool.query('SELECT id FROM users WHERE email = $1', [emails[winner]]);
  assert.equal(receipt.userId, winningAccount.id);
  assert.equal(receipt.seatsAvailable, 0);
  assert.equal(await readInventory(event.id), 0);
  const rows = await readBookings(event.id);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].user_id, winningAccount.id);
  assert.equal(rows[0].tickets, 1);
  assert.equal(rows[0].status, 'confirmed');
});

test('T7a: repricing retains the confirmed price and admins cannot delete a booked event', async () => {
  const admin = await signInAsAdmin('booking-archive-admin@example.org');
  const buyer = await signInAs('booking-archive-buyer@example.org');
  const details = eventDetails('BOOK-ARCHIVE', { ticketPrice: 295.75, seatsAvailable: 3 });
  const event = await publish(admin, details);
  assert.equal((await book(buyer, event.id, { tickets: 2 })).status, 201);
  const repriced = await eventRequest('PUT', '/' + event.id, admin,
    { ...event, ticketPrice: 330, seatsAvailable: 1 });
  assert.equal(repriced.status, 200);
  assert.equal((await repriced.json()).ticketPrice, 330);
  const deletion = await eventRequest('DELETE', '/' + event.id, admin);
  assert.equal(deletion.status, 409);
  assert.match((await deletion.json()).error, /bookings/i);
  assert.equal(await readInventory(event.id), 1);
  const [stored] = await readBookings(event.id);
  assert.equal(stored.unit_price_minor, 29575);
  assert.equal(stored.total_price_minor, '59150');
});

test('T9: a buyer must confirm again when the displayed ticket price changes', async () => {
  const admin = await signInAsAdmin('quote-admin@example.org');
  const buyer = await signInAs('quote-buyer@example.org');
  const event = await publish(admin, eventDetails('PRICE-CHANGE', {
    ticketPrice: 100,
    seatsAvailable: 3,
  }));

  const catalog = await (await getEvents(buyer)).json();
  const displayed = catalog.find(item => item.id === event.id);
  assert.equal(displayed.ticketPrice, 100);

  const edit = await eventRequest('PUT', '/' + event.id, admin, {
    ...event, ticketPrice: 120,
  });
  assert.equal(edit.status, 200);

  const stale = await book(buyer, event.id, {
    tickets: 2, expectedTicketPrice: displayed.ticketPrice,
  });
  assert.equal(stale.status, 409);
  assert.match((await stale.json()).error, /price changed/i);
  assert.equal(await readInventory(event.id), 3);
  assert.equal((await readBookings(event.id)).length, 0);

  const confirmed = await book(buyer, event.id, {
    tickets: 2, expectedTicketPrice: 120,
  });
  assert.equal(confirmed.status, 201);
  assert.equal((await confirmed.json()).totalPrice, '240.00');
  assert.equal(await readInventory(event.id), 1);
});

test('T7b: an admin edit waiting on a concurrent reservation cannot overwrite its inventory', async () => {
  const admin = await signInAsAdmin('inventory-editor@example.org');
  const email = 'inventory-buyer@example.org';
  await signInAs(email);
  const { rows: [{ id: userId }] } = await database.pool.query('SELECT id FROM users WHERE email = $1', [email]);
  const details = eventDetails('BOOK-ADMIN-RACE', { seatsAvailable: 2 });
  const event = await publish(admin, details);

  const [staleEdit] = await contendForEvent(event.id, [
    () => eventRequest('PUT', '/' + event.id, admin, { ...event, name: 'Changed name' }),
  ], async gate => {
    await gate.query('UPDATE events SET seats_available = 1 WHERE id = $1', [event.id]);
    await gate.query(
      'INSERT INTO bookings (event_id, user_id, tickets, unit_price_minor) VALUES ($1, $2, 1, 29575)',
      [event.id, userId],
    );
  });
  assert.equal(staleEdit.status, 409);
  assert.match((await staleEdit.json()).error, /available seats/i);
  assert.equal(await readInventory(event.id), 1);
  const events = await (await getEvents(admin)).json();
  assert.equal(events.find(entry => entry.id === event.id).name, details.name);
  assert.equal((await readBookings(event.id)).length, 1);
});

test('T6: a failed booking insert rolls back the seat decrement', async () => {
  const admin = await signInAsAdmin('rollback-admin@example.org');
  const buyer = await signInAs('rollback-buyer@example.org');
  const event = await publish(admin, eventDetails('BOOK-ROLLBACK', { seatsAvailable: 3 }));
  await database.pool.query('ALTER TABLE bookings ADD CONSTRAINT test_reject_booking_write CHECK (tickets <> 2) NOT VALID');
  try {
    const response = await book(buyer, event.id, { tickets: 2 });
    assert.equal(response.status, 500);
    assert.equal(await readInventory(event.id), 3);
    assert.deepEqual(await readBookings(event.id), []);
  } finally {
    await database.pool.query('ALTER TABLE bookings DROP CONSTRAINT test_reject_booking_write');
  }
});

test('T4 lock: booking checks the database clock after the inventory lock is available', async () => {
  const admin = await signInAsAdmin('start-lock-admin@example.org');
  const buyer = await signInAs('start-lock-buyer@example.org');
  const event = await publish(admin, eventDetails('BOOK-START-LOCK', { seatsAvailable: 1 }));
  const { rows: [{ start }] } = await database.pool.query(
    "UPDATE events SET starts_at = clock_timestamp() + interval '3 seconds' WHERE id = $1 RETURNING starts_at AS start",
    [event.id],
  );
  const [response] = await contendForEvent(event.id, [
    () => book(buyer, event.id, { tickets: 1 }),
  ], async gate => {
    const { rows: [{ upcoming }] } = await gate.query('SELECT clock_timestamp() < $1::timestamptz AS upcoming', [start]);
    assert.equal(upcoming, true);
    await gate.query("SELECT pg_sleep_until($1::timestamptz + interval '5 milliseconds')", [start]);
  });
  assert.equal(response.status, 409);
  assert.match((await response.json()).error, /started/i);
  assert.equal(await readInventory(event.id), 1);
  assert.deepEqual(await readBookings(event.id), []);
});

test('T1 precision: the largest supported total retains every paise', async () => {
  const admin = await signInAsAdmin('booking-precision-admin@example.org');
  const buyer = await signInAs('booking-precision-buyer@example.org');
  const event = await publish(admin, eventDetails('BOOK-PRECISION', { seatsAvailable: 2147483647, ticketPrice: 9999999.99 }));
  const response = await book(buyer, event.id, { tickets: 2147483647 });
  assert.equal(response.status, 201);
  assert.equal((await response.json()).totalPrice, '21474836448525163.53');
});

function bookingRequest(path, token, method = 'GET') {
  const headers = token ? { Authorization: 'Bearer ' + token } : {};
  return fetch(baseUrl + '/api/bookings/' + path, { method, headers });
}

test('H1: only the current buyer sees their bookings, ordered newest first, at the original prices', async () => {
  const admin = await signInAsAdmin('history-admin@example.org');
  const owner = await signInAs('history-owner@example.org');
  const other = await signInAs('history-other@example.org');
  const details = eventDetails('HISTORY-SHOW', { seatsAvailable: 10, ticketPrice: 295.75 });
  const event = await publish(admin, details);
  const older = await book(owner, event.id, { tickets: 2 });
  assert.equal(older.status, 201);
  const first = await older.json();
  const otherBooking = await book(other, event.id, { tickets: 1 });
  assert.equal(otherBooking.status, 201);
  const newer = await book(owner, event.id, { tickets: 1 });
  assert.equal(newer.status, 201);
  const second = await newer.json();
  assert.equal((await eventRequest('PUT', '/' + event.id, admin, {
    ...event, name: 'Riverside Jazz Finale', seatsAvailable: 6, ticketPrice: 500,
  })).status, 200);

  const response = await bookingRequest('me', owner);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), [second, first].map(receipt => ({
    id: receipt.id, eventId: event.id, eventName: 'Riverside Jazz Finale', startsAt: event.startsAt,
    bookedAt: receipt.bookedAt, tickets: receipt.tickets, totalPrice: receipt.totalPrice,
    status: 'confirmed', canCancel: true,
  })));
});

test('H2: an empty history returns an empty array and anonymous requests get 401', async () => {
  const owner = await signInAs('history-empty@example.org');
  const response = await bookingRequest('me', owner);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), []);
  assert.equal((await bookingRequest('me', null)).status, 401);
});

function cancel(token, bookingId) {
  return bookingRequest(bookingId + '/cancel', token, 'POST');
}

test('C1: the owner cancels a booking, restores its tickets, and keeps the original record', async () => {
  const admin = await signInAsAdmin('cancel-admin@example.org');
  const owner = await signInAs('cancel-owner@example.org');
  const event = await publish(admin, eventDetails('CANCEL-OWNER', { seatsAvailable: 3 }));
  const booked = await book(owner, event.id, { tickets: 2 });
  assert.equal(booked.status, 201);
  const receipt = await booked.json();
  assert.equal(await readInventory(event.id), 1);

  const response = await cancel(owner, receipt.id);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { id: receipt.id, status: 'cancelled' });
  assert.equal(await readInventory(event.id), 3);
  assert.deepEqual(await (await bookingRequest('me', owner)).json(), [{
    id: receipt.id, eventId: event.id, eventName: event.name, startsAt: event.startsAt,
    bookedAt: receipt.bookedAt, tickets: 2, totalPrice: receipt.totalPrice,
    status: 'cancelled', canCancel: false,
  }]);
});

test('C3: the database clock is checked after acquiring the lock, preserving a booking whose event starts', async () => {
  const admin = await signInAsAdmin('cancel-cutoff-admin@example.org');
  const owner = await signInAs('cancel-cutoff-owner@example.org');
  const event = await publish(admin, eventDetails('CANCEL-CUTOFF', { seatsAvailable: 2 }));
  const booked = await book(owner, event.id, { tickets: 1 });
  assert.equal(booked.status, 201);
  const receipt = await booked.json();
  const { rows: [timing] } = await database.pool.query(
    "UPDATE events SET starts_at = clock_timestamp() + interval '3 seconds' WHERE id = $1 RETURNING starts_at AS start",
    [event.id],
  );
  const [response] = await contendForEvent(event.id, [() => cancel(owner, receipt.id)], async gate => {
    const { rows: [{ upcoming }] } = await gate.query(
      'SELECT clock_timestamp() < $1::timestamptz AS upcoming', [timing.start],
    );
    assert.equal(upcoming, true);
    await gate.query("SELECT pg_sleep_until($1::timestamptz + interval '5 milliseconds')", [timing.start]);
  });
  assert.equal(response.status, 409);
  assert.match((await response.json()).error, /already started/i);
  assert.equal(await readInventory(event.id), 1);
  assert.equal((await readBookings(event.id))[0].status, 'confirmed');
  const [history] = await (await bookingRequest('me', owner)).json();
  assert.equal(history.status, 'confirmed');
  assert.equal(history.canCancel, false);
});

test('C4: two overlapping cancellation requests restore seats once and repeats return 409', async () => {
  const admin = await signInAsAdmin('cancel-race-admin@example.org');
  const owner = await signInAs('cancel-race-owner@example.org');
  const event = await publish(admin, eventDetails('CANCEL-RACE', { seatsAvailable: 3 }));
  const booked = await book(owner, event.id, { tickets: 2 });
  assert.equal(booked.status, 201);
  const receipt = await booked.json();
  const responses = await contendForEvent(event.id, [
    () => cancel(owner, receipt.id),
    () => cancel(owner, receipt.id),
  ]);
  const winner = responses.findIndex(response => response.status === 200);
  assert.notEqual(winner, -1);
  assert.equal(responses[1 - winner].status, 409);
  assert.match((await responses[1 - winner].json()).error, /already been cancelled/i);
  assert.equal(await readInventory(event.id), 3);
  assert.equal((await cancel(owner, receipt.id)).status, 409);
  assert.equal(await readInventory(event.id), 3);
  const rows = await readBookings(event.id);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, 'cancelled');
});

test('C2: only the booking owner can cancel, including when the caller is an admin', async () => {
  const admin = await signInAsAdmin('cancel-privilege-admin@example.org');
  const owner = await signInAs('cancel-privilege-owner@example.org');
  const other = await signInAs('cancel-privilege-other@example.org');
  const event = await publish(admin, eventDetails('CANCEL-PRIVATE', { seatsAvailable: 3 }));
  const booked = await book(owner, event.id, { tickets: 1 });
  assert.equal(booked.status, 201);
  const receipt = await booked.json();

  for (const [token, id] of [
    [other, receipt.id], [admin, receipt.id],
    [owner, '00000000-0000-0000-0000-000000000000'], [owner, 'invalid'],
  ]) {
    const response = await cancel(token, id);
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), { error: 'Booking not found.' });
  }
  assert.equal((await cancel(null, receipt.id)).status, 401);
  assert.equal(await readInventory(event.id), 2);
  assert.equal((await readBookings(event.id))[0].status, 'confirmed');
});

test('C5: a failed inventory update rolls back the cancellation and leaves it retryable', async () => {
  const admin = await signInAsAdmin('restore-failure-admin@example.org');
  const owner = await signInAs('restore-failure-owner@example.org');
  const event = await publish(admin, eventDetails('CANCEL-ROLLBACK', { seatsAvailable: 3 }));
  const booked = await book(owner, event.id, { tickets: 2 });
  assert.equal(booked.status, 201);
  const receipt = await booked.json();
  await database.pool.query(
    'ALTER TABLE events ADD CONSTRAINT test_reject_seat_restoration CHECK (seats_available <> 3) NOT VALID',
  );
  try {
    assert.equal((await cancel(owner, receipt.id)).status, 500);
    assert.equal(await readInventory(event.id), 1);
    assert.equal((await readBookings(event.id))[0].status, 'confirmed');
  } finally {
    await database.pool.query('ALTER TABLE events DROP CONSTRAINT test_reject_seat_restoration');
  }
  assert.equal((await cancel(owner, receipt.id)).status, 200);
  assert.equal(await readInventory(event.id), 3);
  assert.equal((await readBookings(event.id))[0].status, 'cancelled');
});

function addSeats(token, eventId, body) {
  return eventRequest('POST', '/' + eventId + '/add-seats', token, body);
}

test('S1: admins reopen a sold-out event and buyers can reserve the new seats', async () => {
  const admin = await signInAsAdmin('restock-admin@example.org');
  const buyer = await signInAs('restock-buyer@example.org');
  const event = await publish(admin, eventDetails('RESTOCK-SOLD-OUT', { seatsAvailable: 1 }));
  const booked = await book(buyer, event.id, { tickets: 1 });
  assert.equal(booked.status, 201);
  const original = await booked.json();
  assert.equal(await readInventory(event.id), 0);
  assert.equal((await book(buyer, event.id, { tickets: 1 })).status, 409);

  const added = await addSeats(admin, event.id, { seats: 2 });
  assert.equal(added.status, 200);
  assert.deepEqual(await added.json(), { id: event.id, seatsAvailable: 2 });
  const found = await (await searchEvents(buyer, { name: event.name })).json();
  assert.deepEqual(found.find(item => item.id === event.id), { ...event, seatsAvailable: 2 });

  const newBooking = await book(buyer, event.id, { tickets: 2 });
  assert.equal(newBooking.status, 201);
  assert.equal(await readInventory(event.id), 0);
  const receipts = await readBookings(event.id);
  assert.equal(receipts.length, 2);
  assert.equal(receipts.find(item => item.id === original.id).status, 'confirmed');
  assert.equal(receipts.find(item => item.id === original.id).total_price_minor, '29575');
});

test('S2: only positive integer seat counts within range are accepted', async () => {
  const admin = await signInAsAdmin('seat-input-admin@example.org');
  const event = await publish(admin, eventDetails('RESTOCK-INVALID', { seatsAvailable: 3 }));
  for (const body of [
    { seats: 0 }, { seats: -1 }, { seats: 1.5 }, { seats: '2' }, { seats: true },
    { seats: 2147483648 }, { seats: null }, {}, undefined,
  ]) {
    const response = await addSeats(admin, event.id, body);
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /whole number/i);
  }
  assert.equal(await readInventory(event.id), 3);
});

test('S4: seat additions require configured inventory and check the start time after locking', async () => {
  const admin = await signInAsAdmin('seat-clock-admin@example.org');
  const event = await publish(admin, eventDetails('RESTOCK-CLOCK', { seatsAvailable: 0 }));
  const { rows: [{ start }] } = await database.pool.query(
    "UPDATE events SET starts_at = clock_timestamp() + interval '3 seconds' WHERE id = $1 RETURNING starts_at AS start",
    [event.id],
  );
  const [late] = await contendForEvent(event.id, [() => addSeats(admin, event.id, { seats: 2 })], async gate => {
    const { rows: [{ upcoming }] } = await gate.query(
      'SELECT clock_timestamp() < $1::timestamptz AS upcoming', [start],
    );
    assert.equal(upcoming, true);
    await gate.query("SELECT pg_sleep_until($1::timestamptz + interval '5 milliseconds')", [start]);
  });
  assert.equal(late.status, 409);
  assert.match((await late.json()).error, /already started/i);
  assert.equal(await readInventory(event.id), 0);

  const { rows: [legacy] } = await database.pool.query(
    "INSERT INTO events (name, starts_at) VALUES ('Unconfigured event', now() + interval '1 day') RETURNING id",
  );
  const unavailable = await addSeats(admin, legacy.id, { seats: 2 });
  assert.equal(unavailable.status, 409);
  assert.match((await unavailable.json()).error, /configured|inventory/i);
  assert.equal(await readInventory(legacy.id), null);
});

test('S5: additions respect total capacity and reserve room for cancellation', async () => {
  const max = 2147483647;
  const admin = await signInAsAdmin('seat-limit-admin@example.org');
  const buyer = await signInAs('seat-limit-buyer@example.org');
  const event = await publish(admin, eventDetails('RESTOCK-LIMIT', { seatsAvailable: max - 2 }));
  const earlier = await book(buyer, event.id, { tickets: 2 });
  assert.equal(earlier.status, 201);
  assert.equal((await cancel(buyer, (await earlier.json()).id)).status, 200);
  const active = await book(buyer, event.id, { tickets: 2 });
  assert.equal(active.status, 201);

  const exact = await addSeats(admin, event.id, { seats: 2 });
  assert.equal(exact.status, 200);
  assert.equal((await exact.json()).seatsAvailable, max - 2);
  const overflow = await addSeats(admin, event.id, { seats: 1 });
  assert.equal(overflow.status, 409);
  assert.match((await overflow.json()).error, /capacity/i);
  assert.equal(await readInventory(event.id), max - 2);

  assert.equal((await cancel(buyer, (await active.json()).id)).status, 200);
  assert.equal(await readInventory(event.id), max);
  assert.equal((await addSeats(admin, event.id, { seats: 1 })).status, 409);
  assert.equal(await readInventory(event.id), max);
});

test('S3: seat additions require an admin and an existing event', async () => {
  const admin = await signInAsAdmin('seat-auth-admin@example.org');
  const visitor = await signInAs('seat-auth-visitor@example.org');
  const event = await publish(admin, eventDetails('RESTOCK-AUTH', { seatsAvailable: 0 }));
  assert.equal((await addSeats(null, event.id, { seats: 2 })).status, 401);
  assert.equal((await addSeats(visitor, event.id, { seats: 2 })).status, 403);
  assert.equal((await addSeats(admin, 'invalid', { seats: 2 })).status, 404);
  assert.equal((await addSeats(admin, '00000000-0000-0000-0000-000000000000', { seats: 2 })).status, 404);
  assert.equal(await readInventory(event.id), 0);
});

test('S6: simultaneous additions keep both increments when they fit and reject an overflow', async () => {
  const first = await signInAsAdmin('seat-race-first@example.org');
  const second = await signInAsAdmin('seat-race-second@example.org');
  const event = await publish(first, eventDetails('RESTOCK-RACE-FITS', { seatsAvailable: 2 }));
  const concurrent = await contendForEvent(event.id, [
    () => addSeats(first, event.id, { seats: 3 }),
    () => addSeats(second, event.id, { seats: 4 }),
  ]);
  assert.deepEqual(concurrent.map(response => response.status), [200, 200]);
  const balances = await Promise.all(concurrent.map(async response => (await response.json()).seatsAvailable));
  assert.equal(Math.max(...balances), 9);
  assert.equal(await readInventory(event.id), 9);

  const max = 2147483647;
  const limited = await publish(first, eventDetails('RESTOCK-RACE-LIMIT', { seatsAvailable: max - 2 }));
  const capped = await contendForEvent(limited.id, [
    () => addSeats(first, limited.id, { seats: 2 }),
    () => addSeats(second, limited.id, { seats: 2 }),
  ]);
  assert.deepEqual(capped.map(response => response.status).sort(), [200, 409]);
  assert.equal(await readInventory(limited.id), max);
});

test('E7: a stale edit preserves an intervening price change', async () => {
  const admin = await signInAsAdmin('edition@example.org');
  const event = await publish(admin, eventDetails('REVISION'));
  const path = '/' + event.id;
  const first = await eventRequest('PUT', path, admin, { ...event, ticketPrice: 120 });
  assert.equal(first.status, 200);
  const second = await eventRequest('PUT', path, admin, { ...event, venue: 'Old edit' });
  assert.equal(second.status, 409);
  const [saved] = await (await getEvents(admin)).json();
  assert.equal(saved.ticketPrice, 120);
  assert.equal(saved.venue, event.venue);
});

test('S7: overlapping retries add seats once and a fresh request can add more', async () => {
  const admin = await signInAsAdmin('restock-retry@example.org');
  const event = await publish(admin, eventDetails('STOCK-ID', { seatsAvailable: 0 }));
  const body = { seats: 3, requestId: 'e9c23211-1f5a-49df-8675-5450d8f8689b' };
  const add = () => addSeats(admin, event.id, body);
  const responses = await contendForEvent(event.id, [add, add]);
  assert.deepEqual(responses.map(response => response.status).sort(), [200, 409]);
  assert.equal(await readInventory(event.id), 3);
  const fresh = await addSeats(admin, event.id, { ...body, requestId: '94d1351a-52b8-4e65-83e7-d25a36db02cc' });
  assert.equal(fresh.status, 200);
  assert.equal(await readInventory(event.id), 6);
});

test('L4: login throttling combines equivalent email addresses', async () => {
  for (let i = 0; i < 3; i++) {
    assert.equal((await post('/api/auth/login', { email: 'Alice@example.org', password: 'incorrect' })).status, 401);
  }
  const blocked = await post('/api/auth/login', { email: ' ALICE@example.org ', password: 'incorrect' });
  assert.equal(blocked.status, 429);
  assert.ok(Number(blocked.headers.get('Retry-After')) > 0);
  assert.equal((await post('/api/auth/login', { email: 'bob@example.org', password: 'incorrect' })).status, 401);
  await database.pool.query('UPDATE auth_limits SET expires_at = now()');
  const retry = await post('/api/auth/login', { email: 'alice@example.org', password: 'incorrect' });
  assert.equal(retry.status, 401);
});

test('R4: source limits cover registration and login across distinct accounts', async () => {
  for (const route of ['register', 'login']) {
    const limit = route === 'register' ? 8 : 10;
    for (let i = 0; i < limit; i++) {
      const response = await post('/api/auth/' + route, { email: 'person' + i + '@example.org' });
      assert.equal(response.status, route === 'register' ? 400 : 401);
    }
    const blocked = await post('/api/auth/' + route, { email: 'another@example.org' });
    assert.equal(blocked.status, 429);
  }
});

test('A2: promotion requires a current mailbox invitation and the matching signed-in account', async () => {
  const owner = await signInAs('invite@example.org');
  const other = await signInAs('other@example.org');
  const secondLogin = await post('/api/auth/login', { email: 'invite@example.org', password: 'known password' });
  const secondSession = (await secondLogin.json()).token;
  assert.equal((await getEvents(secondSession)).status, 200);
  const invite = await issueAdminInvite(database.pool, ' INVITE@example.org ');
  assert.equal((await redeemInvite(other, invite.code)).status, 403);
  const create = () => eventRequest('POST', '', owner, eventDetails('INVITED'));
  assert.equal((await create()).status, 403);
  await database.pool.query("UPDATE users SET admin_invite_expires_at = now() WHERE email = 'invite@example.org'");
  assert.equal((await redeemInvite(owner, invite.code)).status, 403);
  const replacement = await issueAdminInvite(database.pool, 'invite@example.org');
  assert.equal((await redeemInvite(owner, invite.code)).status, 403);
  const claims = await Promise.all([redeemInvite(owner, replacement.code), redeemInvite(owner, replacement.code)]);
  assert.deepEqual(claims.map(response => response.status).sort(), [204, 403]);
  assert.equal((await redeemInvite(owner, replacement.code)).status, 403);
  assert.equal((await getEvents(secondSession)).status, 401);
  assert.equal((await create()).status, 201);
});
