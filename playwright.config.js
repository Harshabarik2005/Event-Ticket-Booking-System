import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/browser',
  globalSetup: './tests/support/browser-server.js',
  workers: 1,
  use: {
    baseURL: `http://127.0.0.1:${process.env.E2E_PORT || 4173}`,
    channel: process.env.PLAYWRIGHT_CHANNEL,
  },
});
