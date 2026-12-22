// backend/src/lib/schemas.ts
// Spektr RMM — Zod Request Validation Schemas
import { z, ZodSchema } from 'zod';

export function validate<T extends z.ZodTypeAny>(schema: T, body: unknown): { data: z.infer<T> } | { error: string } {
  const result = schema.safeParse(body ?? {});
  if (!result.success) {
    const issue = result.error.issues[0];
    return { error: `${issue.path.join('.') || 'body'}: ${issue.message}` };
  }
  return { data: result.data };
}

// Sanitizador anti-perturbação Parseltongue / Zero-Width / Injeção de caracteres invisíveis
const cleanHiddenChars = (val: string) =>
  typeof val === 'string' ? val.replace(/[\u200B-\u200D\uFEFF\u202A-\u202E]/g, '').trim() : val;

const optStr = z.string().trim().optional().nullable();
const optNum = z.coerce.number().optional().nullable();
const idList = z.array(z.string().min(1)).max(500);

export const LoginSchema = z.object({
  email: z.string().transform(cleanHiddenChars).pipe(z.string().email('Email inválido')),
  password: z.string().min(1, 'Senha obrigatória'),
  turnstile_token: z.string().optional(),
});
export const TwoFaLoginVerifySchema = z.object({
  pending_token: z.string().min(1),
  code: z.string().min(1),
});
export const ClientPlanSchema = z.object({
  plan: z.enum(['Básico', 'Intermediário', 'Premium']),
});
export const ChangePasswordSchema = z.object({
  current_password: z.string().min(1),
  new_password: z.string().min(8, 'A nova senha precisa ter ao menos 8 caracteres'),
});
export const TwoFaConfirmSchema = z.object({
  secret: z.string().min(1),
  code: z.string().min(1),
});
export const TwoFaConfirmEmailSchema = z.object({
  confirm_token: z.string().min(1),
  code: z.string().min(1),
});
export const TwoFaDisableSchema = z.object({
  password: z.string().min(1),
});
export const RefreshTokenSchema = z.object({
  refresh_token: z.string().min(16, 'Refresh token inválido'),
});
export const LogoutSchema = z.object({
  refresh_token: z.string().optional(),
});
export const PatchRingAssignSchema = z.object({
  ring: z.enum(['canary', 'pilot', 'production']),
});
export const PatchRingRolloutCreateSchema = z.object({
  name: z.string().trim().min(2, 'Nome do rollout obrigatório').max(160),
  patch_kind: z.enum(['windows', 'third_party']).default('windows'),
  machine_ids: idList.min(1, 'Selecione ao menos uma máquina'),
  targets: z.array(z.string().trim().min(1)).min(1, 'Informe ao menos um KB ou pacote').max(200),
  max_failure_pct: z.coerce.number().min(0).max(100).default(10),
  bake_minutes: z.coerce.number().min(0).max(10080).default(60),
  canary_pct: z.coerce.number().min(0).max(50).default(10),
  pilot_pct: z.coerce.number().min(0).max(70).default(25),
});
export const SsoProviderUpsertSchema = z.object({
  provider_type: z.enum(['entra', 'google', 'oidc']),
  display_name: z.string().trim().min(2).max(120),
  issuer_url: z.string().trim().min(2).max(500),
  oauth_client_id: z.string().trim().min(4).max(255),
  oauth_client_secret: z.string().trim().min(4).max(500),
  allowed_domains: z.array(z.string().trim().min(2)).max(30).optional().default([]),
  auto_provision: z.boolean().optional().default(true),
  default_role: z.enum(['admin', 'technician', 'viewer']).optional().default('technician'),
  enabled: z.boolean().optional().default(true),
});
export const AsaasSubscribeSchema = z.object({
  client_id: z.string().trim().optional(),
  plan_slug: z.string().trim().min(1, 'Selecione o plano').max(60),
  billing_type: z.enum(['PIX', 'BOLETO', 'CREDIT_CARD']).default('PIX'),
  cycle: z.enum(['MONTHLY', 'QUARTERLY', 'SEMIANNUALLY', 'YEARLY']).default('MONTHLY'),
  value_brl: z.coerce.number().positive('Valor deve ser positivo'),
  cpf_cnpj: z.string().trim().min(11, 'Informe CPF ou CNPJ válido').max(20),
  next_due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use formato YYYY-MM-DD').optional(),
});
export const AsaasChargeCreateSchema = z.object({
  client_id: z.string().trim().min(1, 'Selecione o cliente'),
  billing_type: z.enum(['PIX', 'BOLETO', 'CREDIT_CARD', 'UNDEFINED']).default('PIX'),
  value_brl: z.coerce.number().positive('Valor deve ser positivo'),
  due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use formato YYYY-MM-DD').optional(),
  description: z.string().trim().min(2, 'Descrição obrigatória').max(500),
  cpf_cnpj: z.string().trim().min(11, 'CPF/CNPJ obrigatório').max(20).optional(),
});
export const AsaasPaymentLinkCreateSchema = z.object({
  client_id: z.string().trim().optional().nullable(),
  name: z.string().trim().min(2, 'Nome obrigatório').max(160),
  description: z.string().trim().max(500).optional(),
  billing_type: z.enum(['PIX', 'BOLETO', 'CREDIT_CARD', 'UNDEFINED']).default('UNDEFINED'),
  charge_type: z.enum(['DETACHED', 'RECURRENT']).default('DETACHED'),
  cycle: z.enum(['MONTHLY', 'QUARTERLY', 'SEMIANNUALLY', 'YEARLY']).default('MONTHLY'),
  value_brl: z.coerce.number().positive('Valor deve ser positivo'),
  due_date_limit_days: z.coerce.number().int().min(1).max(60).default(10),
});
export const AsaasNfseCreateSchema = z.object({
  client_id: z.string().trim().min(1, 'Selecione o cliente'),
  asaas_payment_id: z.string().trim().optional().nullable(),
  service_description: z.string().trim().min(5, 'Descrição do serviço obrigatória').max(2000),
  observations: z.string().trim().max(1000).optional(),
  municipal_service_name: z.string().trim().min(3, 'Nome do serviço municipal obrigatório').max(255),
  municipal_service_code: z.string().trim().max(40).optional(),
  value_brl: z.coerce.number().positive('Valor deve ser positivo'),
  effective_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use formato YYYY-MM-DD').optional(),
  iss_pct: z.coerce.number().min(0).max(10).default(2),
  retain_iss: z.boolean().default(false),
  emit_now: z.boolean().default(true),
  cpf_cnpj: z.string().trim().min(11).max(20).optional(),
});

