import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './test',
  testMatch: '**/*.spec.ts',
  timeout: 120_000,
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: process.env.PROJECTS_URL ?? 'http://127.0.0.1:3770',
    browserName: 'chromium',
    // Headless Linux hinting shifts glyphs between pixels and makes captured text look unevenly spaced.
    launchOptions: { args: ['--font-render-hinting=none'] },
    trace: 'retain-on-failure',
  },
});
