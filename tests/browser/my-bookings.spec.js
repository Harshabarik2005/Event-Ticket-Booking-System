import { expect, test } from '@playwright/test';
import { apiToken, publishViaApi, registerBuyer, signIn } from '../support/browser-events.js';

async function bookFor(page, buyer, code, name, changes = {}) {
  const event = await publishViaApi(page, code, name, { seatsAvailable: 3, ...changes });
  const token = await apiToken(page.request, buyer);
  const response = await page.request.post('/api/events/' + event.id + '/book', {
    headers: { Authorization: 'Bearer ' + token }, data: { tickets: 2 },
  });
  expect(response.status()).toBe(201);
  return { event, token, booking: await response.json() };
}

async function openHistory(page) {
  await page.getByRole('link', { name: 'My Bookings' }).click();
  await expect(page.getByRole('heading', { name: 'My Bookings' })).toBeVisible();
}

test('History UI lists only the current account’s bookings and supports the empty state', async ({ page }) => {
  const owner = await registerBuyer(page.request, 'history-browser-owner@example.org');
  const other = await registerBuyer(page.request, 'history-browser-other@example.org');
  await bookFor(page, owner, 'HISTORY-UI-OWN', 'History recital');
  await bookFor(page, other, 'HISTORY-UI-OTHER', 'Another buyer’s show');
  await signIn(page, owner);
  await openHistory(page);
  const owned = page.getByRole('article', { name: 'History recital' });
  await expect(owned).toContainText('2 tickets');
  await expect(owned).toContainText('₹251.00');
  await expect(owned).toContainText('Confirmed');
  await expect(page.getByRole('article', { name: 'Another buyer’s show' })).toHaveCount(0);
  await page.reload();
  await expect(owned).toBeVisible();
  const empty = await registerBuyer(page.request, 'history-browser-empty@example.org');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await signIn(page, empty);
  await openHistory(page);
  await expect(page.getByText('You have no bookings yet.')).toBeVisible();
});