export const ClientUpsertSchema = z.object({
  name: z.string().trim().min(1, 'Nome obrigatório'),
  contact_email: z.string().trim().email('Email inválido'),
  contact_phone: optStr,
  cnpj: optStr,
  plan: z.string().trim().min(1),
  monthly_value: optNum,
  payment_day: optNum,
  payment_method: optStr,
  contract_start: optStr,
  contract_end: optStr,
  is_active: z.union([z.boolean(), z.number()]).optional(),
  responsible_name: optStr,
  responsible_phone: optStr,
  notes: optStr,
});
export const ClientUserCreateSchema = z.object({
  email: z.string().transform(cleanHiddenChars).pipe(z.string().email('Email inválido')),
  name: z.string().transform(cleanHiddenChars).pipe(z.string().min(1)),
  role: z.string().trim().optional(),
  password: z.string().min(8).optional(),
});
export const AdminResetPasswordSchema = z.object({
  send_email: z.boolean().optional().default(true),
});
export const AdminUserStatusSchema = z.object({
  is_active: z.boolean(),
});
export const AdminImpersonateSchema = z.object({
  reason: z.string().transform(cleanHiddenChars).pipe(z.string().min(5, 'Informe o motivo do suporte (mínimo 5 caracteres)').max(300)),
});
export const CompanyUserCreateSchema = z.object({
  email: z.string().transform(cleanHiddenChars).pipe(z.string().email('Email inválido')),
  name: z.string().transform(cleanHiddenChars).pipe(z.string().min(2, 'Nome muito curto').max(120)),
  role: z.enum(['owner', 'admin', 'technician', 'viewer']).default('technician'),
  password: z.string().min(8, 'A senha precisa ter ao menos 8 caracteres').max(128).optional().or(z.literal('')),
  client_id: optStr,
});
export const CompanyUserUpdateSchema = z.object({
  name: z.string().transform(cleanHiddenChars).pipe(z.string().min(2).max(120)).optional(),
  role: z.enum(['owner', 'admin', 'technician', 'viewer']).optional(),
  is_active: z.boolean().optional(),
});
export const ClientKeySchema = z.object({
  name: optStr,
});
export const PlanCreateSchema = z.object({
  name: z.string().trim().min(2, 'Nome do plano obrigatório').max(100),
  slug: z.string().trim().regex(/^[a-z0-9_-]{2,40}$/, 'Slug deve conter apenas letras minúsculas, números, _ ou -').optional(),
  max_machines: z.coerce.number().int().min(0).default(0),
  price_monthly: z.coerce.number().min(0).default(0),
  features: z.array(z.string()).default([]),
  is_active: z.boolean().optional().default(true),
});
export const PlanUpdateSchema = z.object({
  name: optStr,
  max_machines: optNum,
  price_monthly: optNum,
  features: z.any().optional(),
  is_active: z.union([z.boolean(), z.number()]).optional(),
});
export const PaymentCreateSchema = z.object({
  reference: z.string().trim().min(1),
  due_date: z.string().min(1),
  amount: z.coerce.number(),
  payment_method: optStr,
  notes: optStr,
});
export const PaymentUpdateSchema = z.object({
  status: z.string().trim().min(1),
  paid_date: optStr,
  notes: optStr,
});
export const MachineLocationSchema = z.object({
  latitude: z.coerce.number(),
  longitude: z.coerce.number(),
});
export const AgentUpdateNotifySchema = z.object({
  current: z.string().min(1),
  latest: z.string().min(1),
});
export const AiResolveSchema = z.object({
  notes: optStr,
});
export const TerminalStartSchema = z.object({
  shell: optStr,
  mode: optStr,
  operator_name: optStr,
});
export const TerminalCommandSchema = z.object({
  session_id: z.string().min(1),
  command: z.string().min(1),
  sequence: z.coerce.number(),
});
export const TerminalEndSchema = z.object({
  session_id: z.string().min(1),
});
const wingetIdRegex = /^[A-Za-z0-9][A-Za-z0-9._+-]{1,120}$/;

