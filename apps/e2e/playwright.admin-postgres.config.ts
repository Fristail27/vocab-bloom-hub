import { defineConfig } from '@playwright/test';

import config from './playwright.config';

const servers = Array.isArray(config.webServer) ? config.webServer : [];
if (!process.env.ADMIN_E2E_POSTGRES_URL) throw new Error('Set ADMIN_E2E_POSTGRES_URL');

export default defineConfig({
  ...config,
  projects: config.projects?.map((project) =>
    project.name === 'chromium' ? { ...project, testMatch: /schema-admin\.pg\.ts/ } : project,
  ),
  webServer: [
    {
      ...servers[0],
      command: 'node helpers/site-postgres.mjs',
      gracefulShutdown: { signal: 'SIGTERM', timeout: 15_000 },
    },
    ...servers.slice(1),
  ],
});
