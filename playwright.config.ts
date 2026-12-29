import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: 'browser',
  testMatch: '**/*.pw.ts',
  use: { baseURL: process.env.MV_URL || 'http://127.0.0.1:5273', viewport: { width: 1440, height: 900 } },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    { name: 'webkit', use: { browserName: 'webkit' } },
  ],
  workers: 2,
  timeout: 30000,
})
