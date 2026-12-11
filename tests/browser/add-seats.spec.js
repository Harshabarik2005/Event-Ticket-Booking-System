import { expect, test } from '@playwright/test';
import { browserAdmin } from '../support/browser-admin.js';
import { publishViaApi, registerBuyer, signIn } from '../support/browser-events.js';

test('Add seats reopens a sold-out card and a regular buyer can reserve the new seats', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const event = await publishViaApi(page, 'RESTOCK-UI-SOLD-OUT', 'One More Set', { seatsAvailable: 0 });
  await signIn(page, browserAdmin);
  const card = page.getByRole('article', { name: event.name });
  const bookButton = card.getByRole('button', { name: 'Book', exact: true });
  await expect(card).toContainText('Sold out');
  await expect(bookButton).toBeDisabled();

  await card.getByRole('button', { name: 'Add seats' }).click();
  const form = page.getByRole('region', { name: 'Add seats for One More Set' });
  const quantity = form.getByLabel('Seats to add');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await quantity.fill('0');
  await form.getByRole('button', { name: 'Add seats', exact: true }).click();
  expect(await quantity.evaluate(input => input.validity.rangeUnderflow)).toBe(true);
  await expect(card).toContainText('Sold out');

  await quantity.fill('2');
  await form.getByRole('button', { name: 'Add seats', exact: true }).click();
  await expect(page.getByText('Seats added. 2 seats available.')).toBeVisible();
  await expect(card).toContainText('2 seats');
  await expect(bookButton).toBeEnabled();

  const buyer = await registerBuyer(page.request, 'seat-browser-buyer@example.org');
  await page.getByRole('button', { name: 'Sign out' }).click();
  const profile = page.waitForResponse('**/api/auth/me');
  await signIn(page, buyer);
  await profile;
  await expect(card.getByRole('button', { name: 'Add seats' })).toHaveCount(0);
  await bookButton.click();
  await page.getByLabel('Number of tickets').fill('2');
  await page.getByRole('button', { name: 'Confirm booking' }).click();
  await expect(page.getByText(/Booking confirmed for One More Set/)).toBeVisible();
  await expect(card).toContainText('Sold out');
});
