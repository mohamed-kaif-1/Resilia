import { defineConfig, devices } from '@playwright/test';

function mergeNoProxy(...values: Array<string | undefined>): string {
  const seen = new Set<string>();
  const tokens: string[] = [];
  for (const val of values) {
    if (!val) {
      continue;
    }
    for (const part of val.split(',')) {
      const trimmed = part.trim();
      if (trimmed.length > 0 && !seen.has(trimmed)) {
        seen.add(trimmed);
        tokens.push(trimmed);
      }
    }
  }
  for (const localHost of ['127.0.0.1', 'localhost']) {
    if (!seen.has(localHost)) {
      seen.add(localHost);
      tokens.push(localHost);
    }
  }
  return tokens.join(',');
}

const mergedNoProxy = mergeNoProxy(process.env.NO_PROXY, process.env.no_proxy);
process.env.NO_PROXY = mergedNoProxy;
process.env.no_proxy = mergedNoProxy;

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 30000,
  },
});
