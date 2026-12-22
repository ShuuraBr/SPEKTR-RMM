// backend/src/lib/openapi.ts
// Spektr RMM — OpenAPI 3.1.0 Specification Generator from Zod v4 Schemas (Zero External Deps)
import { z } from 'zod';
import {
  LoginSchema,
  RegisterPilotSchema,
  TwoFaLoginVerifySchema,
  RefreshTokenSchema,
  LogoutSchema,
  ChangePasswordSchema,
  WebhookCreateSchema,
  SelfHealingRuleCreateSchema,
  ClientUpsertSchema,
  CompanyUserCreateSchema,
  CompanyUserUpdateSchema,
  AdminImpersonateSchema,
  AgentUpdateNotifySchema,
  PatchRingAssignSchema,
  PatchRingRolloutCreateSchema,
  SsoProviderUpsertSchema,
  AsaasSubscribeSchema,
} from './schemas';

function safeZodToSchema(schema: z.ZodTypeAny): Record<string, any> {
  try {
    const json = z.toJSONSchema(schema, { unrepresentable: 'any' }) as Record<string, any>;
    delete json.$schema;
    return json;
  } catch {
    return { type: 'object' };
  }
}

export function buildOpenApiSpec(version: string, serverUrl = 'https://api-spektr.objetivaatacadista.com.br'): Record<string, any> {
  const schemas: Record<string, any> = {
    LoginRequest: safeZodToSchema(LoginSchema),
    RegisterPilotRequest: safeZodToSchema(RegisterPilotSchema),
    TwoFaLoginVerifyRequest: safeZodToSchema(TwoFaLoginVerifySchema),
    RefreshTokenRequest: safeZodToSchema(RefreshTokenSchema),
    LogoutRequest: safeZodToSchema(LogoutSchema),
    ChangePasswordRequest: safeZodToSchema(ChangePasswordSchema),
    WebhookCreateRequest: safeZodToSchema(WebhookCreateSchema),
    SelfHealingRuleCreateRequest: safeZodToSchema(SelfHealingRuleCreateSchema),
    ClientUpsertRequest: safeZodToSchema(ClientUpsertSchema),
    CompanyUserCreateRequest: safeZodToSchema(CompanyUserCreateSchema),
    CompanyUserUpdateRequest: safeZodToSchema(CompanyUserUpdateSchema),
    AdminImpersonateRequest: safeZodToSchema(AdminImpersonateSchema),
    AgentUpdateNotifyRequest: safeZodToSchema(AgentUpdateNotifySchema),
    PatchRingAssignRequest: safeZodToSchema(PatchRingAssignSchema),
    PatchRingRolloutCreateRequest: safeZodToSchema(PatchRingRolloutCreateSchema),
    SsoProviderUpsertRequest: safeZodToSchema(SsoProviderUpsertSchema),
    AsaasSubscribeRequest: safeZodToSchema(AsaasSubscribeSchema),
    ErrorResponse: {
      type: 'object',
      properties: { error: { type: 'string' } },
      required: ['error'],
    },
  };

  const bearer = [{ BearerAuth: [] }];
  const jsonBody = (ref: string) => ({
    required: true,
    content: { 'application/json': { schema: { $ref: `#/components/schemas/${ref}` } } },
  });

  return {
    openapi: '3.1.0',
    info: {
      title: 'Spektr RMM Enterprise API',
      version,
      description:
        'API corporativa de monitoramento remoto, telemetria, patching, acesso remoto (RDP/Backstage), webhooks HMAC, IA preditiva e governança multi-tenant.',
    },
    servers: [
      { url: serverUrl, description: 'API Endpoint' },
    ],
    components: {
      securitySchemes: {
        BearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
        },
      },
      schemas,
    },
    tags: [
      { name: 'Observability', description: 'Health, readiness e métricas Prometheus' },
      { name: 'Auth', description: 'Autenticação, 2FA, rotação de refresh token e revogação de sessões' },
      { name: 'Machines', description: 'Inventário, telemetria, ações remotas e energia' },
      { name: 'Webhooks & Self-Healing', description: 'Integrações com HMAC/Retry/DLQ e auto-remediação' },
      { name: 'Agent', description: 'Versão, chaves de pareamento e download de binários' },
      { name: 'Admin', description: 'Founder Cockpit, billing, planos e suporte auditado' },
    ],
    paths: {
      '/health': {
        get: {
          tags: ['Observability'],
          summary: 'Liveness probe',
          responses: { '200': { description: 'Processo ativo' } },
        },
      },
      '/health/ready': {
        get: {
          tags: ['Observability'],
          summary: 'Readiness probe profundo (MySQL, Cache e estado do cluster WS)',
          responses: {
            '200': { description: 'Dependências saudáveis' },
            '503': { description: 'MySQL indisponível / degradado' },
          },
        },
      },
      '/metrics': {
        get: {
          tags: ['Observability'],
          summary: 'Métricas Prometheus (Bearer METRICS_TOKEN ou JWT superadmin)',
          security: bearer,
          responses: { '200': { description: 'text/plain Prometheus exposition format' } },
        },
      },
      '/api/auth/login': {
        post: {
          tags: ['Auth'],
          summary: 'Autenticar usuário (retorna JWT + refresh_token ou desafio 2FA)',
          requestBody: jsonBody('LoginRequest'),
          responses: { '200': { description: 'Sessão iniciada' }, '401': { description: 'Credenciais inválidas' } },
        },
      },
      '/api/auth/register': {
        post: {
          tags: ['Auth'],
          summary: 'Cadastro self-service de piloto gratuito (14 dias / 10 endpoints)',
          requestBody: jsonBody('RegisterPilotRequest'),
          responses: { '201': { description: 'Organização e sessão criadas' } },
        },
      },
      '/api/auth/2fa/login-verify': {
        post: {
          tags: ['Auth'],
          summary: 'Concluir login com código TOTP ou e-mail OTP',
          requestBody: jsonBody('TwoFaLoginVerifyRequest'),
          responses: { '200': { description: 'Sessão autenticada' } },
        },
      },
      '/api/auth/refresh': {
        post: {
          tags: ['Auth'],
          summary: 'Rotacionar refresh token (com detecção automática de reuso)',
          requestBody: jsonBody('RefreshTokenRequest'),
          responses: { '200': { description: 'Novo par token + refresh_token' }, '401': { description: 'Expirado ou revogado' } },
        },
      },
      '/api/auth/logout': {
        post: {
          tags: ['Auth'],
          summary: 'Revogar token atual (JTI) e refresh token',
          security: bearer,
          requestBody: jsonBody('LogoutRequest'),
          responses: { '200': { description: 'Sessão encerrada' } },
        },
      },
      '/api/auth/logout-all': {
        post: {
          tags: ['Auth'],
          summary: 'Revogar imediatamente todas as sessões ativas do usuário',
          security: bearer,
          responses: { '200': { description: 'Todas as sessões revogadas' } },
        },
      },
      '/api/auth/change-password': {
        post: {
          tags: ['Auth'],
          summary: 'Alterar senha e revogar sessões anteriores',
          security: bearer,
          requestBody: jsonBody('ChangePasswordRequest'),
          responses: { '200': { description: 'Senha alterada e novo par de tokens emitido' } },
        },
      },
      '/api/machines': {
        get: {
          tags: ['Machines'],
          summary: 'Listar endpoints da organização com status e telemetria resumida',
          security: bearer,
          responses: { '200': { description: 'Lista de máquinas' } },
        },
      },
      '/api/webhooks': {
        get: {
          tags: ['Webhooks & Self-Healing'],
          summary: 'Listar webhooks configurados',
          security: bearer,
          responses: { '200': { description: 'Webhooks ativos/inativos' } },
        },
        post: {
          tags: ['Webhooks & Self-Healing'],
          summary: 'Criar webhook (WhatsApp, Teams, Slack ou Generic com proteção anti-SSRF)',
          security: bearer,
          requestBody: jsonBody('WebhookCreateRequest'),
          responses: { '200': { description: 'Webhook criado' } },
        },
      },
      '/api/webhooks/{id}/deliveries': {
        get: {
          tags: ['Webhooks & Self-Healing'],
          summary: 'Histórico de entregas e Dead Letter Queue (DLQ) do webhook',
          security: bearer,
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Últimas 50 entregas' } },
        },
      },
      '/api/webhooks/deliveries/{deliveryId}/replay': {
        post: {
          tags: ['Webhooks & Self-Healing'],
          summary: 'Reenviar entrega falhada / DLQ',
          security: bearer,
          parameters: [{ name: 'deliveryId', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Resultado do reenvio' } },
        },
      },
      '/api/self-healing/rules': {
        post: {
          tags: ['Webhooks & Self-Healing'],
          summary: 'Criar regra condicional de auto-remediação',
          security: bearer,
          requestBody: jsonBody('SelfHealingRuleCreateRequest'),
          responses: { '200': { description: 'Regra criada' } },
        },
      },
      '/api/agent/version': {
        get: {
          tags: ['Agent'],
          summary: 'Consultar versão atual, SHA-256 e URL de download do agente',
          responses: { '200': { description: 'Metadados de versão' } },
        },
      },
      '/api/agent/download/{keyId}': {
        get: {
          tags: ['Agent'],
          summary: 'Baixar executável do agente com chave corporativa embutida',
          parameters: [{ name: 'keyId', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Binário PE Windows' } },
        },
      },
      '/api/admin/users/{id}/impersonate': {
        post: {
          tags: ['Admin'],
          summary: 'Iniciar sessão temporária de suporte auditada (superadmin)',
          security: bearer,
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          requestBody: jsonBody('AdminImpersonateRequest'),
          responses: { '200': { description: 'Token temporário de impersonação' } },
        },
      },
      '/api/patches/rollouts': {
        get: {
          tags: ['Machines'],
          summary: 'Listar rollouts progressivos em anéis (Canary -> Piloto -> Produção)',
          security: bearer,
          responses: { '200': { description: 'Lista de rollouts' } },
        },
        post: {
          tags: ['Machines'],
          summary: 'Iniciar rollout progressivo de patches por anéis com auto-halt',
          security: bearer,
          requestBody: jsonBody('PatchRingRolloutCreateRequest'),
          responses: { '201': { description: 'Rollout iniciado no anel Canary' } },
        },
      },
      '/api/sso/providers': {
        post: {
          tags: ['Auth'],
          summary: 'Configurar provedor SSO OIDC (Microsoft Entra ID / Google Workspace / OIDC)',
          security: bearer,
          requestBody: jsonBody('SsoProviderUpsertRequest'),
          responses: { '200': { description: 'Provedor salvo' } },
        },
      },
      '/api/auth/sso/discover': {
        get: {
          tags: ['Auth'],
          summary: 'Descobrir provedor SSO ativo por domínio de e-mail',
          responses: { '200': { description: 'Provedores correspondentes' } },
        },
      },
      '/api/billing/asaas/subscribe': {
        post: {
          tags: ['Admin'],
          summary: 'Criar assinatura recorrente Asaas (PIX / Boleto / Cartão)',
          security: bearer,
          requestBody: jsonBody('AsaasSubscribeRequest'),
          responses: { '201': { description: 'Assinatura e cobrança inicial criadas' } },
        },
      },
      '/api/billing/asaas/webhook': {
        post: {
          tags: ['Admin'],
          summary: 'Webhook Asaas (autenticado por asaas-access-token)',
          responses: { '200': { description: 'Evento processado' } },
        },
      },
      '/api/tickets/sla-summary': {
        get: {
          tags: ['Machines'],
          summary: 'Resumo de cumprimento de SLA dos chamados de Help Desk',
          security: bearer,
          responses: { '200': { description: 'Métricas de SLA' } },
        },
      },
    },
  };
}

export function renderApiDocsHtml(specUrl = '/openapi.json', version = '2.50'): string {
  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Spektr RMM API Docs (OpenAPI 3.1)</title>
  <style>
    :root { --bg:#000928; --card:#081644; --accent:#0E2E9B; --green:#00965E; --fg:#F2F5FF; --muted:#94A3B8; }
    * { box-sizing:border-box; }
    body { margin:0; font-family:system-ui,-apple-system,sans-serif; background:var(--bg); color:var(--fg); line-height:1.5; }
    header { padding:20px 28px; border-bottom:1px solid rgba(255,255,255,.1); display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:12px; }
    header h1 { margin:0; font-size:20px; }
    .badge { background:var(--green); color:#fff; padding:3px 10px; border-radius:999px; font-size:12px; font-weight:600; }
    main { max-width:1080px; margin:24px auto; padding:0 20px 48px; }
    .toolbar { display:flex; gap:10px; margin-bottom:18px; }
    .toolbar input { flex:1; padding:10px 14px; border-radius:8px; border:1px solid rgba(255,255,255,.15); background:var(--card); color:var(--fg); }
    .toolbar a { padding:10px 14px; border-radius:8px; background:var(--accent); color:#fff; text-decoration:none; font-weight:600; font-size:13px; }
    .ep { background:var(--card); border:1px solid rgba(255,255,255,.08); border-radius:10px; padding:14px 16px; margin-bottom:10px; }
    .ep-head { display:flex; align-items:center; gap:10px; flex-wrap:wrap; }
    .m { font-weight:700; font-size:11px; padding:3px 8px; border-radius:6px; text-transform:uppercase; }
    .m-get { background:#00965E; } .m-post { background:#0E2E9B; } .m-patch { background:#D97706; } .m-delete { background:#DC2626; }
    code { font-family:ui-monospace,Consolas,monospace; font-size:13px; }
    .desc { color:var(--muted); font-size:13px; margin-top:6px; }
    .tag { font-size:11px; color:#93C5FD; margin-left:auto; }
  </style>
</head>
<body>
  <header>
    <div><h1>Spektr RMM — OpenAPI 3.1 Reference</h1></div>
    <span class="badge">v${version}</span>
  </header>
  <main>
    <div class="toolbar">
      <input id="q" type="search" placeholder="Filtrar endpoints por caminho, método ou tag..." />
      <a href="${specUrl}" target="_blank" rel="noopener">Baixar openapi.json</a>
    </div>
    <div id="list">Carregando especificação...</div>
  </main>
  <script>
    fetch('${specUrl}').then(r => r.json()).then(spec => {
      const items = [];
      for (const [path, methods] of Object.entries(spec.paths || {})) {
        for (const [method, op] of Object.entries(methods)) {
          items.push({ method, path, summary: op.summary || '', tag: (op.tags || [])[0] || '' });
        }
      }
      const list = document.getElementById('list');
      const render = (term) => {
        const t = term.toLowerCase();
        const filtered = items.filter(i => (i.method + ' ' + i.path + ' ' + i.summary + ' ' + i.tag).toLowerCase().includes(t));
        list.innerHTML = filtered.map(i =>
          '<div class="ep"><div class="ep-head"><span class="m m-' + i.method + '">' + i.method + '</span><code>' + i.path + '</code><span class="tag">' + i.tag + '</span></div><div class="desc">' + i.summary + '</div></div>'
        ).join('') || '<p>Nenhum endpoint encontrado.</p>';
      };
      render('');
      document.getElementById('q').addEventListener('input', e => render(e.target.value));
    }).catch(() => { document.getElementById('list').textContent = 'Falha ao carregar ${specUrl}.'; });
  </script>
</body>
</html>`;
}
