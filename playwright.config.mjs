import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './apps/admin/tests',
  timeout: 30000,
  maxFailures: 1,
  use: { baseURL: 'http://127.0.0.1:4173', headless: true, trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  webServer: { command: 'npm run dev --workspace @squadhub2/admin -- --host 127.0.0.1 --port 4173', url: 'http://127.0.0.1:4173/tests/age-groups.html', reuseExistingServer: false },
});
