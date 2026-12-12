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

test('Retrying a lost add-seats response leaves one increment', async ({ page }) => {
  const event = await publishViaApi(page, 'RETRY-SEATS', 'Matinee', { seatsAvailable: 10 });
  await signIn(page, browserAdmin);
  const card = page.getByRole('article', { name: event.name });
  await card.getByRole('button', { name: 'Add seats' }).click();
  const form = page.getByRole('region', { name: 'Add seats for Matinee' });
  await form.getByLabel('Seats to add').fill('5');
  await page.route('**/add-seats', async route => {
    const response = await route.fetch();
    expect(response.status()).toBe(200);
    await route.abort();
  }, { times: 1 });
  const submit = form.getByRole('button', { name: 'Add seats', exact: true });
  await submit.click();
  await expect(form.getByRole('alert')).toContainText('Could not confirm');
  await submit.click();
  await expect(page.getByRole('alert')).toContainText('already added');
  await page.reload();
  await expect(card).toContainText('15 seats');
});

test('The add-seats form shows a capacity conflict and accepts a corrected quantity', async ({ page }) => {
  const max = 2147483647;
  const event = await publishViaApi(page, 'RESTOCK-UI-LIMIT', 'Capacity showcase', { seatsAvailable: max - 1 });
  await signIn(page, browserAdmin);
  const card = page.getByRole('article', { name: event.name });
  await card.getByRole('button', { name: 'Add seats' }).click();
  const form = page.getByRole('region', { name: 'Add seats for Capacity showcase' });
  const quantity = form.getByLabel('Seats to add');
  await quantity.fill('2');
  await form.getByRole('button', { name: 'Add seats', exact: true }).click();
  await expect(form.getByRole('alert')).toContainText('capacity cannot exceed');
  await expect(card).toContainText((max - 1) + ' seats');

  await quantity.fill('1');
  await form.getByRole('button', { name: 'Add seats', exact: true }).click();
  await expect(page.getByText('Seats added. ' + max + ' seats available.')).toBeVisible();
  await expect(card).toContainText(max + ' seats');
});