export const DeploySchema = z.object({
  name: z.string().trim().min(1),
  source_type: z.enum(['url', 'upload', 'winget']).default('url'),
  source_url: z.string().trim().optional().default(''),
  package_id: z.string().trim().regex(wingetIdRegex, 'ID de pacote Winget inválido').optional().nullable(),
  args: optStr,
  machine_ids: idList.min(1, 'Selecione ao menos uma máquina'),
}).refine(
  (d) => (d.source_type === 'winget' ? Boolean(d.package_id) : Boolean(d.source_url)),
  { message: 'Informe o package_id (Winget) ou a source_url do instalador' }
);
export const GroupCreateSchema = z.object({
  name: z.string().trim().min(1),
  description: optStr,
  machine_ids: idList.optional(),
  address: optStr,
  latitude: optNum,
  longitude: optNum,
});
export const GroupUpdateSchema = z.object({
  name: optStr,
  description: optStr,
  address: optStr,
  latitude: optNum,
  longitude: optNum,
});
export const GroupMachinesSchema = z.object({
  machine_ids: idList,
});
export const ScriptUpsertSchema = z.object({
  name: z.string().trim().min(1),
  description: optStr,
  shell: optStr,
  content: z.string().min(1, 'Conteúdo do script obrigatório'),
});
export const ScriptRunSchema = z.object({
  machine_ids: idList.min(1, 'Selecione ao menos uma máquina'),
  schedule_id: optStr,
});
export const ScheduleCreateSchema = z.object({
  script_id: z.string().min(1),
  name: z.string().trim().min(1),
  schedule_type: z.string().trim().min(1),
  interval_minutes: optNum,
  fixed_cron: optStr,
  target_type: z.string().trim().min(1),
  target_group_id: optStr,
  target_machine_ids: z.array(z.string()).max(500).optional(),
});
export const UsbPolicyCreateSchema = z.object({
  name: z.string().trim().min(1),
  description: optStr,
  action: z.enum(['block', 'unblock']),
  target_type: z.string().trim().min(1),
  target_machine_id: optStr,
  target_group_id: optStr,
  schedule_type: optStr,
  scheduled_at: optStr,
  cron_expression: optStr,
});
export const PolicyCreateSchema = z.object({
  name: z.string().trim().min(1),
  description: optStr,
  policy_type: optStr,
  action: z.string().trim().min(1),
  target_type: optStr,
  target_machine_id: optStr,
  target_group_id: optStr,
});
export const PatchJobCreateSchema = z.object({
  name: z.string().trim().min(1),
  machine_ids: idList.min(1),
  kb_numbers: z.array(z.string().min(1)).min(1).max(100),
});
export const ThirdPartyScanSchema = z.object({
  machine_ids: idList.min(1, 'Selecione ao menos uma máquina'),
});
export const ThirdPartyUpgradeSchema = z.object({
  name: z.string().trim().min(1).optional(),
  machine_ids: idList.min(1, 'Selecione ao menos uma máquina'),
  package_ids: z.array(
    z.string().trim().refine((v) => v === '*' || wingetIdRegex.test(v), 'ID de pacote Winget inválido')
  ).min(1).max(100),
});
export const RdpStartSchema = z.object({
  mode: optStr,
  operator_name: optStr,
  monitor_idx: optNum,
  scale: optNum,
});
export const RdpInputSchema = z.object({
  session_id: z.string().min(1),
  input_type: z.string().min(1),
  data: z.any(),
});
export const RdpClipboardGetSchema = z.object({
  session_id: z.string().min(1),
});
export const RdpClipboardSetSchema = z.object({
  session_id: z.string().min(1),
  text: optStr,
});
export const RdpStopSchema = z.object({
  session_id: optStr,
});
export const RdpMonitorSchema = z.object({
  session_id: z.string().min(1),
  monitor_idx: z.coerce.number(),
});
export const ResilienceRuleSchema = z.object({
  name: z.string().trim().min(1),
  service_name: z.string().trim().min(1),
  auto_restart: z.union([z.boolean(), z.number()]).optional(),
});

