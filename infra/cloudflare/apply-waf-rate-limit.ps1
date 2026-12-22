<#
.SYNOPSIS
  Aplica regra de Edge Rate Limit na Cloudflare para proteger POST /api/auth/login
  do Spektr RMM (compatível com planos Free e Pro/Business/Enterprise).

.DESCRIPTION
  Usa a Cloudflare Rulesets API v4 (fase http_ratelimit) de forma idempotente:
  preserva regras existentes no ruleset da zona e cria/atualiza apenas a regra
  identificada por "Spektr RMM - Auth Login Rate Limit".

  Variáveis de ambiente obrigatórias:
    CLOUDFLARE_API_TOKEN  - Token com permissão Zone > Zone WAF > Edit
    CLOUDFLARE_ZONE_ID    - ID da zona (ex.: objetivaatacadista.com.br)

.EXAMPLE
  # Pré-visualizar payload sem alterar produção
  .\apply-waf-rate-limit.ps1 -DryRun

.EXAMPLE
  # Aplicar no plano Cloudflare Free (janela 10s, limite 5 req/IP)
  $env:CLOUDFLARE_API_TOKEN = "<token>"
  $env:CLOUDFLARE_ZONE_ID   = "<zone_id>"
  .\apply-waf-rate-limit.ps1 -Plan Free

.EXAMPLE
  # Aplicar no plano Cloudflare Pro+ (janela 60s, limite 10 req/IP, managed_challenge)
  .\apply-waf-rate-limit.ps1 -Plan Pro
#>
[CmdletBinding()]
param(
  [ValidateSet('Free', 'Pro')]
  [string]$Plan = 'Free',

  [string]$ApiHostname = 'api-spektr.objetivaatacadista.com.br',

  [switch]$DryRun
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$ruleDescription = 'Spektr RMM - Auth Login Rate Limit'
$expression = "(http.host eq `"$ApiHostname`" and http.request.method eq `"POST`" and http.request.uri.path eq `"/api/auth/login`")"

if ($Plan -eq 'Free') {
  # Cloudflare Free aceita exclusivamente period=10 e mitigation_timeout=10 com action=block
  $ratelimitCfg = @{
    characteristics     = @('cf.colo.id', 'ip.src')
    period              = 10
    requests_per_period = 5
    mitigation_timeout  = 10
  }
  $action = 'block'
} else {
  $ratelimitCfg = @{
    characteristics     = @('cf.colo.id', 'ip.src')
    period              = 60
    requests_per_period = 10
    mitigation_timeout  = 60
  }
  $action = 'managed_challenge'
}

$newRule = @{
  description = $ruleDescription
  enabled     = $true
  expression  = $expression
  action      = $action
  ratelimit   = $ratelimitCfg
}

if ($DryRun) {
  Write-Host '[DRY-RUN] Regra que seria aplicada na fase http_ratelimit:' -ForegroundColor Cyan
  $newRule | ConvertTo-Json -Depth 6
  exit 0
}

$token  = $env:CLOUDFLARE_API_TOKEN
$zoneId = $env:CLOUDFLARE_ZONE_ID
if ([string]::IsNullOrWhiteSpace($token) -or [string]::IsNullOrWhiteSpace($zoneId)) {
  Write-Error 'Defina CLOUDFLARE_API_TOKEN e CLOUDFLARE_ZONE_ID antes de executar (ou use -DryRun).'
  exit 1
}

$headers = @{
  'Authorization' = "Bearer $token"
  'Content-Type'  = 'application/json'
}
$baseUrl = "https://api.cloudflare.com/client/v4/zones/$zoneId/rulesets/phases/http_ratelimit/entrypoint"

# 1. Carrega regras atuais da fase http_ratelimit (se existir)
$existingRules = @()
try {
  $current = Invoke-RestMethod -Method Get -Uri $baseUrl -Headers $headers
  if ($current.success -and $current.result -and $current.result.rules) {
    $existingRules = @($current.result.rules | Where-Object { $_.description -ne $ruleDescription })
  }
} catch {
  # 404 significa que a zona ainda não possui ruleset http_ratelimit — será criado pelo PUT
  Write-Host '[INFO] Nenhum ruleset http_ratelimit prévio encontrado; criando entrypoint...' -ForegroundColor Yellow
}

$allRules = @($existingRules) + @($newRule)
$body = @{
  description = 'Spektr RMM Edge Rate Limiting'
  rules       = $allRules
} | ConvertTo-Json -Depth 8

$resp = Invoke-RestMethod -Method Put -Uri $baseUrl -Headers $headers -Body $body
if (-not $resp.success) {
  Write-Error ("Falha Cloudflare API: " + ($resp.errors | ConvertTo-Json -Compress))
  exit 1
}

Write-Host "[OK] Regra '$ruleDescription' aplicada na zona $zoneId (Plano: $Plan | Host: $ApiHostname)." -ForegroundColor Green
Write-Host "Ruleset ID: $($resp.result.id) | Versão: $($resp.result.version)"
