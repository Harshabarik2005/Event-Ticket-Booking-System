import { expect, test } from '@playwright/test';
import { browserAdmin } from '../support/browser-admin.js';
import { apiToken, publishViaApi, signIn } from '../support/browser-events.js';

test.afterAll(async ({ request }) => {
  const token = await apiToken(request, browserAdmin);
  const headers = { Authorization: 'Bearer ' + token };
  const catalog = await request.get('/api/events', { headers });
  expect(catalog.status()).toBe(200);
  for (const event of await catalog.json()) {
    if (event.code?.startsWith('BROWSER-')) {
      expect((await request.delete('/api/events/' + event.id, { headers })).status()).toBe(204);
    }
  }
});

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

test('U3: an admin can retry permissions while browsing the catalog', async ({ page }) => {
  const event = await publishViaApi(page, 'BROWSER-PERMISSIONS', 'Permissions recital');
  await page.route('**/api/auth/me', route =>
    route.fulfill({ status: 503, json: { error: 'Unavailable' } }), { times: 1 });
  await signIn(page, browserAdmin);
  await expect(page.getByRole('article', { name: event.name })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('account permissions');
  await expect(page.getByRole('button', { name: 'Create event' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Retry permissions' }).click();
  await expect(page.getByRole('button', { name: 'Create event' })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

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

test('An older editor cannot overwrite a price saved in another tab', async ({ page }) => {
  const event = await publishViaApi(page, 'BROWSER-STALE', 'Open Air Theatre');
  await signIn(page, browserAdmin);
  const card = page.getByRole('article', { name: event.name });
  await card.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Venue', { exact: true }).fill('East Hall');
  const token = await apiToken(page.request, browserAdmin);
  const edit = await page.request.put('/api/events/' + event.id, {
    headers: { Authorization: 'Bearer ' + token }, data: { ...event, ticketPrice: 250 },
  });
  expect(edit.status()).toBe(200);
  await page.getByRole('button', { name: 'Save event' }).click();
  await expect(page.getByRole('alert')).toContainText('details changed');
  await page.reload();
  await expect(card).toContainText('₹250.00');
  await expect(card).toContainText(event.venue);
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
  const refresh = page.waitForResponse(response => response.url().endsWith('/api/events') && response.request().method() === 'GET');
  await remove.click();
  await refresh;
  await expect(card).toHaveCount(0);
  await expect(page.getByText('Event deleted.', { exact: true })).toBeVisible();
});

test('U1 browse: a user filters upcoming events, clears filters, and sees no admin controls', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const concert = await publishViaApi(page, 'BROWSER-FILTER-JAZZ', 'Northside Jazz', { venue: 'North Hall' });
  const talk = await publishViaApi(page, 'BROWSER-FILTER-TALK', 'Morning Talk', { category: 'Conference' });
  const credentials = { email: 'catalog-visitor@example.org', password: 'a catalog test password' };
  expect((await page.request.post('/api/auth/register', { data: credentials })).status()).toBe(201);
  const profile = page.waitForResponse('**/api/auth/me');
  await signIn(page, credentials);
  await profile;
  const jazz = page.getByRole('article', { name: concert.name });
  const morning = page.getByRole('article', { name: talk.name });
  await expect(jazz).toBeVisible();
  await expect(morning).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create event' })).toHaveCount(0);
  await expect(jazz.getByRole('button', { name: 'Edit' })).toHaveCount(0);
  await expect(jazz.getByRole('button', { name: 'Delete' })).toHaveCount(0);

  await page.getByText('Filter events', { exact: true }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByLabel('Filter by venue').fill('north');
  await page.getByLabel('Minimum price').fill('125.50');
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(jazz).toBeVisible();
  await expect(morning).toHaveCount(0);
  await page.getByLabel('Filter by venue').fill('somewhere else');
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page.getByText('No events match these filters.')).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(morning).toBeVisible();
  await expect(jazz).toBeVisible();
});
