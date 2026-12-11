import { expect, test } from '@playwright/test';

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