export const WebhookCreateSchema = z.object({
  name: z.string().trim().min(1, 'Nome obrigatório').max(120),
  channel: z.enum(['whatsapp', 'teams', 'slack', 'generic']).default('generic'),
  webhook_url: z.string().trim().url('URL de webhook inválida').max(1000),
  secret_header: optStr,
  whatsapp_target: optStr,
  events: z.array(
    z.enum(['machine_offline', 'resilience_event', 'self_healing', 'hardware_change'])
  ).min(1, 'Selecione ao menos um evento'),
});

export const SelfHealingRuleCreateSchema = z.object({
  name: z.string().trim().min(1, 'Nome obrigatório').max(160),
  metric: z.enum(['cpu_pct', 'ram_pct', 'disk_pct']),
  threshold: z.coerce.number().int().min(50).max(99),
  action_type: z.enum(['clean_temp', 'restart_service', 'run_script']),
  action_target: optStr,
  target_machine_id: optStr,
  cooldown_minutes: z.coerce.number().int().min(5).max(1440).default(30),
  notify_on_trigger: z.union([z.boolean(), z.number()]).optional().default(true),
}).refine(
  (d) => d.action_type === 'clean_temp' || Boolean(d.action_target && d.action_target.trim().length > 0),
  { message: 'Informe o nome do serviço ou ID do script para esta ação' }
);

