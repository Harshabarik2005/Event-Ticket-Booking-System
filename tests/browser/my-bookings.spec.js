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

test('History cancel confirms cancellation, preserves the receipt, and refreshes event seats', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const owner = await registerBuyer(page.request, 'history-cancel-browser@example.org');
  const { event } = await bookFor(page, owner, 'HISTORY-UI-CANCEL', 'Weekend swing');
  await signIn(page, owner);
  const eventCard = page.getByRole('article', { name: event.name });
  await expect(eventCard).toContainText('1 seat');
  await openHistory(page);
  const receipt = page.getByRole('article', { name: event.name });
  const cancellation = receipt.getByRole('button', { name: 'Cancel booking' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  page.once('dialog', dialog => dialog.dismiss());
  await cancellation.click();
  await expect(receipt.getByText('Confirmed', { exact: true })).toBeVisible();

  page.once('dialog', dialog => dialog.accept());
  await cancellation.click();
  await expect(page.getByText('Booking cancelled. Seats returned to the event.')).toBeVisible();
  await expect(receipt.getByText('Cancelled', { exact: true })).toBeVisible();
  await expect(receipt).toContainText('₹251.00');
  await expect(cancellation).toHaveCount(0);
  await page.reload();
  await expect(receipt.getByText('Cancelled', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Events', exact: true }).click();
  await expect(eventCard).toContainText('3 seats');
});

test('History conflict shows that another tab cancelled the booking and refreshes its status', async ({ page }) => {
  const owner = await registerBuyer(page.request, 'history-conflict-browser@example.org');
  const { event, token, booking } = await bookFor(page, owner, 'HISTORY-UI-CONFLICT', 'Gallery concert');
  await signIn(page, owner);
  await openHistory(page);

  const receipt = page.getByRole('article', { name: event.name });
  const cancellation = receipt.getByRole('button', { name: 'Cancel booking' });
  await expect(cancellation).toBeVisible();
  const fromOtherTab = await page.request.post('/api/bookings/' + booking.id + '/cancel', {
    headers: { Authorization: 'Bearer ' + token },
  });
  expect(fromOtherTab.status()).toBe(200);
  page.once('dialog', dialog => dialog.accept());
  await cancellation.click();
  await expect(page.getByRole('alert')).toHaveText('This booking has already been cancelled.');
  await expect(receipt.getByText('Cancelled', { exact: true })).toBeVisible();
  await expect(cancellation).toHaveCount(0);
});

test('History cutoff removes Cancel when the event starts while the page is open', async ({ page }) => {
  const owner = await registerBuyer(page.request, 'history-cutoff-browser@example.org');
  const start = Date.now() + 60000;
  const { event } = await bookFor(page, owner, 'HISTORY-UI-NEAR-START', 'Final seating', {
    startsAt: new Date(start).toISOString(),
  });
  await page.clock.install({ time: new Date(start - 30000) });
  await signIn(page, owner);
  await openHistory(page);
  const receipt = page.getByRole('article', { name: event.name });
  const cancellation = receipt.getByRole('button', { name: 'Cancel booking' });
  await expect(cancellation).toBeVisible();
  await page.clock.fastForward(31000);
  await expect(cancellation).toHaveCount(0);
  await expect(receipt.getByText('Confirmed', { exact: true })).toBeVisible();
});
