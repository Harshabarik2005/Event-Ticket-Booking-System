import { expect, test } from '@playwright/test';
import { invitedUser } from '../support/browser-admin.js';

async function fillCredentials(page, email, password) {
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
}

test('U1: a new account returns the visitor to sign-in with confirmation', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Create an account' }).click();
  await expect(page.getByRole('heading', { name: 'Create an account' })).toBeVisible();
  await fillCredentials(page, 'new-browser-account@example.org', 'first browser password');
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible();
  await expect(page.getByRole('status')).toHaveText('Account created. Sign in to continue.');
  await expect(page.getByLabel('Email address')).toHaveValue('new-browser-account@example.org');
});

test('U2: a signed-in visitor sees the empty dashboard and stays signed in after reload', async ({ page }) => {
  const email = 'dashboard-browser@example.org';
  const password = 'a dashboard password';
  const response = await page.request.post('/api/auth/register', { data: { email, password } });
  expect(response.status()).toBe(201);
  await page.goto('/');
  await fillCredentials(page, email, password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Upcoming events' })).toBeVisible();
  await expect(page.getByText('No upcoming events yet.')).toBeVisible();
  await page.reload();
  await expect(page.getByText('No upcoming events yet.')).toBeVisible();
});

test('An invited user can correct a failed code and gain admin controls after sign-in', async ({ page }) => {
  await page.goto('/#admin-invite');
  await fillCredentials(page, invitedUser.email, invitedUser.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  const code = page.getByLabel('Invitation code');
  const accept = page.getByRole('button', { name: 'Accept invitation' });
  await expect(code).toBeVisible();
  await code.fill('invalid');
  await accept.click();
  await expect(page.getByRole('alert')).toContainText('invalid or has expired');
  await code.fill(process.env.TEST_ADMIN_INVITE);
  await accept.click();
  await expect(page.getByRole('button', { name: 'Create event' })).toBeVisible();
  await expect(page).toHaveURL(/#events$/);
});

test('U3: the forms show registration and login errors from the server', async ({ page }) => {
  const email = 'form-errors@example.org';
  const password = 'valid browser password';
  expect((await page.request.post('/api/auth/register', { data: { email, password } })).status()).toBe(201);
  await page.goto('/');
  await page.getByRole('button', { name: 'Create an account' }).click();
  await fillCredentials(page, email, password);
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText('An account already uses this email.');
  await page.getByRole('button', { name: 'Back to sign in' }).click();
  await fillCredentials(page, email, 'incorrect password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText('Email or password is incorrect.');
});

test('U3: an unavailable events request gives recovery guidance instead of an empty list', async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem('ticket-booking-session', 'temporary-test-token'));
  await page.route('**/api/auth/me', route => route.fulfill({ json: { user: { role: 'user' } } }));
  await page.route('**/api/events', route => route.fulfill({ status: 503, json: { error: 'Unavailable' } }));
  await page.goto('/');
  await expect(page.getByRole('alert')).toHaveText('Could not load events. Try refreshing the page.');
  await expect(page.getByText('No upcoming events yet.')).toHaveCount(0);
});

test('Sign out offers a retry when the server cannot confirm logout', async ({ page }) => {
  const email = 'browser-logout@example.org';
  const password = 'browser logout password';
  const registered = await page.request.post('/api/auth/register', {
    data: { email, password },
  });
  expect(registered.status()).toBe(201);

  await page.goto('/');
  await fillCredentials(page, email, password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();

  const signOut = page.getByRole('button', { name: 'Sign out', exact: true });
  await expect(signOut).toBeVisible();
  await page.route('**/api/auth/logout', route =>
    route.fulfill({ status: 503, json: { error: 'Temporarily unavailable' } }),
    { times: 1 },
  );

  await signOut.click();
  await expect(page.getByRole('alert')).toContainText('Could not confirm sign-out');
  await expect(signOut).toBeEnabled();

  const [logout] = await Promise.all([
    page.waitForResponse(response =>
      response.url().endsWith('/api/auth/logout') &&
      response.request().method() === 'POST'
    ),
    signOut.click(),
  ]);
  expect(logout.status()).toBe(204);
  await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible();
});

test('U3: an invalidated session returns the visitor to sign-in and clears the token', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => sessionStorage.setItem('ticket-booking-session', 'a'.repeat(43)));
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByRole('status')).toHaveText('Your session ended. Sign in again.');
  expect(await page.evaluate(() => sessionStorage.getItem('ticket-booking-session'))).toBeNull();
});

test('U3: an expired permissions request returns the visitor to sign-in', async ({ page }) => {
  await page.route('**/api/events', route => route.fulfill({ json: [] }));
  await page.goto('/');
  await page.evaluate(() => sessionStorage.setItem('ticket-booking-session', 'a'.repeat(43)));
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible();
  await expect(page.getByRole('status')).toHaveText('Your session ended. Sign in again.');
});
