import { expect, test } from '@playwright/test';
import { apiToken, publishViaApi, registerBuyer, signIn } from '../support/browser-events.js';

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
  const [confirmation] = await Promise.all([
    page.waitForRequest(request =>
      request.method() === 'POST' &&
      new URL(request.url()).pathname === '/api/events/' + event.id + '/book'
    ),
    page.getByRole('button', { name: 'Confirm booking' }).click(),
  ]);

  expect(confirmation.postDataJSON().expectedTicketPrice).toBe(event.ticketPrice);
  await expect(page.getByText(/Booking confirmed for The Waterfront Show/)).toContainText('₹591.50');
  await expect(card).toContainText('1 seat');
});

test('Booking race refreshes the sold-out card when another signed-in buyer takes its seat', async ({ page }) => {
  const event = await publishViaApi(page, 'PLAYWRIGHT-BOOK-RACE', 'One Seat Show', { seatsAvailable: 1 });
  const first = await registerBuyer(page.request, 'browser-first-seat@example.org');
  const second = await registerBuyer(page.request, 'browser-second-seat@example.org');
  await signIn(page, first);
  const card = page.getByRole('article', { name: event.name });
  const bookingButton = card.getByRole('button', { name: 'Book', exact: true });
  await bookingButton.click();
  const competingToken = await apiToken(page.request, second);
  const competing = await page.request.post('/api/events/' + event.id + '/book', {
    headers: { Authorization: 'Bearer ' + competingToken }, data: { tickets: 1 },
  });
  expect(competing.status()).toBe(201);

  await page.getByRole('button', { name: 'Confirm booking' }).click();
  await expect(page.getByRole('alert')).toHaveText('Not enough seats are available.');
  await expect(card).toContainText('Sold out');
  await expect(bookingButton).toBeDisabled();
  await expect(page.getByText(/Booking confirmed for One Seat Show/)).toHaveCount(0);
});

test('Booking cutoff disables the open form and the card when the event starts', async ({ page }) => {
  const start = Date.now() + 60000;
  const event = await publishViaApi(page, 'PLAYWRIGHT-BOOK-CUTOFF', 'Doors Closing', {
    startsAt: new Date(start).toISOString(), seatsAvailable: 1,
  });
  await page.clock.install({ time: new Date(start - 30000) });
  await signIn(page, await registerBuyer(page.request, 'browser-cutoff@example.org'));
  const card = page.getByRole('article', { name: event.name });
  const book = card.getByRole('button', { name: 'Book', exact: true });
  await book.click();
  const confirm = page.getByRole('button', { name: 'Confirm booking' });
  await expect(confirm).toBeEnabled();
  await page.clock.fastForward(31000);
  await expect(confirm).toBeDisabled();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(book).toBeDisabled();
});
