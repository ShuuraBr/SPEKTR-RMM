import { test, expect } from '@playwright/test';

test.describe('Spektr RMM — Public & Auth Flows', () => {
  test('login page renders and surfaces corporate SSO button when domain matches', async ({ page }) => {
    await page.route('**/api/auth/sso/discover*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          providers: [
            {
              id: 'sso-entra-1',
              provider_type: 'entra',
              display_name: 'Entrar com Microsoft Entra ID',
              start_url: '/api/auth/sso/sso-entra-1/start',
            },
          ],
        }),
      });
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
    const userJson = encodeURIComponent(JSON.stringify({ id: 'u1', email: 'a@b.com', role: 'admin', name: 'Test' }));
    await page.goto(`/auth#_t=mock-jwt-123&_rt=mock-refresh-456&_u=${userJson}`);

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

test.describe('Spektr RMM — Wave 3 Enterprise UI (Mocked API)', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('spektr_token', 'e2e-mock-jwt');
      localStorage.setItem('spektr_refresh_token', 'e2e-mock-refresh');
      localStorage.setItem(
        'spektr_user',
        JSON.stringify({
          id: 'u-admin',
          email: 'admin@objetiva.com.br',
          name: 'Admin E2E',
          role: 'admin',
          client_id: 'c1',
          plan: 'Enterprise',
          features: ['machines', 'inventory', 'telemetry', 'patches', 'tickets', 'settings'],
        })
      );
    });
  });

  test('/patches Anéis & Rollouts tab renders rings and rollout controls', async ({ page }) => {
    await page.route('**/api/patches/summary', (r) => r.fulfill({ json: [] }));
    await page.route('**/api/patches/jobs', (r) => r.fulfill({ json: [] }));
    await page.route('**/api/patches/third-party', (r) => r.fulfill({ json: [] }));
    await page.route('**/api/maintenance-windows', (r) => r.fulfill({ json: [] }));
    await page.route('**/api/patches/rings', (r) =>
      r.fulfill({
        json: [
          { machine_id: 'm1', hostname: 'PDV-CANARY-01', status: 'online', ring: 'canary' },
          { machine_id: 'm2', hostname: 'SRV-PROD-01', status: 'online', ring: 'production' },
        ],
      })
    );
    await page.route('**/api/patches/rollouts', (r) => r.fulfill({ json: [] }));

    await page.goto('/patches');
    await page.getByRole('button', { name: 'Anéis & Rollouts' }).click();
    await expect(page.getByText('Iniciar Rollout Progressivo')).toBeVisible();
    await expect(page.getByText('PDV-CANARY-01')).toBeVisible();
  });

  test('/tickets displays SLA compliance bar from /api/tickets/sla-summary', async ({ page }) => {
    await page.route('**/api/tickets/sla-summary', (r) =>
      r.fulfill({
        json: {
          sla_targets_hours: { critical: 1, high: 4, normal: 24, low: 72 },
          total_evaluated: 20,
          open_count: 2,
          breached_open: 0,
          at_risk_open: 1,
          compliance_pct: 95.0,
        },
      })
    );
    await page.route('**/api/tickets*', (r) => r.fulfill({ json: [] }));
    await page.route('**/api/machines*', (r) => r.fulfill({ json: [] }));

    await page.goto('/tickets');
    await expect(page.getByText(/Conformidade SLA:/i)).toBeVisible();
    await expect(page.getByText('95%')).toBeVisible();
  });
});
