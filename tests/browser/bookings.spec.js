import { expect, test } from '@playwright/test';
import { apiToken, publishViaApi, signIn } from '../support/browser-events.js';

async function registerBuyer(request, email) {
  const credentials = { email, password: 'browser booking password' };
  expect((await request.post('/api/auth/register', { data: credentials })).status()).toBe(201);
  return credentials;
}

test('Booking UI confirms the quantity, exact total, and remaining inventory', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const event = await publishViaApi(page, 'PLAYWRIGHT-BOOK-VALID', 'The Waterfront Show', {
    ticketPrice: 295.75, seatsAvailable: 3,
  });
  await signIn(page, await registerBuyer(page.request, 'browser-reservation@example.org'));
  const card = page.getByRole('article', { name: event.name });
  await card.getByRole('button', { name: 'Book', exact: true }).click();
  const quantity = page.getByLabel('Number of tickets');
  await expect(quantity).toHaveAttribute('max', '3');
  await quantity.fill('2');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByRole('button', { name: 'Confirm booking' }).click();
  await expect(page.getByText(/Booking confirmed for The Waterfront Show/)).toContainText('₹591.50');
  await expect(card).toContainText('1 seat');
});
