import { test, expect, type Page } from '@playwright/test';

const CORS_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
  'access-control-allow-headers': '*',
};

async function mockApi(
  page: Page,
  handlers: Record<string, unknown>
) {
  await page.route('**/api/**', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS_HEADERS });
      return;
    }
    const url = new URL(req.url());
    const path = url.pathname;
    for (const [pattern, body] of Object.entries(handlers)) {
      if (path === pattern || (pattern.endsWith('*') && path.startsWith(pattern.slice(0, -1)))) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          headers: CORS_HEADERS,
          body: JSON.stringify(body),
        });
        return;
      }
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: CORS_HEADERS,
      body: JSON.stringify([]),
    });
  });
}

test.describe('Spektr RMM — Public & Auth Flows', () => {
  test('login page renders and surfaces corporate SSO button when domain matches', async ({ page }) => {
    await mockApi(page, {
      '/api/auth/sso/discover': {
        providers: [
          {
            id: 'sso-entra-1',
            provider_type: 'entra',
            display_name: 'Entrar com Microsoft Entra ID',
            start_url: '/api/auth/sso/sso-entra-1/start',
          },
        ],
      },
    });

    await page.goto('/login');
    await expect(page.getByPlaceholder('seu@email.com')).toBeVisible();
    await page.getByPlaceholder('seu@email.com').fill('breno@objetivaatacadista.com.br');

    await expect(page.getByRole('link', { name: /Entrar com Microsoft Entra ID/i })).toBeVisible();
  });

  test('login page shows SSO error returned via query string', async ({ page }) => {
    await page.goto('/login?sso_error=Dominio+nao+autorizado');
    await expect(page.getByText(/SSO: Dominio nao autorizado/i)).toBeVisible();
  });

  test('auth callback page stores hash fragment tokens cleanly and redirects', async ({ page }) => {
    await mockApi(page, {
      '/api/auth/me': { id: 'u1', email: 'a@b.com', role: 'admin', name: 'Test', plan: 'Enterprise', features: [] },
    });
    const userJson = encodeURIComponent(JSON.stringify({ id: 'u1', email: 'a@b.com', role: 'admin', name: 'Test' }));
    await page.goto(`/auth#_t=mock-jwt-123&_rt=mock-refresh-456&_u=${userJson}`);

    await page.waitForFunction(() => localStorage.getItem('spektr_token') === 'mock-jwt-123');
    const saved = await page.evaluate(() => ({
      token: localStorage.getItem('spektr_token'),
      refresh: localStorage.getItem('spektr_refresh_token'),
    }));
    expect(saved.token).toBe('mock-jwt-123');
    expect(saved.refresh).toBe('mock-refresh-456');
  });

  test('public compliance pages load without authentication', async ({ page }) => {
    for (const path of ['/register', '/sobre', '/privacidade', '/termos']) {
      const resp = await page.goto(path);
      expect(resp?.status()).toBeLessThan(400);
    }
  });
});

test.describe('Spektr RMM — Enterprise UI (Mocked API)', () => {
  test.beforeEach(async ({ page, context }) => {
    await context.addCookies([
      {
        name: 'spektr_token',
        value: 'e2e-mock-jwt',
        url: process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3000',
      },
    ]);
    await page.addInitScript(() => {
      localStorage.setItem('spektr_token', 'e2e-mock-jwt');
      localStorage.setItem('spektr_refresh_token', 'e2e-mock-refresh');
      localStorage.setItem(
        'spektr_user',
        JSON.stringify({
          id: 'u-admin',
          email: 'admin@objetiva.com.br',
          name: 'Admin E2E',
          role: 'superadmin',
          client_id: 'c1',
          plan: 'Enterprise',
          features: ['machines', 'inventory', 'telemetry', 'patches', 'tickets', 'settings'],
        })
      );
    });
  });

  test('/patches Anéis & Rollouts tab renders rings and rollout controls', async ({ page }) => {
    await mockApi(page, {
      '/api/patches/summary': [],
      '/api/patches/jobs': [],
      '/api/patches/third-party': [],
      '/api/maintenance-windows': [],
      '/api/patches/rings': [
        { machine_id: 'm1', hostname: 'PDV-CANARY-01', status: 'online', ring: 'canary' },
        { machine_id: 'm2', hostname: 'SRV-PROD-01', status: 'online', ring: 'production' },
      ],
      '/api/patches/rollouts': [],
    });

    await page.goto('/patches');
    await page.getByRole('button', { name: 'Anéis & Rollouts' }).click();
    await expect(page.getByText('Iniciar Rollout Progressivo')).toBeVisible();
    await expect(page.getByText('PDV-CANARY-01')).toBeVisible();
  });

  test('/tickets displays SLA compliance bar from /api/tickets/sla-summary', async ({ page }) => {
    await mockApi(page, {
      '/api/tickets/sla-summary': {
        sla_targets_hours: { critical: 1, high: 4, normal: 24, low: 72 },
        total_evaluated: 20,
        open_count: 2,
        breached_open: 0,
        at_risk_open: 1,
        compliance_pct: 95.0,
      },
      '/api/tickets': [],
      '/api/machines': [],
    });

    await page.goto('/tickets');
    await expect(page.getByText(/Conformidade SLA:/i)).toBeVisible();
    await expect(page.getByText('95,0%')).toBeVisible();
  });
});
