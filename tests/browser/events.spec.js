import { expect, test } from '@playwright/test';
import { browserAdmin } from '../support/browser-admin.js';

async function signIn(page, credentials) {
  await page.goto('/');
  await page.getByLabel('Email address').fill(credentials.email);
  await page.getByLabel('Password', { exact: true }).fill(credentials.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

async function createFromForm(page, code, name) {
  await page.getByRole('button', { name: 'Create event' }).click();
  await page.getByLabel('Event code').fill(code);
  await page.getByLabel('Event name').fill(name);
  await page.getByLabel('Venue', { exact: true }).fill('Main Hall');
  await page.getByLabel('Category', { exact: true }).fill('Concert');
  const future = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  await page.getByLabel('Starts at').fill(future + 'T18:30');
  await page.getByLabel('Ticket price').fill('125.50');
  await page.getByLabel('Available seats').fill('20');
  await page.getByRole('button', { name: 'Save event' }).click();
}

test('U2 create: an admin publishes an event and sees all event details', async ({ page }) => {
  await signIn(page, browserAdmin);
  await createFromForm(page, 'BROWSER-CREATE', 'Jazz by the River');
  const card = page.getByRole('article', { name: 'Jazz by the River' });
  await expect(card).toBeVisible();
  await expect(card).toContainText('BROWSER-CREATE');
  await expect(card).toContainText('Main Hall');
  await expect(card).toContainText('Concert');
  await expect(card).toContainText('₹125.50');
  await expect(card).toContainText('20 seats');
});

async function publishViaApi(page, code, name, changes = {}) {
  const authenticated = await page.request.post('/api/auth/login', { data: browserAdmin });
  expect(authenticated.status()).toBe(200);
  const { token } = await authenticated.json();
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

test('U2 edit: admins can edit an event and recover from a duplicate code', async ({ page }) => {
  await publishViaApi(page, 'BROWSER-EDIT', 'Late Night Jazz');
  await publishViaApi(page, 'BROWSER-TAKEN', 'Film Night');
  await signIn(page, browserAdmin);
  await page.getByRole('article', { name: 'Late Night Jazz' }).getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByLabel('Event name')).toHaveValue('Late Night Jazz');
  await page.getByLabel('Event name').fill('Evening Jazz');
  await page.getByLabel('Event code').fill(' browser-taken ');
  await page.getByRole('button', { name: 'Save event' }).click();
  await expect(page.getByRole('alert')).toContainText('already uses this event code');
  await expect(page.getByLabel('Event name')).toHaveValue('Evening Jazz');
  await page.getByLabel('Event code').fill('BROWSER-EDIT');
  await page.getByRole('button', { name: 'Save event' }).click();
  await expect(page.getByRole('article', { name: 'Evening Jazz' })).toBeVisible();
  await expect(page.getByRole('article', { name: 'Late Night Jazz' })).toHaveCount(0);
});

test('U2 delete: confirmation controls whether an event is removed', async ({ page }) => {
  await publishViaApi(page, 'BROWSER-DELETE', 'Closing Show');
  await signIn(page, browserAdmin);
  const card = page.getByRole('article', { name: 'Closing Show' });
  const remove = card.getByRole('button', { name: 'Delete' });
  page.once('dialog', dialog => dialog.dismiss());
  await remove.click();
  await expect(card).toBeVisible();
  page.once('dialog', dialog => dialog.accept());
  await remove.click();
  await expect(card).toHaveCount(0);
  await expect(page.getByRole('status')).toHaveText('Event deleted.');
});