export const RdpFileUploadSchema = z.object({
  session_id: optStr,
  filename: z.string().trim().min(1).max(180).refine(
    (f) => !f.includes('..') && !f.includes('/') && !f.includes('\\'),
    'Nome de arquivo inválido'
  ),
  content_base64: z.string().min(1).max(14_000_000, 'Arquivo excede limite máximo de 10MB'),
});

export const RdpCurtainSchema = z.object({
  session_id: optStr,
  enabled: z.boolean(),
});

export const RdpQualitySchema = z.object({
  session_id: optStr,
  scale: z.coerce.number().int().min(50).max(100),
  quality: z.coerce.number().int().min(45).max(95),
});

export const RdpChatSchema = z.object({
  session_id: z.string().min(1),
  text: z.string().trim().min(1, 'Mensagem vazia').max(1000, 'Mensagem muito longa'),
});

export const RdpInputLockSchema = z.object({
  session_id: optStr,
  locked: z.boolean(),
});

export const BackstagePathSchema = z.object({
  path: z.string().trim().min(1, 'Caminho obrigatório').max(500),
});

export const BackstageUploadSchema = z.object({
  dir: z.string().trim().min(1, 'Diretório obrigatório').max(500),
  filename: z.string().trim().min(1).max(180).refine(
    (f) => !f.includes('..') && !f.includes('/') && !f.includes('\\') && !f.includes(':'),
    'Nome de arquivo inválido'
  ),
  content_base64: z.string().min(1).max(14_000_000, 'Arquivo excede limite máximo de 10MB'),
});

export const BackstageServiceControlSchema = z.object({
  name: z.string().trim().min(1).max(128).regex(/^[A-Za-z0-9_.\- ]+$/, 'Nome de serviço inválido'),
  action: z.enum(['start', 'stop', 'restart']),
});

export const BackstageRegistrySetSchema = z.object({
  key: z.string().trim().min(4).max(500),
  name: z.string().trim().max(255),
  type: z.enum(['REG_SZ', 'REG_EXPAND_SZ', 'REG_DWORD', 'REG_QWORD']),
  value: z.string().max(4000),
});

export const MaintenanceWindowCreateSchema = z.object({
  name: z.string().trim().min(1, 'Nome obrigatório').max(140),
  target_type: z.enum(['all', 'group', 'machine']).default('all'),
  target_value: optStr,
  days_of_week: z.array(z.coerce.number().int().min(0).max(6)).min(1, 'Selecione ao menos 1 dia'),
  start_hour: z.coerce.number().int().min(0).max(23),
  start_minute: z.coerce.number().int().min(0).max(59).default(0),
  duration_minutes: z.coerce.number().int().min(15).max(720).default(120),
  action_type: z.enum(['winget_upgrade_all', 'windows_update', 'clean_temp', 'reboot']),
  allow_reboot: z.boolean().optional().default(false),
});

export const MaintenanceWindowToggleSchema = z.object({
  is_active: z.boolean(),
});

export const WolRequestSchema = z.object({
  mac_address: optStr,
  proxy_machine_id: optStr,
  broadcast: optStr,
});

