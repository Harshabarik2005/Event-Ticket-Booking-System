import { expect } from '@playwright/test';
import { browserAdmin } from './browser-admin.js';

export async function signIn(page, credentials) {
  await page.goto('/');
  await page.getByLabel('Email address').fill(credentials.email);
  await page.getByLabel('Password', { exact: true }).fill(credentials.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

export async function apiToken(request, credentials) {
  const authenticated = await request.post('/api/auth/login', { data: credentials });
  expect(authenticated.status()).toBe(200);
  return (await authenticated.json()).token;
}

export async function registerBuyer(request, email) {
  const credentials = { email, password: 'browser booking password' };
  expect((await request.post('/api/auth/register', { data: credentials })).status()).toBe(201);
  return credentials;
}

export async function publishViaApi(page, code, name, changes = {}) {
  const token = await apiToken(page.request, browserAdmin);
  const response = await page.request.post('/api/events', {
    headers: { Authorization: 'Bearer ' + token },
    data: {
      code, name, venue: 'The Atrium', category: 'Concert',
      startsAt: new Date(Date.now() + 7 * 86400000).toISOString(),
      ticketPrice: 125.5, seatsAvailable: 20, ...changes,
    },
  });
  expect(response.status()).toBe(201);
  return response.json();
}
