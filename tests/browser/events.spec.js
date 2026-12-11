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