export const NetworkDeviceCreateSchema = z.object({
  name: z.string().trim().min(1, 'Nome obrigatório').max(120),
  device_type: z.enum(['printer', 'switch', 'router', 'firewall', 'nas', 'other']).default('printer'),
  ip_address: z.string().trim().regex(/^\d{1,3}(\.\d{1,3}){3}$/, 'IP IPv4 inválido'),
  mac_address: optStr,
  snmp_community: z.string().trim().max(64).optional().default('public'),
  check_port: z.coerce.number().int().min(1).max(65535).optional(),
  proxy_machine_id: optStr,
});

export const TicketAgentCreateSchema = z.object({
  machine_id: z.string().trim().min(1).max(120),
  hostname: optStr,
  requester_name: z.string().trim().min(1).max(120),
  subject: z.string().trim().min(2).max(180),
  description: z.string().trim().max(4000).optional().default(''),
  priority: z.enum(['low', 'normal', 'high', 'critical']).optional().default('normal'),
  screenshot_b64: z.string().max(1_600_000).optional().default(''),
  telemetry: z.record(z.string(), z.any()).optional(),
});

export const TicketCreateSchema = z.object({
  machine_id: optStr,
  hostname: optStr,
  requester_name: z.string().trim().min(1).max(120),
  subject: z.string().trim().min(2).max(180),
  description: z.string().trim().max(4000).optional().default(''),
  priority: z.enum(['low', 'normal', 'high', 'critical']).optional().default('normal'),
});

export const TicketUpdateSchema = z.object({
  status: z.enum(['open', 'in_progress', 'resolved', 'closed']).optional(),
  priority: z.enum(['low', 'normal', 'high', 'critical']).optional(),
  assigned_to: z.string().trim().max(120).nullable().optional(),
  resolution_notes: z.string().trim().max(4000).nullable().optional(),
});

export const ExecutiveScheduleSchema = z.object({
  enabled: z.boolean(),
  day_of_month: z.coerce.number().int().min(1).max(28).default(1),
  recipients: z.string().trim().max(2000),
  msp_name: z.string().trim().max(140).optional().default('Spektr RMM'),
  hourly_rate: z.coerce.number().min(10).max(5000).optional().default(120),
});

export const RegisterPilotSchema = z.object({
  company_name: z.string().trim().min(2, 'Informe o nome da empresa').max(140),
  name: z.string().trim().min(2, 'Informe seu nome completo').max(120),
  email: z.string().trim().email('E-mail corporativo inválido').max(160),
  password: z.string().min(8, 'Senha deve ter no mínimo 8 caracteres').max(128),
  cnpj: optStr,
  phone: optStr,
  accept_terms: z.literal(true, { message: 'É obrigatório aceitar os Termos e Política de Privacidade' }),
  turnstile_token: optStr,
});

export const MobileEnrollSchema = z.object({
  enroll_token: z.string().trim().min(6).max(120),
  device_name: z.string().trim().min(1).max(120),
  owner_name: z.string().trim().min(1).max(120),
  platform: z.enum(['android', 'ios', 'other']).default('android'),
  os_version: optStr,
  device_model: optStr,
  app_version: optStr,
});

export const MobileHeartbeatSchema = z.object({
  battery_pct: z.coerce.number().int().min(0).max(100).nullable().optional(),
  battery_charging: z.boolean().nullable().optional(),
  storage_used_gb: z.coerce.number().min(0).max(10000).nullable().optional(),
  storage_total_gb: z.coerce.number().min(0).max(10000).nullable().optional(),
  network_type: optStr,
  latitude: z.coerce.number().min(-90).max(90).nullable().optional(),
  longitude: z.coerce.number().min(-180).max(180).nullable().optional(),
  os_version: optStr,
  app_version: optStr,
});

export const MobileTicketSchema = z.object({
  subject: z.string().trim().min(2).max(180),
  description: z.string().trim().max(4000).optional().default(''),
  priority: z.enum(['low', 'normal', 'high', 'critical']).optional().default('normal'),
});
